import { createClient } from "@supabase/supabase-js";

// Prefer env; fallbacks help local dev when Turbopack caches stale env.
const supabaseUrl =
  process.env.NEXT_PUBLIC_SUPABASE_URL || "https://cscgqbfuudafhkgauteq.supabase.co";
const supabaseAnonKey =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNzY2dxYmZ1dWRhZmhrZ2F1dGVxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQ4MTExOTYsImV4cCI6MjA5MDM4NzE5Nn0.lm5mRUgTi1K1LOBo_yyqkwHBbM3knlA8uwgv0RfnqXQ";

/** Only request public Auth settings. No user session or provider secrets are needed. */
export async function getProviderAvailability(signal: AbortSignal) {
  const response = await fetch(new URL("/auth/v1/settings", supabaseUrl), {
    headers: { apikey: supabaseAnonKey },
    cache: "no-store",
    signal,
  });
  if (!response.ok) throw new Error("Could not load sign-in options.");
  const { external } = await response.json();
  if (typeof external?.google !== "boolean") {
    throw new Error("Missing provider settings.");
  }
  return {
    google: external.google && process.env.NEXT_PUBLIC_AUTH_GOOGLE_ENABLED !== "false",
  };
}

/**
 * GoTrue uses the Web Locks API by default. React Strict Mode double-mounts
 * plus Navbar + home both touching auth on load can leave locks orphaned and
 * log "Lock was not released within 5000ms" / "Lock was stolen".
 * A tiny in-process queue serializes auth work instead of navigator.locks.
 */
let authLockTail: Promise<unknown> = Promise.resolve();

function authLock<R>(
  _name: string,
  _acquireTimeout: number,
  fn: () => Promise<R>
): Promise<R> {
  const next = authLockTail.then(() => fn());
  authLockTail = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    // Recovery is handled by a separate client so a reset link cannot replace the active account.
    detectSessionInUrl: (url, params) => url.pathname !== "/reset-password" && url.pathname !== "/auth/provider" &&
      params.type !== "recovery" && Boolean(params.access_token || params.error_description),
    lock: authLock,
  },
});

let loginClientCount = 0;

/** Check credentials and role without publishing a browser session yet. */
export function createLoginClient() {
  return createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      storageKey: `hsf-login-check-${++loginClientCount}`,
    },
  });
}

const storageKey = "hsf-provider-auth";
export const providerVerifierKey = `${storageKey}-code-verifier`;

export function createProviderClient(storage: Storage) {
  const verifierKey = providerVerifierKey;
  const temporary = new Map<string, string>();

  return createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      flowType: "pkce",
      persistSession: true,
      detectSessionInUrl: false,
      autoRefreshToken: false,
      storageKey,
      // Only the proof for this browser tab needs to survive the provider redirect.
      storage: {
        getItem: key => key === verifierKey ? storage.getItem(key) : temporary.get(key) ?? null,
        setItem: (key, value) => {
          if (key === verifierKey) storage.setItem(key, value);
          else temporary.set(key, value);
        },
        removeItem: key => {
          if (key === verifierKey) storage.removeItem(key);
          else temporary.delete(key);
        },
      },
    },
  });
}

export default supabase;
