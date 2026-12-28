import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { createClient } from '@supabase/supabase-js';

const functionsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../../supabase/functions');

const jsonResponse = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

const compile = file => ts.transpileModule(fs.readFileSync(file, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
}).outputText;

// Runs a Supabase Edge Function's real source (supabase/functions/<name>/index.ts)
// without Deno: Deno.env and Deno.serve are supplied here, and its Supabase client
// is the real JavaScript client pointed at the mocked HTTP `fetch`. Relative imports
// (such as ../_shared/email.ts) are loaded the same way, fresh for each call, so
// every test gets its own environment. Returns the request handler the function
// registers with Deno.serve.
export function loadFunction(name, { env, fetch }) {
  let handler;
  const context = vm.createContext({
    console, Response, Request, Headers, URL, TextEncoder, AbortController, AbortSignal, setTimeout, clearTimeout, fetch,
    Deno: { env: { get: key => env[key] }, serve: fn => { handler = fn; } },
  });
  const modules = new Map();

  function load(file) {
    if (modules.has(file)) return modules.get(file).exports;
    const loaded = { exports: {} };
    modules.set(file, loaded);
    const run = vm.runInContext(`(function (exports, require, module) {${compile(file)}\n})`, context, { filename: file });
    run(loaded.exports, id => requireFrom(path.dirname(file), id), loaded);
    return loaded.exports;
  }

  function requireFrom(dir, id) {
    if (id === 'node:crypto') return { timingSafeEqual };
    if (id === 'npm:@supabase/supabase-js@2') {
      return {
        createClient: (url, key) => createClient(url, key, {
          auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
          global: { fetch },
        }),
      };
    }
    if (id.startsWith('./') || id.startsWith('../')) {
      const file = path.resolve(dir, id);
      if (!file.startsWith(functionsDir + path.sep)) throw new Error(`Import outside supabase/functions: ${id}`);
      return load(file);
    }
    throw new Error(`Unexpected import: ${id}`);
  }

  load(path.join(functionsDir, name, 'index.ts'));
  if (!handler) throw new Error(`${name} did not call Deno.serve`);
  return handler;
}

// Where tests point EMAIL_PROVIDER=gmail. Like the real Apps Script web app, the fake
// relay answers HTTP 200 and reports success or failure in its JSON body.
export const RELAY_URL = 'https://script.google.com/macros/s/test-relay/exec';
export const RELAY_SECRET = 'test-relay-secret';
const EMAIL_HOSTS = new Set(['api.resend.com', new URL(RELAY_URL).hostname]);

// In-memory stand-in for the three services the functions talk to over HTTP:
// the database REST API, the Auth admin API, and the email providers (Resend and
// the Gmail relay). It records
// every request, so tests can also prove that something was NOT contacted.

// What identifies a row, for inserts that must not create a duplicate.
const PRIMARY_KEYS = { email_deliveries: ['application_id', 'kind'] };

export function createBackend({ tables = {}, users = {}, sessions = {}, emailFailures = [], failEmailsTo = new Set(), relayReply, authFailures = [], tableFailures = [], externals = {}, rpc = {}, rpcFailures = [], beforeRequest, onChange } = {}) {
  const rows = Object.fromEntries(Object.entries(tables).map(([name, list]) => [name, structuredClone(list)]));
  const requests = [], emails = [], writes = [], external = [], rpcCalls = [];
  let emailAttempts = 0;

  const matches = (row, searchParams) => [...searchParams].every(([key, value]) => {
    if (['select', 'order', 'limit', 'offset', 'columns', 'on_conflict'].includes(key)) return true;
    if (value.startsWith('eq.')) return String(row[key]) === value.slice(3);
    if (value.startsWith('lt.')) return row[key] != null && String(row[key]) < value.slice(3);
    if (value === 'is.null') return row[key] == null;
    throw new Error(`Unsupported filter in test backend: ${key}=${value}`);
  });
  const pick = (row, select) => {
    if (!select || select === '*') return { ...row };
    return Object.fromEntries(select.split(',').map(column => [column.trim(), row[column.trim()]]));
  };

  async function fetch(input, init = {}) {
    const url = new URL(typeof input === 'string' ? input : input.url);
    const method = init.method ?? 'GET';
    const headers = new Headers(init.headers);
    const body = init.body ? JSON.parse(init.body) : null;
    requests.push({ url, method, headers, body });
    beforeRequest?.({ url, method, rows });

    if (url.hostname === 'api.resend.com') {
      const attempt = emailAttempts++;
      if (emailFailures.includes(attempt) || failEmailsTo.has(body.to)) return jsonResponse({ message: 'provider rate limit' }, 429);
      emails.push({ ...body, headers, provider: 'resend' });
      return jsonResponse({ id: `email-${emails.length}` });
    }
    if (url.href === RELAY_URL) {
      const attempt = emailAttempts++;
      if (relayReply) return relayReply(body);
      if (body.secret !== RELAY_SECRET) return jsonResponse({ ok: false, sent: false, error: 'unauthorized' });
      if (emailFailures.includes(attempt) || failEmailsTo.has(body.to)) {
        return jsonResponse({ ok: false, sent: false, error: 'daily email limit reached' });
      }
      emails.push({ ...body, headers, provider: 'gmail' });
      return jsonResponse({ ok: true });
    }

    // Other services the function calls by hostname (for example an AI provider).
    // `externals` maps a hostname to a handler that returns the Response (or throws).
    if (externals[url.hostname]) {
      const call = { url, method, headers, body, signal: init.signal };
      external.push(call);
      return externals[url.hostname](call);
    }

    // Database functions (RPC): `rpc` maps a function name to a handler for its arguments.
    const rpcName = url.pathname.match(/^\/rest\/v1\/rpc\/([^/]+)$/)?.[1];
    if (rpcName) {
      rpcCalls.push({ name: rpcName, args: body });
      if (rpcFailures.includes(rpcName)) return jsonResponse({ message: `${rpcName} unavailable` }, 500);
      if (!rpc[rpcName]) throw new Error(`Unexpected RPC in test backend: ${rpcName}`);
      return jsonResponse(await rpc[rpcName](body));
    }

    // The signed-in user behind a bearer token (what supabase.auth.getUser(jwt) asks).
    if (url.pathname === '/auth/v1/user') {
      const token = headers.get('Authorization')?.replace('Bearer ', '');
      const user = sessions[token];
      return user ? jsonResponse({ id: user.id, email: user.email, aud: 'authenticated', role: 'authenticated' }) : jsonResponse({ message: 'invalid JWT' }, 401);
    }

    const admin = url.pathname.match(/^\/auth\/v1\/admin\/users\/([^/]+)$/);
    if (admin) {
      if (authFailures.includes(admin[1])) return jsonResponse({ message: 'auth unavailable' }, 500);
      const user = users[admin[1]];
      if (!user) return jsonResponse({ message: 'User not found' }, 404);
      return jsonResponse({ id: admin[1], ...(typeof user === 'string' ? { email: user } : user) });
    }

    const table = url.pathname.match(/^\/rest\/v1\/([^/]+)$/)?.[1];
    if (table && (tableFailures.includes(table) || tableFailures.includes(`${method} ${table}`)
      || Object.keys(body ?? {}).some(column => tableFailures.includes(`${method} ${table}.${column}`)))) {
      return jsonResponse({ message: `${table} unavailable` }, 500);
    }
    if (table && rows[table]) {
      const found = rows[table].filter(row => matches(row, url.searchParams));
      const select = url.searchParams.get('select');
      if (method === 'GET') {
        if (headers.get('Accept')?.includes('vnd.pgrst.object')) {
          return found.length === 1
            ? jsonResponse(pick(found[0], select))
            : jsonResponse({ code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' }, 406);
        }
        return jsonResponse(found.map(row => pick(row, select)));
      }
      const wantsRows = headers.get('Prefer')?.includes('return=representation');
      if (method === 'PATCH') {
        found.forEach(row => {
          const before = { ...row };
          Object.assign(row, body);
          onChange?.({ table, old: before, record: { ...row } });
        });
        writes.push({ table, method, filters: Object.fromEntries(url.searchParams), body, matched: found.length });
        return wantsRows ? jsonResponse(found.map(row => pick(row, select))) : new Response(null, { status: 204 });
      }
      if (method === 'DELETE') {
        rows[table] = rows[table].filter(row => !found.includes(row));
        writes.push({ table, method, filters: Object.fromEntries(url.searchParams), body: null, matched: found.length });
        return wantsRows ? jsonResponse(found.map(row => pick(row, select))) : new Response(null, { status: 204 });
      }
      if (method === 'POST') {
        const keys = PRIMARY_KEYS[table] ?? ['id'];
        const ignoreDuplicates = headers.get('Prefer')?.includes('resolution=ignore-duplicates');
        const inserted = [];
        for (const item of Array.isArray(body) ? body : [body]) {
          const exists = rows[table].some(row => keys.every(key => String(row[key]) === String(item[key])));
          if (exists && !ignoreDuplicates) return jsonResponse({ code: '23505', message: 'duplicate key value violates unique constraint' }, 409);
          if (exists) continue;
          const row = { sent_at: null, ...item };
          rows[table].push(row);
          inserted.push(row);
        }
        writes.push({ table, method, filters: {}, body, matched: inserted.length });
        return wantsRows ? jsonResponse(inserted.map(row => pick(row, select)), 201) : new Response(null, { status: 201 });
      }
    }
    throw new Error(`Unexpected request in test backend: ${method} ${url}`);
  }

  return {
    fetch, requests, emails, writes, external, rpcCalls,
    emailAttempts: () => emailAttempts,
    rows: name => rows[name],
    // Calls that reached the database or Auth (email providers are tracked separately).
    reads: () => requests.filter(request => !EMAIL_HOSTS.has(request.url.hostname)),
  };
}
