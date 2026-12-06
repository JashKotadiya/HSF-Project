import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const source = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../src');

// Loads a plain TypeScript module from src/lib (and the src/lib modules it imports) so its
// functions can be tested directly. Pass `window` to run it as if in a browser; without it,
// the module runs where no browser exists.
export function loadModule(relative, { window } = {}) {
  const modules = new Map();
  const load = file => {
    if (modules.has(file)) return modules.get(file);
    const compiled = ts.transpileModule(fs.readFileSync(path.join(source, file), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
    }).outputText;
    const exported = {};
    modules.set(file, exported);
    vm.runInNewContext(compiled, {
      exports: exported, console, Error, Date,
      ...(window === undefined ? {} : { window }),
      require(id) {
        if (id.startsWith('@/')) return load(`${id.slice(2)}.ts`);
        throw new Error(`Unexpected import: ${id}`);
      },
    }, { filename: file });
    return exported;
  };
  return load(relative);
}
