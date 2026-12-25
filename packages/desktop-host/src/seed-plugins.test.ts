import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  repairSeededPluginManifest,
  restoreSeedNativeHelpers,
  seedPluginsFromResources,
} from './seed-plugins.js';
import { removeDir } from '@moxxy/vitest-preset/fs';

let tmp: string;
let resources: string;
let home: string;

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'moxxy-seed-'));
  resources = path.join(tmp, 'resources');
  home = path.join(tmp, 'home');
});

afterEach(async () => {
  await removeDir(tmp);
});

interface SeedPackage { version: string; extra?: string; dependencySpec?: string }

/** A seed as the build writes it: packages, their ledger and, unless
 *  `fingerprints` is false, the content fingerprint of every package. */
async function makeSeed(
  pkgs: Record<string, SeedPackage>,
  { fingerprints = true }: { fingerprints?: boolean } = {},
) {
  const modules = path.join(resources, 'plugins-seed', 'node_modules');
  await removeDir(modules);
  const deps: Record<string, string> = {};
  if (fingerprints) {
    const packages = Object.fromEntries(
      Object.entries(pkgs).map(([name, spec]) => [name, `fp:${spec.version}:${spec.extra ?? ''}`]),
    );
    await fs.mkdir(path.join(resources, 'plugins-seed'), { recursive: true });
    await fs.writeFile(
      path.join(resources, 'plugins-seed', 'seed-fingerprints.json'),
      JSON.stringify({ schemaVersion: 1, packages }),
    );
  }
  for (const [name, spec] of Object.entries(pkgs)) {
    const dir = path.join(modules, name);
    await fs.mkdir(path.join(dir, 'dist'), { recursive: true });
    await fs.writeFile(
      path.join(dir, 'package.json'),
      JSON.stringify({ name, version: spec.version }),
    );
    await fs.writeFile(path.join(dir, 'dist', 'index.js'), spec.extra ?? 'export default {}');
    deps[name] = spec.dependencySpec ?? spec.version;
  }
  await fs.writeFile(
    path.join(resources, 'plugins-seed', 'package.json'),
    JSON.stringify({ name: 'seed', dependencies: deps }),
  );
}

async function makeSeedLock(
  dependencies: Record<string, string>,
  packages: Record<string, unknown> = {},
): Promise<void> {
  await fs.writeFile(
    path.join(resources, 'plugins-seed', 'package-lock.json'),
    JSON.stringify({
      name: 'plugins-seed',
      lockfileVersion: 3,
      requires: true,
      packages: {
        '': { dependencies },
        ...packages,
      },
    }),
  );
}

describe('seedPluginsFromResources', () => {
  it('no-ops without a bundled seed (dev run)', async () => {
    await fs.mkdir(resources, { recursive: true });
    const res = await seedPluginsFromResources({ resourcesPath: resources, moxxyHome: home });
    expect(res.copied).toEqual([]);
  });

  it('copies the whole tree on first launch and writes the manifest', async () => {
    await makeSeed({
      '@moxxy/mode-goal': { version: '1.0.0' },
      '@moxxy/sdk': { version: '1.0.0' },
      zod: { version: '3.24.0' },
    });
    const res = await seedPluginsFromResources({ resourcesPath: resources, moxxyHome: home });
    expect(res.copied.sort()).toEqual(['@moxxy/mode-goal', '@moxxy/sdk', 'zod']);
    const pkg = JSON.parse(
      await fs.readFile(path.join(home, 'plugins', 'package.json'), 'utf8'),
    );
    expect(pkg.dependencies['@moxxy/mode-goal']).toBe('1.0.0');
    expect(pkg.private).toBe(true);
    await expect(
      fs.readFile(
        path.join(home, 'plugins', 'node_modules', '@moxxy', 'mode-goal', 'dist', 'index.js'),
        'utf8',
      ),
    ).resolves.toContain('export default');
  });

  it('initializes a package lock so later installs reuse seeded dependencies', async () => {
    const transientSpec = 'file:../../tmp/moxxy-seed-tars-old/mode-goal.tgz';
    await makeSeed({
      '@moxxy/mode-goal': {
        version: '1.2.3',
        dependencySpec: transientSpec,
      },
    });
    await makeSeedLock(
      { '@moxxy/mode-goal': transientSpec },
      {
        'node_modules/@moxxy/mode-goal': {
          version: '1.2.3',
          resolved: transientSpec,
          integrity: 'sha512-test',
        },
        'node_modules/libsignal': {
          version: '6.0.0',
          resolved: 'git+ssh://git@github.com/whiskeysockets/libsignal-node.git#pinned',
        },
      },
    );

    await seedPluginsFromResources({ resourcesPath: resources, moxxyHome: home });

    const lock = JSON.parse(
      await fs.readFile(path.join(home, 'plugins', 'package-lock.json'), 'utf8'),
    );
    expect(lock.name).toBe('moxxy-user-plugins');
    expect(lock.version).toBe('0.0.0');
    expect(lock.packages[''].dependencies['@moxxy/mode-goal']).toBe('1.2.3');
    expect(lock.packages['node_modules/@moxxy/mode-goal'].resolved).toBeUndefined();
    expect(lock.packages['node_modules/@moxxy/mode-goal'].integrity).toBeUndefined();
    expect(lock.packages['node_modules/libsignal'].resolved).toContain('#pinned');
  });

  it('never overwrites a user package lock', async () => {
    await makeSeed({ '@moxxy/mode-goal': { version: '1.0.0' } });
    await makeSeedLock({ '@moxxy/mode-goal': '1.0.0' });
    const pluginsDir = path.join(home, 'plugins');
    await fs.mkdir(pluginsDir, { recursive: true });
    await fs.writeFile(
      path.join(pluginsDir, 'package-lock.json'),
      JSON.stringify({ name: 'user-owned-lock', lockfileVersion: 3, packages: { '': {} } }),
    );

    await seedPluginsFromResources({ resourcesPath: resources, moxxyHome: home });

    const lock = JSON.parse(await fs.readFile(path.join(pluginsDir, 'package-lock.json'), 'utf8'));
    expect(lock.name).toBe('user-owned-lock');
  });

  it('keeps an installed package that is newer than the seed (updated from npm since)', async () => {
    await makeSeed({ '@moxxy/mode-goal': { version: '1.0.0', extra: 'SEED' } });
    const existing = path.join(home, 'plugins', 'node_modules', '@moxxy', 'mode-goal');
    await fs.mkdir(existing, { recursive: true });
    await fs.writeFile(path.join(existing, 'package.json'), JSON.stringify({ name: '@moxxy/mode-goal', version: '9.9.9' }));
    const res = await seedPluginsFromResources({ resourcesPath: resources, moxxyHome: home });
    expect(res.copied).toEqual([]);
    expect(res.skipped).toEqual(['@moxxy/mode-goal']);
    const kept = JSON.parse(await fs.readFile(path.join(existing, 'package.json'), 'utf8'));
    expect(kept.version).toBe('9.9.9');
  });

  describe('a newer copy from npm that lacks a native helper the seed carries', () => {
    const name = '@moxxy/plugin-computer-control';
    const write = async (file: string, text: string, mode?: number) => {
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, text, mode === undefined ? undefined : { mode });
    };
    const seedCopy = () => path.join(resources, 'plugins-seed', 'node_modules', name);
    const installed = () => path.join(home, 'plugins', 'node_modules', name);

    beforeEach(async () => {
      await makeSeed({ [name]: { version: '0.48.1' } });
      await write(path.join(seedCopy(), 'bin', 'darwin-universal', 'moxxy-computer'), 'MAC HELPER', 0o755);
      await write(path.join(seedCopy(), 'bin', 'darwin-universal', 'moxxy-computer.json'), '{"protocolVersion":5}');
      await write(path.join(seedCopy(), 'bin', 'win32-x64', 'moxxy-computer.exe'), 'OLD WINDOWS HELPER');
      await write(path.join(installed(), 'package.json'), JSON.stringify({ name, version: '0.48.2' }));
      await write(path.join(installed(), 'bin', 'win32-x64', 'moxxy-computer.exe'), 'NEW WINDOWS HELPER');
    });

    it('gets the helper from the seed and keeps everything else of the newer copy', async () => {
      const res = await seedPluginsFromResources({ resourcesPath: resources, moxxyHome: home });

      expect(res.skipped).toEqual([name]);
      expect(JSON.parse(await fs.readFile(path.join(installed(), 'package.json'), 'utf8')).version).toBe('0.48.2');
      const helper = path.join(installed(), 'bin', 'darwin-universal', 'moxxy-computer');
      expect(await fs.readFile(helper, 'utf8')).toBe('MAC HELPER');
      // Windows has no execute bit; on macOS and Linux the helper must stay runnable.
      if (process.platform !== 'win32') expect((await fs.stat(helper)).mode & 0o111).not.toBe(0);
      expect(await fs.readFile(path.join(installed(), 'bin', 'darwin-universal', 'moxxy-computer.json'), 'utf8')).toBe('{"protocolVersion":5}');
      expect(await fs.readFile(path.join(installed(), 'bin', 'win32-x64', 'moxxy-computer.exe'), 'utf8')).toBe('NEW WINDOWS HELPER');
    });

    it('gets the helper back right after an update from npm, without waiting for the next launch', async () => {
      await restoreSeedNativeHelpers({ resourcesPath: resources, moxxyHome: home });

      expect(await fs.readFile(path.join(installed(), 'bin', 'darwin-universal', 'moxxy-computer'), 'utf8')).toBe('MAC HELPER');
      expect(await fs.readFile(path.join(installed(), 'bin', 'win32-x64', 'moxxy-computer.exe'), 'utf8')).toBe('NEW WINDOWS HELPER');
    });

    it('leaves a copy another updater manages to that updater', async () => {
      await seedPluginsFromResources({ resourcesPath: resources, moxxyHome: home, managedElsewhere: [name] });

      await expect(fs.stat(path.join(installed(), 'bin', 'darwin-universal'))).rejects.toThrow();
    });

    it('leaves a helper the newer copy already has as it is', async () => {
      await write(path.join(installed(), 'bin', 'darwin-universal', 'moxxy-computer'), 'NEWER MAC HELPER', 0o755);

      await seedPluginsFromResources({ resourcesPath: resources, moxxyHome: home });

      expect(await fs.readFile(path.join(installed(), 'bin', 'darwin-universal', 'moxxy-computer'), 'utf8')).toBe('NEWER MAC HELPER');
      await expect(fs.stat(path.join(installed(), 'bin', 'darwin-universal', 'moxxy-computer.json'))).rejects.toThrow();
    });
  });

  it('keeps existing target manifest dependencies over seed entries', async () => {
    await makeSeed({ '@moxxy/mode-goal': { version: '1.0.0' } });
    await install('@moxxy/mode-goal', '2.0.0', 'FROM NPM');
    await fs.writeFile(
      path.join(home, 'plugins', 'package.json'),
      JSON.stringify({ name: 'moxxy-user-plugins', dependencies: { '@moxxy/mode-goal': '2.0.0' } }),
    );
    await seedPluginsFromResources({ resourcesPath: resources, moxxyHome: home });
    const pkg = JSON.parse(await fs.readFile(path.join(home, 'plugins', 'package.json'), 'utf8'));
    expect(pkg.dependencies['@moxxy/mode-goal']).toBe('2.0.0');
  });

  it('normalizes transient build tarballs to durable exact versions', async () => {
    await makeSeed({
      '@moxxy/mode-goal': {
        version: '1.2.3',
        dependencySpec: 'file:../../tmp/moxxy-seed-tars-old/mode-goal.tgz',
      },
    });

    await seedPluginsFromResources({ resourcesPath: resources, moxxyHome: home });

    const pkg = JSON.parse(
      await fs.readFile(path.join(home, 'plugins', 'package.json'), 'utf8'),
    );
    expect(pkg.dependencies['@moxxy/mode-goal']).toBe('1.2.3');
  });

  it('preserves an existing installed version while repairing an old seeded spec', async () => {
    await makeSeed({ '@moxxy/mode-goal': { version: '1.0.0' } });
    const existing = path.join(home, 'plugins', 'node_modules', '@moxxy', 'mode-goal');
    await fs.mkdir(existing, { recursive: true });
    await fs.writeFile(
      path.join(existing, 'package.json'),
      JSON.stringify({ name: '@moxxy/mode-goal', version: '9.9.9' }),
    );
    await fs.writeFile(
      path.join(home, 'plugins', 'package.json'),
      JSON.stringify({
        name: 'moxxy-user-plugins',
        dependencies: {
          '@moxxy/mode-goal': 'file:../../tmp/moxxy-seed-tars-old/mode-goal.tgz',
        },
      }),
    );

    await seedPluginsFromResources({ resourcesPath: resources, moxxyHome: home });

    const pkg = JSON.parse(
      await fs.readFile(path.join(home, 'plugins', 'package.json'), 'utf8'),
    );
    expect(pkg.dependencies['@moxxy/mode-goal']).toBe('9.9.9');
  });

  it('skips npm bookkeeping entries (.bin, .package-lock.json)', async () => {
    await makeSeed({ '@moxxy/mode-goal': { version: '1.0.0' } });
    const modules = path.join(resources, 'plugins-seed', 'node_modules');
    await fs.mkdir(path.join(modules, '.bin'), { recursive: true });
    await fs.writeFile(path.join(modules, '.package-lock.json'), '{}');
    const res = await seedPluginsFromResources({ resourcesPath: resources, moxxyHome: home });
    expect(res.copied).toEqual(['@moxxy/mode-goal']);
  });
});

const pluginsDir = () => path.join(home, 'plugins');
const installedDir = (name: string) => path.join(pluginsDir(), 'node_modules', name);

async function install(name: string, version: string, code: string): Promise<void> {
  await fs.mkdir(path.join(installedDir(name), 'dist'), { recursive: true });
  await fs.writeFile(path.join(installedDir(name), 'package.json'), JSON.stringify({ name, version }));
  await fs.writeFile(path.join(installedDir(name), 'dist', 'index.js'), code);
}

const installedCode = (name: string) => fs.readFile(path.join(installedDir(name), 'dist', 'index.js'), 'utf8');
const writeLedger = (dependencies: Record<string, string>) =>
  fs.writeFile(path.join(pluginsDir(), 'package.json'), JSON.stringify({ name: 'moxxy-user-plugins', dependencies }));
const ledger = async (): Promise<Record<string, string>> =>
  JSON.parse(await fs.readFile(path.join(pluginsDir(), 'package.json'), 'utf8')).dependencies;
const seedOnce = (managedElsewhere?: ReadonlyArray<string>) =>
  seedPluginsFromResources({ resourcesPath: resources, moxxyHome: home, ...(managedElsewhere ? { managedElsewhere } : {}) });

/** Backups the seeder made (it marks each one), oldest first. */
async function seedBackups(): Promise<string[]> {
  const root = path.join(home, 'plugins-backup');
  const names = await fs.readdir(root).catch(() => [] as string[]);
  const marked: string[] = [];
  for (const name of names.sort()) {
    const dir = path.join(root, name);
    if (await fs.access(path.join(dir, '.moxxy-seed-backup')).then(() => true, () => false)) marked.push(dir);
  }
  return marked;
}

describe('seedPluginsFromResources over an earlier install', () => {
  it('replaces a package an earlier installer left, even at the same version number', async () => {
    await install('@moxxy/plugin-browser', '1.0.0', 'OLD BUILD');
    await makeSeed({ '@moxxy/plugin-browser': { version: '1.0.0', extra: 'NEW BUILD' } });

    const res = await seedOnce();

    expect(res.replaced).toEqual(['@moxxy/plugin-browser']);
    expect(await installedCode('@moxxy/plugin-browser')).toBe('NEW BUILD');
  });

  it('replaces an older third-party dependency with the one the seed resolved', async () => {
    await install('zod', '3.20.0', 'OLD ZOD');
    await makeSeed({ zod: { version: '3.24.0', extra: 'NEW ZOD' } });

    expect((await seedOnce()).replaced).toEqual(['zod']);
    expect(await installedCode('zod')).toBe('NEW ZOD');
  });

  it('adds a package the earlier install never had', async () => {
    await install('@moxxy/sdk', '1.0.0', 'OLD SDK');
    await makeSeed({ '@moxxy/sdk': { version: '1.0.0', extra: 'SDK' }, '@moxxy/jev': { version: '0.1.0' } });

    const res = await seedOnce();

    expect(res.copied).toEqual(['@moxxy/jev']);
    expect(res.replaced).toEqual(['@moxxy/sdk']);
  });

  it('leaves the package alone on the next launch of the same installer, whatever was done to it since', async () => {
    await makeSeed({ '@moxxy/mode-goal': { version: '1.0.0', extra: 'SEED' } });
    await seedOnce();
    await install('@moxxy/mode-goal', '1.0.0', 'USER PATCH');

    const res = await seedOnce();

    expect(res).toMatchObject({ copied: [], replaced: [] });
    expect(await installedCode('@moxxy/mode-goal')).toBe('USER PATCH');
  });

  it('replaces it again when a newer installer brings different content', async () => {
    await makeSeed({ '@moxxy/mode-goal': { version: '1.0.0', extra: 'FIRST' } });
    await seedOnce();
    await makeSeed({ '@moxxy/mode-goal': { version: '1.0.0', extra: 'SECOND' } });

    expect((await seedOnce()).replaced).toEqual(['@moxxy/mode-goal']);
    expect(await installedCode('@moxxy/mode-goal')).toBe('SECOND');
  });

  it('leaves a package to the updater that manages it', async () => {
    await install('@moxxy/plugin-provider-openai', '1.0.0', 'MANAGED');
    await makeSeed({ '@moxxy/plugin-provider-openai': { version: '1.0.0', extra: 'SEED' } });

    const res = await seedOnce(['@moxxy/plugin-provider-openai']);

    expect(res.replaced).toEqual([]);
    expect(res.skipped).toEqual(['@moxxy/plugin-provider-openai']);
    expect(await installedCode('@moxxy/plugin-provider-openai')).toBe('MANAGED');
  });

  it('never touches a plugin the user added that the seed does not carry', async () => {
    await install('@example/own-plugin', '0.1.0', 'MINE');
    await makeSeed({ '@moxxy/mode-goal': { version: '1.0.0' } });

    await seedOnce();

    expect(await installedCode('@example/own-plugin')).toBe('MINE');
  });

  it('moves the npm ledger and lock of a replaced package to the seed version, so a later install keeps it', async () => {
    await install('zod', '3.20.0', 'OLD ZOD');
    await fs.writeFile(
      path.join(pluginsDir(), 'package.json'),
      JSON.stringify({ name: 'moxxy-user-plugins', dependencies: { zod: '3.20.0', '@example/own-plugin': '^0.1.0' } }),
    );
    await fs.writeFile(
      path.join(pluginsDir(), 'package-lock.json'),
      JSON.stringify({
        name: 'moxxy-user-plugins',
        lockfileVersion: 3,
        packages: {
          '': { dependencies: { zod: '3.20.0', '@example/own-plugin': '^0.1.0' } },
          'node_modules/zod': { version: '3.20.0' },
          'node_modules/zod/node_modules/old-helper': { version: '1.0.0' },
          'node_modules/@example/own-plugin': { version: '0.1.0' },
        },
      }),
    );
    await fs.writeFile(path.join(pluginsDir(), 'node_modules', '.package-lock.json'), '{}');
    await makeSeed({ zod: { version: '3.24.0' } });
    await makeSeedLock({ zod: '3.24.0' }, { 'node_modules/zod': { version: '3.24.0', integrity: 'sha512-zod' } });

    await seedOnce();

    const pkg = JSON.parse(await fs.readFile(path.join(pluginsDir(), 'package.json'), 'utf8'));
    expect(pkg.dependencies).toEqual({ zod: '3.24.0', '@example/own-plugin': '^0.1.0' });
    const lock = JSON.parse(await fs.readFile(path.join(pluginsDir(), 'package-lock.json'), 'utf8'));
    expect(lock.packages['node_modules/zod']).toEqual({ version: '3.24.0', integrity: 'sha512-zod' });
    expect(lock.packages['node_modules/zod/node_modules/old-helper']).toBeUndefined();
    expect(lock.packages['node_modules/@example/own-plugin']).toEqual({ version: '0.1.0' });
    expect(lock.packages[''].dependencies).toEqual(pkg.dependencies);
    // npm's hidden lockfile described the old tree; npm rebuilds it.
    await expect(fs.access(path.join(pluginsDir(), 'node_modules', '.package-lock.json'))).rejects.toThrow();
  });

  it('clears what an interrupted replacement left behind, outside the plugin tree', async () => {
    const leftover = path.join(pluginsDir(), '.seed-staging', 'interrupted', '@moxxy', 'mode-goal');
    await fs.mkdir(leftover, { recursive: true });
    await makeSeed({ '@moxxy/mode-goal': { version: '1.0.0' } });

    await seedOnce();

    await expect(fs.access(path.join(pluginsDir(), '.seed-staging', 'interrupted'))).rejects.toThrow();
  });

  it('keeps the replaced copy and the npm ledger in plugins-backup', async () => {
    await install('@moxxy/plugin-browser', '1.0.0', 'HAND EDIT');
    await fs.writeFile(path.join(pluginsDir(), 'package.json'), JSON.stringify({ name: 'moxxy-user-plugins', dependencies: {} }));
    await makeSeed({ '@moxxy/plugin-browser': { version: '1.0.0', extra: 'NEW BUILD' } });

    await seedOnce();

    const [backup, ...more] = await seedBackups();
    expect(more).toEqual([]);
    expect(await fs.readFile(path.join(backup, '@moxxy', 'plugin-browser', 'dist', 'index.js'), 'utf8')).toBe('HAND EDIT');
    expect(JSON.parse(await fs.readFile(path.join(backup, 'package.json'), 'utf8')).dependencies).toEqual({});
  });

  it('keeps only the backup of the latest replacement', async () => {
    await install('@moxxy/mode-goal', '1.0.0', 'ORIGINAL');
    await makeSeed({ '@moxxy/mode-goal': { version: '1.0.0', extra: 'FIRST' } });
    await seedOnce();
    await makeSeed({ '@moxxy/mode-goal': { version: '1.0.0', extra: 'SECOND' } });

    await seedOnce();

    const backups = await seedBackups();
    expect(backups).toHaveLength(1);
    expect(await fs.readFile(path.join(backups[0] ?? '', '@moxxy', 'mode-goal', 'dist', 'index.js'), 'utf8')).toBe('FIRST');
  });

  it('never removes a folder in plugins-backup that it did not make', async () => {
    const own = path.join(home, 'plugins-backup', '2026-10-03');
    await fs.mkdir(own, { recursive: true });
    await fs.writeFile(path.join(own, 'notes.txt'), 'mine');
    await install('@moxxy/mode-goal', '1.0.0', 'OLD');
    await makeSeed({ '@moxxy/mode-goal': { version: '1.0.0', extra: 'NEW' } });

    await seedOnce();

    expect(await fs.readFile(path.join(own, 'notes.txt'), 'utf8')).toBe('mine');
  });

  it('makes no backup when nothing is replaced', async () => {
    await makeSeed({ '@moxxy/mode-goal': { version: '1.0.0' } });

    await seedOnce();

    expect(await seedBackups()).toEqual([]);
  });

  it('keeps every installed package when the seed carries no fingerprints', async () => {
    await install('@moxxy/mode-goal', '1.0.0', 'OLD');
    await makeSeed({ '@moxxy/mode-goal': { version: '1.0.0', extra: 'NEW' } }, { fingerprints: false });

    expect((await seedOnce()).replaced).toEqual([]);
    expect(await installedCode('@moxxy/mode-goal')).toBe('OLD');
  });
});

describe('the npm ledger after seeding version 2.0.0', () => {
  const name = '@moxxy/mode-goal';
  afterEach(() => vi.restoreAllMocks());

  it.each([
    { what: 'a newer copy it did not list', installed: '2.5.0', listed: undefined, after: '2.5.0' },
    { what: 'a newer copy it listed as older', installed: '2.5.0', listed: '2.0.0', after: '2.5.0' },
    { what: 'a newer copy it listed as an older range', installed: '2.5.0', listed: '^1.0.0', after: '2.5.0' },
    { what: 'a newer copy the way npm wrote it down', installed: '2.5.0', listed: '^2.5.0', after: '^2.5.0' },
    { what: "a newer copy from the person's own folder", installed: '2.5.0', listed: 'file:../fork', after: 'file:../fork' },
    { what: 'an older copy that was replaced', installed: '1.0.0', listed: '^1.0.0', after: '2.0.0' },
    { what: 'a copy that was gone and came back', installed: undefined, listed: '1.0.0', after: '2.0.0' },
  ])('says what is on disk for $what', async ({ installed, listed, after }) => {
    await fs.mkdir(pluginsDir(), { recursive: true });
    if (installed) await install(name, installed, 'INSTALLED');
    if (listed) await writeLedger({ [name]: listed });
    await makeSeed({ [name]: { version: '2.0.0' } });

    await seedOnce();

    expect(await ledger()).toEqual({ [name]: after });
  });

  it('says what is on disk for a package that could not be replaced', async () => {
    await install(name, '1.0.0', 'IN USE');
    await makeSeed({ [name]: { version: '2.0.0' } });
    vi.spyOn(fs, 'cp').mockRejectedValue(new Error('EBUSY'));

    await seedOnce();

    expect(await installedCode(name)).toBe('IN USE');
    expect(await ledger()).toEqual({ [name]: '1.0.0' });
  });

  it('takes the lock along for a copy that came back, so npm does not go looking for that version', async () => {
    const lockFile = path.join(pluginsDir(), 'package-lock.json');
    await fs.mkdir(pluginsDir(), { recursive: true });
    await writeLedger({ [name]: '1.0.0' });
    await fs.writeFile(
      lockFile,
      JSON.stringify({ lockfileVersion: 3, packages: { '': { dependencies: { [name]: '1.0.0' } }, [`node_modules/${name}`]: { version: '1.0.0' } } }),
    );
    await makeSeed({ [name]: { version: '2.0.0' } });
    await makeSeedLock({ [name]: '2.0.0' }, { [`node_modules/${name}`]: { version: '2.0.0' } });

    await seedOnce();

    expect(JSON.parse(await fs.readFile(lockFile, 'utf8')).packages).toEqual({
      '': { dependencies: { [name]: '2.0.0' } },
      [`node_modules/${name}`]: { version: '2.0.0' },
    });
  });

  it('moves the entry of a replaced package the seed itself does not list', async () => {
    await install('zod', '1.0.0', 'OLD ZOD');
    await writeLedger({ zod: '1.0.0' });
    await makeSeed({ zod: { version: '2.0.0' } });
    await fs.writeFile(path.join(resources, 'plugins-seed', 'package.json'), JSON.stringify({ name: 'seed', dependencies: {} }));

    await seedOnce();

    expect(await ledger()).toEqual({ zod: '2.0.0' });
  });
});

describe('seedPluginsFromResources after a launch that was cut short', () => {
  afterEach(() => vi.restoreAllMocks());

  /** The app is closed while it copies `entry`, part of which is already there. */
  async function closedWhileCopying(entry: string): Promise<void> {
    const cp = fs.cp;
    const spy = vi.spyOn(fs, 'cp').mockImplementation(async (from, to, options) => {
      if (!String(from).endsWith(path.join('node_modules', entry))) return cp(from, to, options);
      await fs.mkdir(String(to), { recursive: true });
      await fs.writeFile(path.join(String(to), 'package.json'), '{"name":');
      throw new Error('the app was closed');
    });
    await expect(seedOnce()).rejects.toThrow('the app was closed');
    spy.mockRestore();
  }

  it('goes on with the package it stopped at instead of copying everything again', async () => {
    await install('a-old', '1.0.0', 'OLD A');
    await fs.writeFile(path.join(pluginsDir(), 'package.json'), JSON.stringify({ name: 'moxxy-user-plugins', dependencies: { 'a-old': '1.0.0' } }));
    await makeSeed({ 'a-old': { version: '2.0.0', extra: 'NEW A' }, 'b-new': { version: '1.0.0', extra: 'B' }, 'c-new': { version: '1.0.0', extra: 'C' } });
    await closedWhileCopying('c-new');
    const copies = vi.spyOn(fs, 'cp');

    const res = await seedOnce();

    expect(copies.mock.calls.map(([from]) => path.basename(String(from)))).toEqual(['c-new']);
    expect(await Promise.all(['a-old', 'b-new', 'c-new'].map(installedCode))).toEqual(['NEW A', 'B', 'C']);
    // What the first launch did still counts: its ledger entry and "newly copied".
    expect(res.copied).toContain('b-new');
    expect(res.replaced).toContain('a-old');
    expect(JSON.parse(await fs.readFile(path.join(pluginsDir(), 'package.json'), 'utf8')).dependencies['a-old']).toBe('2.0.0');
  });

  it('keeps the previous copies both launches replaced', async () => {
    await install('a-old', '1.0.0', 'OLD A');
    await install('d-old', '1.0.0', 'OLD D');
    await makeSeed({ 'a-old': { version: '1.0.0', extra: 'NEW A' }, 'c-new': { version: '1.0.0' }, 'd-old': { version: '1.0.0', extra: 'NEW D' } });
    await closedWhileCopying('c-new');

    await seedOnce();

    const kept = await Promise.all(
      (await seedBackups()).flatMap((dir) => ['a-old', 'd-old'].map((name) => fs.readFile(path.join(dir, name, 'dist', 'index.js'), 'utf8').catch(() => null))),
    );
    expect(kept.filter(Boolean).sort()).toEqual(['OLD A', 'OLD D']);
  });

  it('does not take the word of the earlier launch for a package another installer changed', async () => {
    await makeSeed({ 'a-new': { version: '1.0.0', extra: 'FIRST' }, 'c-new': { version: '1.0.0' } });
    await closedWhileCopying('c-new');
    await makeSeed({ 'a-new': { version: '1.0.0', extra: 'SECOND' }, 'c-new': { version: '1.0.0' } });

    await seedOnce();

    expect(await installedCode('a-new')).toBe('SECOND');
  });

  it('copies a package again that is gone since', async () => {
    await makeSeed({ 'a-new': { version: '1.0.0', extra: 'A' }, 'c-new': { version: '1.0.0' } });
    await closedWhileCopying('c-new');
    await removeDir(installedDir('a-new'));

    await seedOnce();

    expect(await installedCode('a-new')).toBe('A');
  });

  it('keeps a package that was updated from npm since, on disk and on the npm ledger', async () => {
    await install('a-old', '1.0.0', 'OLD A');
    await writeLedger({ 'a-old': '1.0.0' });
    await makeSeed({ 'a-old': { version: '2.0.0', extra: 'NEW A' }, 'c-new': { version: '1.0.0' } });
    await makeSeedLock({ 'a-old': '2.0.0' }, { 'node_modules/a-old': { version: '2.0.0' } });
    await closedWhileCopying('c-new');
    await install('a-old', '2.5.0', 'FROM NPM');
    await writeLedger({ 'a-old': '2.5.0' });
    await fs.writeFile(
      path.join(pluginsDir(), 'package-lock.json'),
      JSON.stringify({ lockfileVersion: 3, packages: { '': { dependencies: { 'a-old': '2.5.0' } }, 'node_modules/a-old': { version: '2.5.0' } } }),
    );

    const res = await seedOnce();

    expect(await installedCode('a-old')).toBe('FROM NPM');
    expect(await ledger()).toMatchObject({ 'a-old': '2.5.0' });
    expect(JSON.parse(await fs.readFile(path.join(pluginsDir(), 'package-lock.json'), 'utf8')).packages['node_modules/a-old']).toEqual({ version: '2.5.0' });
    expect(res.skipped).toEqual(['a-old']);
  });

  it('replaces a package again that npm put back to its old version since', async () => {
    await install('a-old', '1.0.0', 'OLD A');
    await writeLedger({ 'a-old': '1.0.0' });
    await makeSeed({ 'a-old': { version: '2.0.0', extra: 'NEW A' }, 'c-new': { version: '1.0.0' } });
    await closedWhileCopying('c-new');
    await install('a-old', '1.0.0', 'OLD A');

    const res = await seedOnce();

    expect(await installedCode('a-old')).toBe('NEW A');
    expect(await ledger()).toMatchObject({ 'a-old': '2.0.0' });
    expect(res.replaced).toContain('a-old');
  });

  it('goes by the later of two installers that were both cut short', async () => {
    const first = { 'a-new': { version: '1.0.0', extra: 'FIRST' }, 'c-new': { version: '1.0.0' } };
    await makeSeed(first);
    await closedWhileCopying('c-new');
    await makeSeed({ ...first, 'a-new': { version: '1.0.0', extra: 'SECOND' } });
    await removeDir(installedDir('c-new'));
    await closedWhileCopying('c-new');
    await makeSeed(first);

    await seedOnce();

    expect(await installedCode('a-new')).toBe('FIRST');
  });

  it('keeps the previous copies of both launches when a package changed in between', async () => {
    await install('a-old', '1.0.0', 'OLD A');
    await install('d-old', '1.0.0', 'OLD D');
    await makeSeed({ 'a-old': { version: '2.0.0' }, 'c-new': { version: '1.0.0' }, 'd-old': { version: '2.0.0' } });
    await closedWhileCopying('c-new');
    await install('a-old', '2.5.0', 'FROM NPM');

    await seedOnce();

    const [first, second] = await seedBackups();
    expect(await fs.readFile(path.join(first ?? '', 'a-old', 'dist', 'index.js'), 'utf8')).toBe('OLD A');
    expect(await fs.readFile(path.join(second ?? '', 'd-old', 'dist', 'index.js'), 'utf8')).toBe('OLD D');
  });

  it('leaves no trace of the interruption once it is done', async () => {
    await makeSeed({ 'a-new': { version: '1.0.0' }, 'c-new': { version: '1.0.0' } });
    await closedWhileCopying('c-new');

    await seedOnce();
    const res = await seedOnce();

    expect(res.copied).toEqual([]);
    expect(res.replaced).toEqual([]);
  });
});

describe('repairSeededPluginManifest', () => {
  it('repairs only generated first-party tarball specs and removes dead entries', async () => {
    const pluginsDir = path.join(home, 'plugins');
    const installed = path.join(
      pluginsDir,
      'node_modules',
      '@moxxy',
      'plugin-provider-anthropic',
    );
    await fs.mkdir(installed, { recursive: true });
    await fs.writeFile(
      path.join(installed, 'package.json'),
      JSON.stringify({ name: '@moxxy/plugin-provider-anthropic', version: '3.4.5' }),
    );
    await fs.writeFile(
      path.join(pluginsDir, 'package.json'),
      JSON.stringify({
        name: 'moxxy-user-plugins',
        dependencies: {
          '@moxxy/plugin-provider-anthropic':
            'file:../../tmp/moxxy-seed-tars-deleted/plugin-provider-anthropic.tgz',
          '@moxxy/plugin-missing':
            'file:../../tmp/moxxy-seed-tars-deleted/plugin-missing.tgz',
          '@example/custom': 'file:../custom-plugin',
        },
      }),
    );
    await fs.writeFile(
      path.join(pluginsDir, 'package-lock.json'),
      JSON.stringify({
        name: 'moxxy-user-plugins',
        lockfileVersion: 3,
        packages: {
          '': {
            dependencies: {
              '@moxxy/plugin-provider-anthropic':
                'file:../../tmp/moxxy-seed-tars-deleted/plugin-provider-anthropic.tgz',
              '@example/custom': 'file:../custom-plugin',
            },
          },
          'node_modules/@moxxy/plugin-provider-anthropic': {
            version: '3.4.5',
            resolved:
              'file:../../tmp/moxxy-seed-tars-deleted/plugin-provider-anthropic.tgz',
            integrity: 'sha512-transient-tarball',
          },
          'node_modules/@example/custom': {
            version: '1.0.0',
            resolved: 'file:../custom-plugin',
          },
        },
      }),
    );

    const repaired = await repairSeededPluginManifest(pluginsDir);

    expect(repaired.replaced).toEqual(['@moxxy/plugin-provider-anthropic']);
    expect(repaired.removed).toEqual(['@moxxy/plugin-missing']);
    const pkg = JSON.parse(await fs.readFile(path.join(pluginsDir, 'package.json'), 'utf8'));
    expect(pkg.dependencies['@moxxy/plugin-provider-anthropic']).toBe('3.4.5');
    expect(pkg.dependencies['@moxxy/plugin-missing']).toBeUndefined();
    expect(pkg.dependencies['@example/custom']).toBe('file:../custom-plugin');
    const lock = JSON.parse(
      await fs.readFile(path.join(pluginsDir, 'package-lock.json'), 'utf8'),
    );
    expect(lock.packages[''].dependencies).toEqual(pkg.dependencies);
    expect(
      lock.packages['node_modules/@moxxy/plugin-provider-anthropic'].resolved,
    ).toBeUndefined();
    expect(
      lock.packages['node_modules/@moxxy/plugin-provider-anthropic'].integrity,
    ).toBeUndefined();
    expect(lock.packages['node_modules/@example/custom'].resolved).toBe(
      'file:../custom-plugin',
    );
  });
});
