import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { trimSeed } from '../apps/desktop/scripts/trim-seed.mjs';

async function seedWith(files) {
  const seedDir = await mkdtemp(path.join(tmpdir(), 'moxxy-seed-trim-'));
  for (const file of files) {
    const target = path.join(seedDir, 'node_modules', file);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, 'x');
  }
  return seedDir;
}

async function left(seedDir) {
  const entries = await readdir(path.join(seedDir, 'node_modules'), { recursive: true, withFileTypes: true });
  return entries
    .map((entry) => path.relative(path.join(seedDir, 'node_modules'), path.join(entry.parentPath, entry.name)).split(path.sep).join('/') + (entry.isDirectory() ? '/' : ''))
    .filter((name, _, all) => !name.endsWith('/') || !all.some((other) => other !== name && other.startsWith(name)))
    .sort();
}

test('a trimmed seed keeps what runs and what a licence asks for', async () => {
  const kept = [
    'openai/index.js', 'openai/index.mjs', 'openai/package.json', 'openai/LICENSE', 'openai/README.md',
    'node-pty/prebuilds/win32-x64/pty.node', 'node-pty/binding.gyp', '@moxxy/sdk/dist/index.js',
    'some-kits/index.js', 'maps/roadmap.js', 'data/sitemap.json',
  ];
  const seedDir = await seedWith([
    ...kept,
    'openai/index.js.map', 'openai/index.d.ts', 'openai/index.d.mts', 'openai/index.d.cts.map', 'openai/src/index.ts',
    'openai/src/deep/client.mts', 'openai/node_modules/ws/index.d.cts', '@moxxy/sdk/dist/index.js.map', '@moxxy/sdk/src/index.ts', '@moxxy/sdk/src/View.tsx',
  ]);
  try {
    const { removed } = await trimSeed(seedDir);

    assert.deepEqual(await left(seedDir), [...kept].sort());
    assert.equal(removed, 10);
  } finally {
    await rm(seedDir, { recursive: true, force: true });
  }
});

test('a trimmed seed keeps the type declarations of our own packages, for whoever writes a plugin', async () => {
  const seedDir = await seedWith(['@moxxy/sdk/dist/index.d.ts', '@moxxy/sdk/dist/index.d.ts.map', '@moxxy/sdk/node_modules/zod/index.d.ts']);
  try {
    await trimSeed(seedDir);

    assert.deepEqual(await left(seedDir), ['@moxxy/sdk/dist/index.d.ts']);
  } finally {
    await rm(seedDir, { recursive: true, force: true });
  }
});
