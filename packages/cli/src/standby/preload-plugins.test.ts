import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { removeDir } from '@moxxy/vitest-preset/fs';

import { preloadPlugins } from './preload-plugins.js';

const loaded = ((globalThis as { __preloaded?: string[] }).__preloaded = []) as string[];
const originalHome = process.env.MOXXY_HOME;
let home: string;

/** An installed plugin that says when its code runs. */
async function install(folder: string, name: string, code = ''): Promise<void> {
  const dir = path.join(home, 'plugins', folder);
  await mkdir(dir, { recursive: true });
  await writeFile(
    path.join(dir, 'package.json'),
    JSON.stringify({ name, version: '1.0.0', type: 'module', moxxy: { plugin: { entry: './index.js' } } }),
  );
  await writeFile(
    path.join(dir, 'index.js'),
    `${code}\nglobalThis.__preloaded.push(${JSON.stringify(name)});\nexport default { __moxxy: 'plugin', name: ${JSON.stringify(name)}, version: '1.0.0' };\n`,
  );
}

beforeEach(async () => {
  home = await mkdtemp(path.join(tmpdir(), 'preload-plugins-'));
  process.env.MOXXY_HOME = home;
  loaded.length = 0;
});

afterEach(async () => {
  if (originalHome === undefined) delete process.env.MOXXY_HOME;
  else process.env.MOXXY_HOME = originalHome;
  await removeDir(home);
});

it("runs only the code of Moxxy's own installed plugins that are switched on", async () => {
  await install('node_modules/@moxxy/plugin-one', '@moxxy/plugin-one');
  await install('node_modules/@moxxy/plugin-off', '@moxxy/plugin-off');
  await install('node_modules/someone-elses', 'someone-elses');
  await install('my-own', 'my-own');
  await writeFile(
    path.join(home, 'config.yaml'),
    "plugins:\n  packages:\n    '@moxxy/plugin-off':\n      enabled: false\n",
  );

  await preloadPlugins();

  expect(loaded).toEqual(['@moxxy/plugin-one']);
});

it('goes on past a plugin that cannot be loaded', async () => {
  await install('node_modules/@moxxy/plugin-a', '@moxxy/plugin-a', "throw new Error('broken');");
  await install('node_modules/@moxxy/plugin-b', '@moxxy/plugin-b');

  await preloadPlugins();

  expect(loaded).toEqual(['@moxxy/plugin-b']);
});

it('has nothing to do without a plugins folder', async () => {
  await preloadPlugins();

  expect(loaded).toEqual([]);
});
