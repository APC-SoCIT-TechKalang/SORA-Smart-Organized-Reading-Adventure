import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, copyFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import ts from 'typescript';

test('compiled BON starts in plain Node without TypeScript source files or loaders', async () => {
  const root = fileURLToPath(new URL('../../../', import.meta.url));
  const out = await mkdtemp(path.join(tmpdir(), 'sora-bon-runtime-'));
  try {
    const api = path.join(out, 'apps/bonbon-ui-user/api');
    await mkdir(api, { recursive: true });
    await mkdir(path.join(out, 'shared'));
    const source = await readFile(path.join(root, 'apps/bonbon-ui-user/api/bon-chat.ts'), 'utf8');
    const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext } });
    await writeFile(path.join(api, 'bon-chat.js'), compiled.outputText);
    await writeFile(path.join(out, 'package.json'), '{"type":"module"}');
    await copyFile(path.join(root, 'shared/catalog-genres.mjs'), path.join(out, 'shared/catalog-genres.mjs'));
    await copyFile(path.join(root, 'shared/catalog-display-title.mjs'), path.join(out, 'shared/catalog-display-title.mjs'));
    await writeFile(path.join(out, 'check.mjs'), `
      import assert from 'node:assert/strict';
      import handler from './apps/bonbon-ui-user/api/bon-chat.js';
      let status;
      await handler({ method: 'GET', headers: {} }, {
        setHeader() {}, status(code) { status = code; return this; }, json() {}
      });
      assert.equal(status, 405);
    `);
    const result = spawnSync(process.execPath, ['check.mjs'], { cwd: out, encoding: 'utf8', env: { ...process.env, NODE_OPTIONS: '' } });
    assert.equal(result.status, 0, result.stderr || result.error?.message);
  } finally {
    await rm(out, { recursive: true, force: true });
  }
});
