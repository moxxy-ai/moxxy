import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { bundleForNode } from './bundle-for-node.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** A small built library, as `tsc` leaves it. */
function library(t, { files, exports, dependencies = {} }) {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'moxxy-bundle-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const entry = (name) => ({ types: `./dist/${name}.d.ts`, node: { import: `./dist/node/${name}.js` }, import: `./dist/${name}.js` });
  const manifest = { name: 'lib', type: 'module', dependencies, exports: Object.fromEntries(Object.entries(exports).map(([key, name]) => [key, entry(name)])) };
  for (const [file, text] of Object.entries({ 'package.json': JSON.stringify(manifest), ...files })) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), text);
  }
  return dir;
}
const load = (dir, file) => import(pathToFileURL(path.join(dir, file)).href);

test('puts a library into one file, with a small one per export, and one state behind them all', async (t) => {
  const dir = library(t, {
    exports: { '.': 'index', './deep/count': 'deep/count' },
    files: {
      'dist/state.js': 'let n = 0;\nexport const next = () => ++n;\n',
      'dist/deep/count.js': "export { next } from '../state.js';\nexport default 'count';\n",
      'dist/index.js': "import path from 'node:path';\nexport * from './state.js';\nexport const base = path.basename('/a/b');\nexport const later = () => import('./deep/count.js');\n",
    },
  });

  await bundleForNode(dir);

  const files = readdirSync(path.join(dir, 'dist/node'), { recursive: true }).filter((file) => file.endsWith('.js'));
  assert.deepEqual(files.map((file) => file.replaceAll('\\', '/')).sort(), ['all.js', 'deep/count.js', 'index.js']);
  const [index, count] = [await load(dir, 'dist/node/index.js'), await load(dir, 'dist/node/deep/count.js')];
  assert.deepEqual(Object.keys(index).sort(), ['base', 'later', 'next']);
  assert.deepEqual(Object.keys(count).sort(), ['default', 'next']);
  assert.equal(index.next(), 1);
  assert.equal(count.next(), 2);
  assert.equal((await index.later()).next(), 3);
  assert.equal(index.base, 'b');
  assert.equal(existsSync(path.join(dir, 'dist/state.js')), true, 'the separate files stay for everyone else');
});

test('leaves dependencies out, and keeps the names of classes two files share', async (t) => {
  const dir = library(t, {
    exports: { '.': 'index' },
    dependencies: { helper: '1.0.0' },
    files: {
      'dist/a.js': 'export class Failure extends Error {}\n',
      'dist/b.js': 'class Failure extends Error {}\nexport const other = Failure;\n',
      'dist/index.js': "export { Failure } from './a.js';\nexport { other } from './b.js';\nexport { helped } from 'helper/part';\n",
      'node_modules/helper/package.json': JSON.stringify({ name: 'helper', type: 'module', exports: { './part': './part.js' } }),
      'node_modules/helper/part.js': "export const helped = 'yes';\n",
    },
  });

  await bundleForNode(dir);

  assert.match(readFileSync(path.join(dir, 'dist/node/all.js'), 'utf8'), /from ["']helper\/part["']/);
  const { Failure, other, helped } = await load(dir, 'dist/node/index.js');
  assert.deepEqual([Failure.name, other.name, helped], ['Failure', 'Failure', 'yes']);
});

test('takes a named library in, with its licence', async (t) => {
  const dir = library(t, {
    exports: { '.': 'index' },
    dependencies: { old: '1.0.0' },
    files: {
      'dist/index.js': "import old from 'old';\nexport const where = old.where;\n",
      'node_modules/old/package.json': JSON.stringify({ name: 'old', version: '1.2.3', main: './index.js' }),
      'node_modules/old/index.js': "module.exports = { where: require('path').basename('/x/y') };\n",
      'node_modules/old/LICENSE': 'Copyright Somebody\nPermission is granted, keep this notice. */\n',
    },
  });

  await bundleForNode(dir, { inline: ['old'] });

  const text = readFileSync(path.join(dir, 'dist/node/all.js'), 'utf8');
  assert.match(text, /old 1\.2\.3[\s\S]*Copyright Somebody/);
  assert.equal((await load(dir, 'dist/node/index.js')).where, 'y');
});

test('refuses a library that looks for files next to itself', async (t) => {
  const dir = library(t, {
    exports: { '.': 'index' },
    files: { 'dist/index.js': "export const at = new URL('./data.json', import.meta.url);\n" },
  });
  await assert.rejects(bundleForNode(dir), /index\.js.*import\.meta/s);
});

test('refuses to take in a library that has no licence to keep', async (t) => {
  const dir = library(t, {
    exports: { '.': 'index' },
    dependencies: { old: '1.0.0' },
    files: {
      'dist/index.js': "export { default as old } from 'old';\n",
      'node_modules/old/package.json': JSON.stringify({ name: 'old', version: '1.2.3', main: './index.js' }),
      'node_modules/old/index.js': 'module.exports = 1;\n',
    },
  });
  await assert.rejects(bundleForNode(dir, { inline: ['old'] }), /licen[cs]e/i);
});

test('a program we bundle ourselves is built from the separate files', () => {
  const { inputs } = JSON.parse(readFileSync(path.join(root, 'packages/cli/dist/metafile-esm.json'), 'utf8'));
  assert.deepEqual(Object.keys(inputs).filter((file) => /^\.\.\/[^/]+\/dist\/node\//.test(file)), []);
});

const bundled = readdirSync(path.join(root, 'packages')).filter((name) => {
  const file = path.join(root, 'packages', name, 'package.json');
  return existsSync(file) && Object.values(JSON.parse(readFileSync(file, 'utf8')).exports ?? {}).some((entry) => entry.node);
});

test('the libraries every chat loads are bundled', () => {
  assert.deepEqual(bundled.sort(), ['agent-connection-kit', 'channel-kit', 'chat-model', 'config', 'core', 'sdk']);
});

for (const name of bundled) {
  test(`@moxxy/${name}: Node gets the bundle, and it exports what the separate files do`, async () => {
    const dir = path.join(root, 'packages', name);
    const { exports } = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'));
    for (const [key, entry] of Object.entries(exports)) {
      assert.deepEqual(Object.keys(entry), ['types', 'module', 'node', 'import'], `${key}: the first match wins`);
      assert.equal(entry.module, entry.import, `${key}: a bundler takes the separate files`);
      const [bundle, separate] = [await load(dir, entry.node.import), await load(dir, entry.import)];
      assert.deepEqual(Object.keys(bundle), Object.keys(separate), key);
    }
    const specifier = `@moxxy/${name}`;
    const { stdout } = spawnSync(process.execPath, ['--input-type=module', '-e', `console.log(import.meta.resolve('${specifier}'))`], { cwd: dir, encoding: 'utf8' });
    assert.equal(stdout.trim(), pathToFileURL(path.join(dir, 'dist/node/index.js')).href);
  });
}
