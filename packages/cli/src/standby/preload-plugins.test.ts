import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { removeDir } from '@moxxy/vitest-preset/fs';

import { preloadPlugins } from './preload-plugins.js';

const marks = globalThis as { __preloaded?: string[]; __preloadGate?: Promise<void> };
const loaded: string[] = (marks.__preloaded = []);
const { MOXXY_HOME, MOXXY_SYSTEM_CONFIG } = process.env;
let home: string;
let work: string;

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

/** Write settings that switch a plugin on or off. JSON is YAML too. */
async function set(file: string, name: string, enabled: boolean, more: object = {}): Promise<void> {
  await writeFile(path.join(home, file), JSON.stringify({ plugins: { packages: { [name]: { enabled } } }, ...more }));
}

beforeEach(async () => {
  home = await mkdtemp(path.join(tmpdir(), 'preload-plugins-'));
  work = path.join(home, 'work');
  await mkdir(work);
  process.env.MOXXY_HOME = home;
  process.env.MOXXY_SYSTEM_CONFIG = path.join(home, 'system.yaml');
  loaded.length = 0;
});

afterEach(async () => {
  for (const [key, value] of Object.entries({ MOXXY_HOME, MOXXY_SYSTEM_CONFIG })) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  await removeDir(home);
});

it("runs only the code of Moxxy's own installed plugins", async () => {
  await install('node_modules/@moxxy/plugin-one', '@moxxy/plugin-one');
  await install('node_modules/someone-elses', 'someone-elses');
  await install('my-own', 'my-own');

  await preloadPlugins().done;

  expect(loaded).toEqual(['@moxxy/plugin-one']);
});

it.each([
  { who: 'the person', file: 'config.yaml' },
  { who: 'the person, in a config.yml', file: 'config.yml' },
  { who: 'an administrator', file: 'system.yaml' },
])('leaves alone a plugin switched off by $who', async ({ file }) => {
  await install('node_modules/@moxxy/plugin-one', '@moxxy/plugin-one');
  await install('node_modules/@moxxy/plugin-off', '@moxxy/plugin-off');
  await set(file, '@moxxy/plugin-off', false);

  await preloadPlugins().done;

  expect(loaded).toEqual(['@moxxy/plugin-one']);
});

it('leaves alone a plugin an administrator locked off, also when the person switched it on', async () => {
  await install('node_modules/@moxxy/plugin-one', '@moxxy/plugin-one');
  await install('node_modules/@moxxy/plugin-off', '@moxxy/plugin-off');
  await set('system.yaml', '@moxxy/plugin-off', false, { locked: ['plugins.packages.@moxxy/plugin-off.enabled'] });
  await set('config.yaml', '@moxxy/plugin-off', true);

  await preloadPlugins().done;

  expect(loaded).toEqual(['@moxxy/plugin-one']);
});

it.each(['config.yaml', 'system.yaml'])('runs nothing when %s cannot be read, as no chat starts then', async (file) => {
  await install('node_modules/@moxxy/plugin-one', '@moxxy/plugin-one');
  await writeFile(path.join(home, file), 'plugins: [');

  await preloadPlugins().done;

  expect(loaded).toEqual([]);
});

it('leaves alone the installed copy of a plugin that is built into Moxxy', async () => {
  await install('node_modules/@moxxy/plugin-one', '@moxxy/plugin-one');
  await install('node_modules/@moxxy/plugin-vault', '@moxxy/plugin-vault');

  await preloadPlugins().done;

  expect(loaded).toEqual(['@moxxy/plugin-one']);
});

it('goes on past a plugin that cannot be loaded', async () => {
  await install('node_modules/@moxxy/plugin-a', '@moxxy/plugin-a', "throw new Error('broken');");
  await install('node_modules/@moxxy/plugin-b', '@moxxy/plugin-b');

  await preloadPlugins().done;

  expect(loaded).toEqual(['@moxxy/plugin-b']);
});

it('has nothing to do without a plugins folder', async () => {
  await preloadPlugins().done;

  expect(loaded).toEqual([]);
});

describe('handing over to a chat', () => {
  it.each([
    { who: 'its folder', file: 'work/moxxy.config.yaml' },
    { who: 'the person', file: 'config.yaml' },
    { who: 'an administrator', file: 'system.yaml' },
  ])('is refused once $who switches off a plugin that has run', async ({ file }) => {
    await install('node_modules/@moxxy/plugin-one', '@moxxy/plugin-one');
    const preloaded = preloadPlugins();
    await preloaded.done;
    expect(await preloaded.handOver(work)).toBe(true);

    await set(file, '@moxxy/plugin-one', false);

    expect(await preloaded.handOver(work)).toBe(false);
  });

  it('is refused while the code of a plugin it switches off is still running', async () => {
    await install('node_modules/@moxxy/plugin-one', '@moxxy/plugin-one', "globalThis.__preloaded.push('one starts');\nawait new Promise(() => undefined);");
    await set('work/moxxy.config.yaml', '@moxxy/plugin-one', false);
    const preloaded = preloadPlugins();
    await vi.waitFor(() => expect(loaded).toEqual(['one starts']), { timeout: 10_000 });

    expect(await preloaded.handOver(work)).toBe(false);
  });

  it('is refused when the settings of the chat cannot be read', async () => {
    await install('node_modules/@moxxy/plugin-one', '@moxxy/plugin-one');
    const preloaded = preloadPlugins();
    await preloaded.done;
    await writeFile(path.join(work, 'moxxy.config.yaml'), 'plugins: [');

    expect(await preloaded.handOver(work)).toBe(false);
  });

  it('goes on loading, without what the chat switches off', async () => {
    let open = (): void => undefined;
    marks.__preloadGate = new Promise((resolve) => (open = resolve));
    await install('node_modules/@moxxy/plugin-a', '@moxxy/plugin-a', "globalThis.__preloaded.push('a starts');\nawait globalThis.__preloadGate;");
    await install('node_modules/@moxxy/plugin-b', '@moxxy/plugin-b');
    await install('node_modules/@moxxy/plugin-c', '@moxxy/plugin-c');
    await set('work/moxxy.config.yaml', '@moxxy/plugin-b', false);
    const preloaded = preloadPlugins();
    await vi.waitFor(() => expect(loaded).toEqual(['a starts']), { timeout: 10_000 });

    expect(await preloaded.handOver(work)).toBe(true);
    open();
    await preloaded.done;

    expect(loaded).toEqual(['a starts', '@moxxy/plugin-a', '@moxxy/plugin-c']);
  });
});
