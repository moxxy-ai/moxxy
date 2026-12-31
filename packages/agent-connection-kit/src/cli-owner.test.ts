import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, symlinkSync, truncateSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { removeDirSync } from '@moxxy/vitest-preset/fs';
import { agentCliOrigin, agentCliUpdatePlan, commandToType, nodeFiles } from './cli-owner.js';
import type { AgentCliSource, AgentCliUpdatePlan, CliFiles, CliProgram } from './cli-owner.js';

const NI: CliProgram = {
  name: 'Ni',
  command: 'ni',
  npmPackage: '@antfu/ni',
  legacyNpmPackages: ['ni-classic'],
  installDirs: ['.local/bin', '.ni/bin'],
};

interface RecordedFolder { readonly folder: string; readonly holds: ReadonlyArray<string> }

interface RecordedCopy {
  readonly label: string;
  readonly found: string;
  readonly links: ReadonlyArray<{ readonly file: string; readonly linksTo: string }>;
  readonly real: string;
  readonly content: string;
  readonly folderOfTheCommand: ReadonlyArray<string>;
  readonly foldersAboveTheRealFile: ReadonlyArray<RecordedFolder>;
}

type Unix = 'darwin' | 'linux';
const UNIX: ReadonlyArray<Unix> = ['darwin', 'linux'];

function recorded(platform: Unix): ReadonlyArray<RecordedCopy> {
  const read = (name: string): string => readFileSync(fileURLToPath(new URL(`./fixtures/cli-layouts/${name}.json`, import.meta.url)), 'utf8');
  const usualPnpm = platform === 'darwin' ? '<HOME>/Library/pnpm' : '<HOME>/.local/share/pnpm';
  const texts = [read(platform), read('binary-by-pnpm').replaceAll('<HOME>/Library/pnpm', usualPnpm)];
  return texts.flatMap((text) => {
    const data: { readonly rows: ReadonlyArray<RecordedCopy> } = JSON.parse(text);
    return data.rows;
  });
}

/** The folders a recording is about: the home, the working folder and where root's yarn installs. */
const RECORDED_PLACE = /^(<HOME>|<WORK>|\/usr\/local)/;

describe.each(UNIX)('the recordings from %s', (platform) => {
  it('list only the folders of the installed copies, nothing else of the computer they were made on', () => {
    const folders = recorded(platform).flatMap((row) => row.foldersAboveTheRealFile.map(({ folder }) => folder));
    expect(folders.filter((folder) => !RECORDED_PLACE.test(folder))).toEqual([]);
  });
});

/** These lay out real folders and links as macOS and Linux have them, which Windows cannot. */
const onRealDisk = describe.skipIf(process.platform === 'win32');

const temporary: string[] = [];
afterAll(() => {
  for (const folder of temporary) removeDirSync(folder);
});

interface Computer { readonly base: string; readonly home: string; readonly work: string; readonly platform: Unix }

function computer(platform: Unix = 'darwin'): Computer {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'cli owner ')));
  temporary.push(base);
  const home = join(base, 'my home');
  const work = join(base, 'work');
  mkdirSync(home);
  mkdirSync(work);
  return { base, home, work, platform };
}

function write(file: string, content = ''): string {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content, { mode: 0o755 });
  return file;
}

function link(file: string, target: string): string {
  mkdirSync(dirname(file), { recursive: true });
  symlinkSync(target, file);
  return file;
}

const LOOKS_LIKE_A_FILE = /\.(json|lock|lockb|yaml|toml|md|mjs|v4)$|^(LICENSE|\.yarn-integrity|\.mise-state|\.vp-owned)$/;

/** Text the recording has only the name of. A global folder lists packages; a project also has a name of its own. */
function packageJson(folder: string): string {
  const dependencies = { '@antfu/ni': '^0.21.0' };
  return JSON.stringify(basename(folder) === 'projekt' ? { name: 'projekt', dependencies } : { dependencies });
}

function fill(folder: string, holds: ReadonlyArray<string>): void {
  mkdirSync(folder, { recursive: true });
  for (const name of holds) {
    const path = join(folder, name);
    if (existsSync(path)) continue;
    if (LOOKS_LIKE_A_FILE.test(name)) write(path, name === 'package.json' ? packageJson(folder) : '');
    else mkdirSync(path);
  }
}

function writeProgram(file: string, content: string): void {
  const size = /^\(binary or long, (\d+) bytes/.exec(content)?.[1];
  write(file, size === undefined ? content : '\u007fELF\u0000\u0000');
  if (size !== undefined) truncateSync(file, Number(size));
}

/** `aliases/default/lib/x` and `versions/22/lib/x` are one file: the folder before the shared end is itself a link. */
function linkSwitchedFolder(named: string, real: string): void {
  const [a, b] = [named.split('/'), real.split('/')];
  while (a.length > 1 && a.at(-1) === b.at(-1)) {
    a.pop();
    b.pop();
  }
  if (a.join('/') !== b.join('/') && !existsSync(a.join('/'))) link(a.join('/'), b.join('/'));
}

interface Installed extends Computer { readonly file: string; readonly at: (path: string) => string }

/** Lays one recorded copy out as real folders, files and links. */
function install(label: string, on: Unix | Computer = 'darwin'): Installed {
  const pc = typeof on === 'string' ? computer(on) : on;
  const row = recorded(pc.platform).find((one) => one.label === label);
  if (row === undefined) throw new Error(`no recorded copy: ${label}`);
  const at = (path: string): string =>
    path.replaceAll('<HOME>', pc.home).replaceAll('<WORK>', pc.work).replace(/^\/usr\/local/, join(pc.base, 'usr/local'));

  writeProgram(at(row.real), at(row.content));
  let place = row.found;
  for (const { file, linksTo } of row.links) {
    const target = linksTo.startsWith('.') ? join(dirname(place), linksTo).replace(/^.*\/usr\/local/, '/usr/local') : linksTo;
    linkSwitchedFolder(at(target), row.links.at(-1)?.file === file ? at(row.real) : at(target));
    link(at(file), linksTo.startsWith('.') ? relative(dirname(at(file)), at(target)) : at(target));
    place = target;
  }
  for (const name of row.folderOfTheCommand) {
    const path = join(dirname(at(row.found)), name);
    if (!existsSync(path) && !['global', 'store'].includes(name)) write(path);
  }
  for (const { folder, holds } of row.foldersAboveTheRealFile) {
    if (!['<HOME>', '<WORK>', '/usr/local/share/.config'].includes(folder)) fill(at(folder), holds);
  }
  return { ...pc, file: at(row.found), at };
}

interface Asked { readonly home: string; readonly platform: Unix; readonly file: string }

function originOf(copy: Asked, program: CliProgram = NI): AgentCliSource {
  return agentCliOrigin(program, copy.file, { home: copy.home, platform: copy.platform });
}

function planOf(copy: Asked, program: CliProgram = NI): AgentCliUpdatePlan {
  return agentCliUpdatePlan(program, copy.file, originOf(copy, program));
}

function hintOf(copy: Asked, program: CliProgram = NI): string {
  const plan = planOf(copy, program);
  if (plan.kind !== 'manual') throw new Error(`expected a hint, got ${JSON.stringify(plan)}`);
  return plan.hint;
}

const BY_HAND = 'it was installed by hand or with a tool Moxxy does not know, which is why Moxxy cannot update it; update it the same way you installed it, or remove it and install Ni from Moxxy';

const cannotReach = (tool: string): string => `it was installed with ${tool}, but Moxxy cannot tell how to reach exactly this copy; update it with ${tool}`;
const managedBy = (tool: string): string => `it is managed by ${tool}; update it with ${tool}`;

const npmInto = (prefix: string): AgentCliUpdatePlan => ({
  kind: 'run',
  command: 'npm',
  args: ['install', '@antfu/ni@latest', '--global', '--prefix', prefix, '--allow-scripts=@antfu/ni'],
});

onRealDisk.each(UNIX)('a copy from npm on %s is updated by npm in the very folder it lives in', (platform) => {
  it.each([
    ['npm, own prefix', '<HOME>/.npm-global'],
    ['npm of a second Node', '<WORK>/n22'],
    ['nvm', '<HOME>/.nvm/versions/node/v22.22.0'],
    ['asdf, file of the node it keeps', '<HOME>/.asdf/installs/nodejs/22.22.0'],
    ['fnm, default alias', '<HOME>/.local/share/fnm/node-versions/v22.22.0/installation'],
  ])('%s', (label, prefix) => {
    const copy = install(label, platform);
    expect(originOf(copy)).toMatchObject({ origin: 'npm', npmPrefix: copy.at(prefix) });
    expect(planOf(copy)).toEqual(npmInto(copy.at(prefix)));
  });
});

function npmPackage(prefix: string, name = '@antfu/ni', command = 'ni'): string {
  write(join(prefix, 'lib/node_modules', name, 'bin/ni.mjs'), '#!/usr/bin/env node\n');
  return link(join(prefix, 'bin', command), `../lib/node_modules/${name}/bin/ni.mjs`);
}

onRealDisk('a copy from npm of a Node that another tool keeps is updated by npm', () => {
  it('in the Node that mise keeps, also through its short version name', () => {
    const pc = computer();
    const node = join(pc.home, '.local/share/mise/installs/node/24.1.0');
    npmPackage(node);
    write(join(node, 'bin/node'));
    link(join(dirname(node), '24'), './24.1.0');
    expect(planOf({ ...pc, file: join(node, 'bin/ni') })).toEqual(npmInto(node));
    expect(planOf({ ...pc, file: join(dirname(node), '24/bin/ni') })).toEqual(npmInto(node));
  });

  it('in the Node that mise keeps in a folder with a name of its own, recognised by the Node in it', () => {
    const pc = computer();
    const node = join(pc.home, '.local/share/mise/installs/node-hlencrst');
    npmPackage(node);
    write(join(node, 'bin/node'));
    expect(planOf({ ...pc, file: join(node, 'bin/ni') })).toEqual(npmInto(node));
  });

  it('in the Node of the Homebrew Cellar, also through its opt folder', () => {
    const pc = computer();
    const keg = join(pc.base, 'homebrew/Cellar/node@22/22.1.0');
    npmPackage(keg);
    link(join(pc.base, 'homebrew/opt/node@22'), '../Cellar/node@22/22.1.0');
    expect(planOf({ ...pc, file: join(keg, 'bin/ni') })).toEqual(npmInto(keg));
    expect(planOf({ ...pc, file: join(pc.base, 'homebrew/opt/node@22/bin/ni') })).toEqual(npmInto(keg));
  });

  it('in the Homebrew folder itself, where its newest Node puts global packages', () => {
    const pc = computer();
    const prefix = join(pc.base, 'homebrew');
    expect(planOf({ ...pc, file: npmPackage(prefix) })).toEqual(npmInto(prefix));
  });

  it('in ~/.local used as an npm folder, although the vendor installs there too', () => {
    const pc = computer();
    const prefix = join(pc.home, '.local');
    expect(planOf({ ...pc, file: npmPackage(prefix) })).toEqual(npmInto(prefix));
  });

  it('in a folder where someone once installed something without "--global", which leaves a package.json', () => {
    const pc = computer();
    const prefix = join(pc.home, '.npm-global');
    write(join(prefix, 'lib/package.json'), '{ "dependencies": { "left-pad": "^1.3.0" } }');
    expect(planOf({ ...pc, file: npmPackage(prefix) })).toEqual(npmInto(prefix));
  });

  it('in the Node that proto keeps', () => {
    const pc = computer();
    const node = join(pc.home, '.proto/tools/node/22.0.0');
    expect(planOf({ ...pc, file: npmPackage(node) })).toEqual(npmInto(node));
  });

  it('in the Node behind a folder fnm makes for one terminal, which is gone when the terminal closes', () => {
    const pc = computer();
    const node = join(pc.home, '.local/share/fnm/node-versions/v22.22.0/installation');
    npmPackage(node);
    link(join(pc.home, '.local/share/fnm/aliases/default'), node);
    const terminal = link(join(pc.home, '.local/state/fnm_multishells/4711_1'), join(pc.home, '.local/share/fnm/aliases/default'));
    expect(planOf({ ...pc, file: join(terminal, 'bin/ni') })).toEqual(npmInto(node));
  });

  it('when a link in another folder leads to it', () => {
    const pc = computer();
    const prefix = join(pc.home, '.nvm/versions/node/v22.22.0');
    const file = link(join(pc.home, '.local/bin/ni'), npmPackage(prefix));
    expect(planOf({ ...pc, file })).toEqual(npmInto(prefix));
  });
});

onRealDisk('a copy nobody can vouch for is left alone', () => {
  it('a downloaded file', () => {
    const pc = computer();
    const file = write(join(pc.home, 'Downloads/ni'), '\u0000binary');
    expect(originOf({ ...pc, file }).origin).toBe('unknown');
    expect(hintOf({ ...pc, file })).toBe(BY_HAND);
  });

  it.each(['yarn/bin', 'pnpm', '.bun/bin', 'npm/bin', '.volta/bin', 'mise/bin', 'vite-plus/bin', 'homebrew/bin'])('a file in a folder that merely has the name of a tool: %s', (folder) => {
    const pc = computer();
    const file = write(join(pc.work, folder, 'ni'), '#!/bin/sh\necho hello\n');
    expect(originOf({ ...pc, file }).origin).toBe('unknown');
    expect(hintOf({ ...pc, file })).toBe(BY_HAND);
  });
});

/** `commands` is where this copy's command lies: PNPM_HOME, or its "bin" since version 11. */
const pnpmInto = (home: string, commands = home, name = '@antfu/ni'): AgentCliUpdatePlan => ({
  kind: 'run',
  command: 'pnpm',
  args: ['add', '--global', `--config.global-bin-dir=${commands}`, `--allow-build=${name}`, `${name}@latest`],
  env: { PNPM_HOME: home },
  startIn: home,
  optional: `--allow-build=${name}`,
});

/** A start script like the recorded ones of pnpm. */
function startScript(target: string, nodePath = ''): string {
  return `#!/bin/sh
basedir=$(dirname "$(echo "$0" | sed -e 's,\\\\,/,g')")
export NODE_PATH="${nodePath}"
if [ -x "$basedir/node" ]; then
  exec "$basedir/node"  "$basedir/${target}" "$@"
else
  exec node  "$basedir/${target}" "$@"
fi
`;
}

const PNPM_TARGET = 'global/5/.pnpm/@antfu+ni@0.21.0/node_modules/@antfu/ni/bin/ni.mjs';

onRealDisk.each(UNIX)('a copy from pnpm on %s is updated by pnpm in the same PNPM_HOME', (platform) => {
  it.each([
    ['pnpm, usual folder', platform === 'darwin' ? '<HOME>/Library/pnpm' : '<HOME>/.local/share/pnpm', ''],
    ['pnpm, own folder', '<WORK>/inne/pn', ''],
    ['newest pnpm, own folder', '<WORK>/inne/pn11', 'bin'],
  ])('%s', (label, home, commands) => {
    const copy = install(label, platform);
    expect(originOf(copy)).toMatchObject({ origin: 'pnpm', package: '@antfu/ni' });
    expect(planOf(copy)).toEqual(pnpmInto(copy.at(home), join(copy.at(home), commands)));
  });
});

const OPENCODE: CliProgram = { name: 'OpenCode', command: 'opencode', npmPackage: '@opencode/cli', installDirs: ['.opencode/bin'] };

onRealDisk.each(UNIX)('a program that is a binary, from pnpm on %s, is updated by pnpm in the same PNPM_HOME', (platform) => {
  const OLD_PACKAGES = 'global/5/.pnpm/@opencode+cli@2.5.0/node_modules';
  const NEW_PACKAGES = 'global/v11/3111fef87e941e471bcc6687110383058e154fef0e476eb15783389638fccfe9/node_modules';

  it.each([
    ['OpenCode by pnpm 10, usual folder', platform === 'darwin' ? '<HOME>/Library/pnpm' : '<HOME>/.local/share/pnpm', '', OLD_PACKAGES],
    ['OpenCode by pnpm 10, own folder', '<WORK>/inne/pn', '', OLD_PACKAGES],
    ['OpenCode by pnpm 12, own folder', '<WORK>/inne/pn11', 'bin', NEW_PACKAGES],
  ])('%s', (label, home, commands, packages) => {
    const copy = install(label, platform);
    write(join(copy.at(home), packages, '@opencode/cli/bin/opencode.exe'), '\u007fELF\u0000');
    expect(originOf(copy, OPENCODE)).toMatchObject({ origin: 'pnpm', package: '@opencode/cli' });
    expect(planOf(copy, OPENCODE)).toEqual(pnpmInto(copy.at(home), join(copy.at(home), commands), '@opencode/cli'));
  });
});

onRealDisk('a copy from pnpm', () => {
  it('stays with pnpm when Corepack, kept in an npm folder, started it', () => {
    const pc = computer();
    const home = join(pc.home, 'Library/pnpm');
    const nodePath = [
      join(pc.home, '.cache/node/corepack/v1/pnpm/10.18.0/dist/node_modules'),
      join(pc.home, '.nvm/versions/node/v22.22.0/lib/node_modules/@antfu/ni/node_modules'),
      '$basedir/../../.npm-global/lib/node_modules/@antfu/ni/node_modules',
    ].join(':');
    const file = write(join(home, 'ni'), startScript(PNPM_TARGET, nodePath));
    expect(planOf({ ...pc, file })).toEqual(pnpmInto(home));
  });

  it('stays with pnpm when pnpm itself came from mise', () => {
    const pc = computer();
    const home = join(pc.home, 'Library/pnpm');
    const file = write(join(home, 'ni'), startScript(PNPM_TARGET, join(pc.home, '.local/share/mise/installs/pnpm/10.18.0/dist/node_modules')));
    expect(planOf({ ...pc, file })).toEqual(pnpmInto(home));
  });

  it('is found behind a link from ~/.local/bin', () => {
    const pc = computer();
    const home = join(pc.home, 'Library/pnpm');
    write(join(home, 'bin/ni'), startScript('../global/v11/3a60/node_modules/@antfu/ni/bin/ni.mjs'));
    const file = link(join(pc.home, '.local/bin/ni'), '../../Library/pnpm/bin/ni');
    expect(planOf({ ...pc, file })).toEqual(pnpmInto(home, join(home, 'bin')));
  });

  it('in folders set one by one is left alone, because PNPM_HOME would lead to another copy', () => {
    const pc = computer();
    const commands = write(join(pc.work, 'commands/ni'), startScript(`../packages/${PNPM_TARGET}`));
    const packages = write(join(pc.work, 'tools/ni'), startScript('../my packages/5/.pnpm/@antfu+ni@0.21.0/node_modules/@antfu/ni/bin/ni.mjs'));
    for (const file of [commands, packages]) {
      expect(originOf({ ...pc, file }).origin).toBe('pnpm');
      expect(hintOf({ ...pc, file })).toBe(cannotReach('pnpm'));
    }
  });
});

const yarnInto = (packages: string, prefix: string): AgentCliUpdatePlan => ({
  kind: 'run',
  command: 'yarn',
  args: ['global', 'add', '@antfu/ni@latest', '--global-folder', packages, '--prefix', prefix],
  startIn: packages,
});

const bunInto = (packages: string, commands: string): AgentCliUpdatePlan => ({
  kind: 'run',
  command: 'bun',
  args: ['add', '--global', '@antfu/ni@latest'],
  env: { BUN_INSTALL_GLOBAL_DIR: packages, BUN_INSTALL_BIN: commands },
});

onRealDisk.each(UNIX)('a copy from yarn or bun on %s is updated by the same tool in the same two folders', (platform) => {
  it.each([
    ['yarn, usual folder', platform === 'darwin' ? '<HOME>/.config/yarn/global' : '/usr/local/share/.config/yarn/global', '<HOME>/.yarn'],
    ['yarn, own folder', '<WORK>/inne/yg', '<WORK>/inne/yp'],
  ])('%s', (label, packages, prefix) => {
    const copy = install(label, platform);
    expect(originOf(copy)).toMatchObject({ origin: 'yarn', package: '@antfu/ni' });
    expect(planOf(copy)).toEqual(yarnInto(copy.at(packages), copy.at(prefix)));
  });

  it.each([
    ['bun, usual folder', '<HOME>/.bun'],
    ['bun, own folder', '<WORK>/inne/bun'],
  ])('%s', (label, folder) => {
    const copy = install(label, platform);
    expect(originOf(copy)).toMatchObject({ origin: 'bun', package: '@antfu/ni' });
    expect(planOf(copy)).toEqual(bunInto(copy.at(`${folder}/install/global`), copy.at(`${folder}/bin`)));
  });
});

interface Packages { readonly folder: string; readonly lock: string; readonly manifest?: object; readonly name?: string }

/** A folder of packages with the command in `node_modules/.bin`, as yarn, bun, npm and pnpm leave it. */
function packagesIn({ folder, lock, manifest = { dependencies: { '@antfu/ni': '^0.21.0' } }, name = '@antfu/ni' }: Packages): string {
  write(join(folder, 'package.json'), JSON.stringify(manifest));
  write(join(folder, lock));
  write(join(folder, 'node_modules', name, 'bin/ni.mjs'), '#!/usr/bin/env node\n');
  return link(join(folder, 'node_modules/.bin/ni'), `../${name}/bin/ni.mjs`);
}

const inProject = (folder: string): string => `it belongs to the project in ${folder}; update the package @antfu/ni in that project`;

onRealDisk('a copy from yarn', () => {
  it('linked straight into ~/.local/bin is updated there, although the vendor installs there too', () => {
    const pc = computer();
    const packages = join(pc.home, '.config/yarn/global');
    const file = link(join(pc.home, '.local/bin/ni'), packagesIn({ folder: packages, lock: 'yarn.lock' }));
    expect(planOf({ ...pc, file })).toEqual(yarnInto(packages, join(pc.home, '.local')));
  });

  it('linked by hand from another folder keeps the folder yarn itself uses', () => {
    const copy = install('yarn, usual folder');
    const file = link(join(copy.work, 'my commands/ni'), copy.file);
    expect(planOf({ ...copy, file })).toEqual(yarnInto(copy.at('<HOME>/.config/yarn/global'), copy.at('<HOME>/.yarn')));
  });

  it('found inside its package folder is updated when the usual command folder leads to it', () => {
    const copy = install('yarn, usual folder');
    const packages = copy.at('<HOME>/.config/yarn/global');
    expect(planOf({ ...copy, file: join(packages, 'node_modules/.bin/ni') })).toEqual(yarnInto(packages, copy.at('<HOME>/.yarn')));
  });

  it('found inside its package folder gets a command to type when the command folder is not known', () => {
    const pc = computer();
    const packages = join(pc.home, '.config/yarn/global');
    const file = packagesIn({ folder: packages, lock: 'yarn.lock' });
    expect(originOf({ ...pc, file }).origin).toBe('yarn');
    expect(hintOf({ ...pc, file })).toBe(
      `it was installed with yarn, but Moxxy cannot tell where yarn keeps its commands; update it with: yarn global add @antfu/ni@latest --global-folder '${packages}'`,
    );
  });

  it('in a command folder not called "bin" is left alone, because yarn always writes to "bin"', () => {
    const pc = computer();
    const file = link(join(pc.work, 'commands/ni'), packagesIn({ folder: join(pc.work, 'yg'), lock: 'yarn.lock' }));
    expect(hintOf({ ...pc, file })).toContain('yarn global add @antfu/ni@latest --global-folder');
  });
});

onRealDisk('a copy from bun', () => {
  it('with its packages and its commands in two unrelated folders goes back to both', () => {
    const pc = computer();
    const packages = join(pc.work, 'bun packages');
    packagesIn({ folder: packages, lock: 'bun.lock' });
    const file = link(join(pc.home, '.local/bin/ni'), join(packages, 'node_modules/@antfu/ni/bin/ni.mjs'));
    expect(planOf({ ...pc, file })).toEqual(bunInto(packages, join(pc.home, '.local/bin')));
  });

  /** What bun leaves of a package with its program in another one, made for each system: it links the command to that one. */
  function linkedToItsPart(pc: Computer, part: string): string {
    const packages = join(pc.home, '.bun/install/global');
    packagesIn({ folder: packages, lock: 'bun.lock' });
    write(join(packages, 'node_modules/@antfu/ni/package.json'), JSON.stringify({ name: '@antfu/ni', optionalDependencies: { '@antfu/ni-darwin-arm64': '1.0.0' } }));
    write(join(packages, 'node_modules', part, 'ni'));
    return link(join(pc.home, '.bun/bin/ni'), `../install/global/node_modules/${part}/ni`);
  }

  it('is known by its package when bun links the command to the part of it for this system', () => {
    const pc = computer();
    const file = linkedToItsPart(pc, '@antfu/ni-darwin-arm64');
    expect(originOf({ ...pc, file })).toMatchObject({ origin: 'bun', package: '@antfu/ni' });
    expect(planOf({ ...pc, file })).toEqual(bunInto(join(pc.home, '.bun/install/global'), join(pc.home, '.bun/bin')));
  });

  it('is still not ours when another package beside it has the command', () => {
    const pc = computer();
    const file = linkedToItsPart(pc, 'ni-of-someone');
    expect(hintOf({ ...pc, file })).toBe('it comes from the npm package ni-of-someone, not from @antfu/ni; update ni-of-someone with bun');
  });

  it('is updated with its install script when it does not start without it, which bun must be told', () => {
    const pc = computer();
    const packages = join(pc.home, '.bun/install/global');
    packagesIn({ folder: packages, lock: 'bun.lock' });
    const file = link(join(pc.home, '.bun/bin/ni'), '../install/global/node_modules/@antfu/ni/bin/ni.mjs');
    expect(planOf({ ...pc, file }, { ...NI, needsInstallScript: true })).toMatchObject({ command: 'bun', args: ['add', '--global', '--trust', '@antfu/ni@latest'] });
  });
});

onRealDisk('a copy inside a project is updated in that project', () => {
  it.each(UNIX)('as recorded on %s', (platform) => {
    const copy = install('copy of a project', platform);
    expect(originOf(copy).origin).toBe('unknown');
    expect(hintOf(copy)).toBe(inProject(copy.at('<WORK>/projekt')));
  });

  it.each(['yarn.lock', 'bun.lock', 'package-lock.json'])('also when a link outside leads into it (%s)', (lock) => {
    const pc = computer();
    const folder = join(pc.work, 'my site');
    const command = packagesIn({ folder, lock, manifest: { name: 'my-site', scripts: {}, dependencies: {} } });
    const toCommand = link(join(pc.home, 'bin/ni'), command);
    const toPackage = link(join(pc.home, 'links/ni'), join(folder, 'node_modules/@antfu/ni/bin/ni.mjs'));
    expect(hintOf({ ...pc, file: toCommand })).toBe(inProject(folder));
    expect(hintOf({ ...pc, file: toPackage })).toBe(inProject(folder));
  });

  it('also when the project has no name but holds more than packages', () => {
    const pc = computer();
    const folder = join(pc.work, 'notes');
    const command = packagesIn({ folder, lock: 'yarn.lock' });
    write(join(folder, 'src/index.js'));
    expect(hintOf({ ...pc, file: link(join(pc.home, 'bin/ni'), command) })).toBe(inProject(folder));
  });

  it('also when bun installed it and the project has no name', () => {
    const pc = computer();
    const folder = join(pc.work, 'notes');
    const command = packagesIn({ folder, lock: 'bun.lock' });
    expect(hintOf({ ...pc, file: command })).toBe(inProject(folder));
    expect(hintOf({ ...pc, file: link(join(pc.home, 'bin/ni'), command) })).toBe(inProject(folder));
  });

  it('also when the project is in a folder called "lib"', () => {
    const pc = computer();
    const folder = join(pc.work, 'lib');
    expect(hintOf({ ...pc, file: packagesIn({ folder, lock: 'package-lock.json', manifest: { name: 'lib' } }) })).toBe(inProject(folder));
  });

  it('also when pnpm installed the project', () => {
    const pc = computer();
    const file = write(join(pc.work, 'site/node_modules/.bin/ni'), startScript('../.pnpm/@antfu+ni@0.21.0/node_modules/@antfu/ni/bin/ni.mjs'));
    expect(hintOf({ ...pc, file })).toBe(inProject(join(pc.work, 'site')));
  });
});

const voltaInto = (home: string): AgentCliUpdatePlan => ({ kind: 'run', command: 'volta', args: ['install', '@antfu/ni@latest'], env: { VOLTA_HOME: home } });
const VITE_PLUS: AgentCliUpdatePlan = { kind: 'run', command: 'vp', args: ['install', '-g', '@antfu/ni@latest'] };

function volta(home: string, launcher = join(home, 'bin/volta-shim')): string {
  mkdirSync(join(home, 'tools/image/packages/@antfu/ni'), { recursive: true });
  if (!existsSync(launcher)) write(launcher, '\u0000');
  return link(join(home, 'bin/ni'), launcher);
}

function vitePlus(root: string): string {
  write(join(root, '1.12.0/bin/vp'), '\u0000');
  link(join(root, 'current'), '1.12.0');
  link(join(root, 'bin/vp'), '../current/bin/vp');
  mkdirSync(join(root, 'packages/@antfu/ni'), { recursive: true });
  return link(join(root, 'bin/ni'), join(root, 'current/bin/vp'));
}

onRealDisk('a copy from Volta is updated by Volta in the same VOLTA_HOME', () => {
  it.each(UNIX)('in the usual folder, as recorded on %s', (platform) => {
    const copy = install('Volta', platform);
    expect(originOf(copy).origin).toBe('volta');
    expect(planOf(copy)).toEqual(voltaInto(copy.at('<HOME>/.volta')));
  });

  it('in a folder of its own, also behind a link from ~/.local/bin', () => {
    const pc = computer();
    const home = join(pc.work, 'my volta');
    const file = volta(home);
    expect(planOf({ ...pc, file })).toEqual(voltaInto(home));
    expect(planOf({ ...pc, file: link(join(pc.home, '.local/bin/ni'), file) })).toEqual(voltaInto(home));
  });

  it('when Volta itself came from Homebrew', () => {
    const pc = computer();
    const launcher = write(join(pc.base, 'homebrew/Cellar/volta/2.0.2/bin/volta-shim'), '\u0000');
    const home = join(pc.home, '.volta');
    expect(planOf({ ...pc, file: volta(home, launcher) })).toEqual(voltaInto(home));
  });

  it('but not when Volta has only other packages, so the command is not from ours', () => {
    const pc = computer();
    const home = join(pc.home, '.volta');
    const file = volta(home);
    removeDirSync(join(home, 'tools/image/packages/@antfu'));
    mkdirSync(join(home, 'tools/image/packages/another'));
    expect(hintOf({ ...pc, file })).toBe(cannotReach('Volta'));
  });

  it('but not when a link by hand leads to the launcher from a folder Volta does not use', () => {
    const pc = computer();
    const file = link(join(pc.work, 'bin/ni'), volta(join(pc.home, '.volta')).replace(/ni$/, 'volta-shim'));
    expect(hintOf({ ...pc, file })).toBe(cannotReach('Volta'));
  });
});

onRealDisk('a copy from Vite+ is updated by vp', () => {
  it('in the usual folder, as recorded', () => {
    const copy = install('Vite+');
    expect(originOf(copy).origin).toBe('vite-plus');
    expect(planOf(copy)).toEqual(VITE_PLUS);
  });

  it.each(['.vite-plus', '.local/share/vite-plus'])('in ~/%s', (folder) => {
    const pc = computer('linux');
    expect(planOf({ ...pc, file: vitePlus(join(pc.home, folder)) })).toEqual(VITE_PLUS);
  });

  it('but not with both the old and the new folder in use, because vp could reach the other one', () => {
    const pc = computer();
    const files = ['.vite-plus', '.local/share/vite-plus'].map((folder) => vitePlus(join(pc.home, folder)));
    for (const file of files) expect(hintOf({ ...pc, file })).toBe(cannotReach('Vite+'));
  });

  it('also when a link to vp that leads nowhere is left in the other folder', () => {
    const pc = computer();
    link(join(pc.home, '.vite-plus/bin/vp'), '../current/bin/vp');
    expect(planOf({ ...pc, file: vitePlus(join(pc.home, '.local/share/vite-plus')) })).toEqual(VITE_PLUS);
  });

  it('but not in a folder of its own, because nothing says how to tell vp about it', () => {
    const pc = computer();
    const file = vitePlus(join(pc.work, 'vp'));
    expect(originOf({ ...pc, file }).origin).toBe('vite-plus');
    expect(hintOf({ ...pc, file })).toBe(cannotReach('Vite+'));
  });
});

onRealDisk('a copy from mise is updated with mise by the person', () => {
  const WITH_MISE = managedBy('mise');

  it.each(UNIX)('a tool mise installed, as recorded on %s', (platform) => {
    const copy = install('mise', platform);
    expect(originOf(copy).origin).toBe('mise');
    expect(hintOf(copy)).toBe(WITH_MISE);
  });

  it('a tool mise installed with npm, although it looks like an npm folder', () => {
    const pc = computer();
    const file = npmPackage(join(pc.home, '.local/share/mise/installs/npm-antfu-ni/0.21.0'));
    expect(originOf({ ...pc, file }).origin).toBe('mise');
  });

  it('a tool in a folder of its own, recognised by the list mise keeps there', () => {
    const pc = computer();
    write(join(pc.work, 'tools/.mise-installs.toml'));
    expect(originOf({ ...pc, file: write(join(pc.work, 'tools/ni/1.0.0/ni'), '\u0000') }).origin).toBe('mise');
  });

  it('a command in its shims folder, also when mise came from Homebrew', () => {
    const pc = computer();
    const mise = write(join(pc.base, 'homebrew/Cellar/mise/2026.12.1/bin/mise'), '\u0000');
    const viaBin = link(join(pc.base, 'homebrew/bin/mise'), '../Cellar/mise/2026.12.1/bin/mise');
    for (const [folder, target] of [['.local/share/mise/shims', mise], ['.local/bin', viaBin]] as const) {
      expect(originOf({ ...pc, file: link(join(pc.home, folder, 'ni'), target) }).origin).toBe('mise');
    }
  });

  it('a start script in its shims folder', () => {
    const pc = computer();
    const file = write(join(pc.home, '.local/share/mise/shims/ni'), '#!/bin/sh\nexec "$HOME/.local/share/mise/installs/ni/1/ni" "$@"\n');
    expect(originOf({ ...pc, file }).origin).toBe('mise');
  });
});

onRealDisk('a copy from asdf or proto is updated with that tool by the person', () => {
  it.each(UNIX)('an asdf shim, as recorded on %s', (platform) => {
    const copy = install('asdf, shim on PATH', platform);
    expect(originOf(copy).origin).toBe('unknown');
    expect(hintOf(copy)).toBe(managedBy('asdf'));
  });

  it('an asdf shim in a folder of its own', () => {
    const pc = computer();
    const file = write(join(pc.work, 'versions/shims/ni'), '#!/usr/bin/env bash\n# asdf-plugin: ni 1.0.0\nexec /opt/asdf/bin/asdf exec "ni" "$@"');
    expect(hintOf({ ...pc, file })).toBe(managedBy('asdf'));
  });

  it('a tool asdf installed, also with npm', () => {
    const pc = computer();
    const ni = join(pc.home, '.asdf/installs/ni');
    expect(hintOf({ ...pc, file: write(join(ni, '1.0.0/bin/ni'), '\u0000') })).toBe(managedBy('asdf'));
    expect(hintOf({ ...pc, file: npmPackage(join(ni, '2.0.0')) })).toBe(managedBy('asdf'));
  });

  it('a tool asdf installed in a folder of its own, recognised by the folders beside it', () => {
    const pc = computer();
    for (const folder of ['plugins', 'shims']) mkdirSync(join(pc.work, 'versions', folder), { recursive: true });
    expect(hintOf({ ...pc, file: write(join(pc.work, 'versions/installs/ni/1.0.0/bin/ni'), '\u0000') })).toBe(managedBy('asdf'));
  });

  it('a proto shim and a tool proto installed', () => {
    const pc = computer();
    const shim = write(join(pc.home, '.proto/shims/ni'), '\u0000');
    const tool = write(join(pc.home, '.proto/tools/ni/1.0.0/ni'), '\u0000');
    const command = link(join(pc.home, '.proto/bin/ni'), tool);
    for (const file of [shim, tool, command]) expect(hintOf({ ...pc, file })).toBe(managedBy('proto'));
  });

  it('but yarn keeps its copy when its commands are in the Node of mise', () => {
    const pc = computer();
    const packages = join(pc.home, '.config/yarn/global');
    const node = join(pc.home, '.local/share/mise/installs/node/24.1.0');
    const file = link(join(node, 'bin/ni'), packagesIn({ folder: packages, lock: 'yarn.lock' }));
    expect(planOf({ ...pc, file })).toEqual(yarnInto(packages, node));
  });
});

onRealDisk('a start script that runs the program through a version manager is left to that manager', () => {
  const planOfScript = (...lines: ReadonlyArray<string>): AgentCliUpdatePlan => {
    const pc = computer();
    return planOf({ ...pc, file: write(join(pc.home, '.local/bin/ni'), ['#!/bin/sh', ...lines, ''].join('\n')) });
  };
  const planOfCmd = (line: string): AgentCliUpdatePlan => {
    const file = `${KIM}\\.local\\bin\\ni.cmd`;
    return planOnWindows(file, { [file]: `@echo off\r\n${line}\r\n` });
  };

  it.each([
    ['asdf', 'exec asdf exec "ni" "$@"'],
    ['asdf', '"/opt/my tools/asdf" exec ni "$@"'],
    ['mise', 'exec mise exec -- ni "$@"'],
    ['mise', 'mise x -- ni "$@"'],
    ['mise', 'exec mise run ni "$@"'],
    ['mise', 'exec mise  x  node@24 -- ni "$@"'],
    ['mise', 'exec mise --quiet x -- ni "$@"'],
    ['mise', 'exec "$HOME/.local/bin/mise" x -- ni "$@"'],
    ['mise', "exec '/opt/my tools/mise' x -- ni \"$@\""],
    ['mise', 'command mise x -- ni "$@"'],
    ['mise', 'MISE_ENV="at work" exec mise x -- ni "$@"'],
    ['mise', 'if command -v mise >/dev/null; then exec mise x -- ni "$@"; fi'],
    ['mise', 'if [ -n "$CI" ]; then exit 1; else exec mise x -- ni "$@"; fi'],
    ['mise', 'while true; do mise x -- ni "$@"; done'],
    ['mise', '[ -n "$CI" ] || { mise x -- ni "$@"; }'],
    ['mise', '(mise x -- ni "$@")'],
    ['mise', 'exec "$HOME/.local/share/mise/installs/ni/1/ni" "$@"'],
  ])('%s: %s', (manager, line) => {
    expect(planOfScript(line)).toEqual({ kind: 'manual', hint: managedBy(manager) });
  });

  it.each(['volta run ni "$@"', 'exec volta run --node 22 ni "$@"', 'exec "/opt/my tools/volta" --quiet run ni "$@"'])('Volta: %s', (line) => {
    expect(planOfScript(line)).toEqual({ kind: 'manual', hint: cannotReach('Volta') });
  });

  it.each([
    ['mise', '@mise x -- ni %*'],
    ['mise', 'mise.exe exec -- ni %*'],
    ['mise', '@"C:\\Program Files\\mise\\bin\\MISE.EXE" x -- ni %*'],
    ['mise', '@call mise.cmd x -- ni %*'],
    ['mise', '@"%LOCALAPPDATA%\\mise\\installs\\ni\\1\\ni.exe" %*'],
    ['mise', '@"%LOCALAPPDATA%\\mise\\i\\ni-hlencrst\\ni.exe" %*'],
  ])('on Windows, %s: %s', (manager, line) => {
    expect(planOfCmd(line)).toEqual({ kind: 'manual', hint: managedBy(manager) });
  });

  it.each(['volta run %~n0 %*', '@volta.cmd run %~n0 %*', '"C:\\Program Files\\Volta\\Volta.exe" run %~n0 %*'])('on Windows, Volta: %s', (line) => {
    expect(planOfCmd(line)).toEqual({ kind: 'manual', hint: cannotReach('Volta') });
  });

  it('on Windows, mise: a command it wraps, which is a program in a folder of its own', () => {
    const file = `${LOCAL}\\mise\\command-wrappers\\bin\\ni.exe`;
    expect(planOnWindows(file, { [file]: '\u0000' })).toEqual({ kind: 'manual', hint: managedBy('mise') });
  });

  it.each([
    '# exec asdf exec "ni" "$@"',
    '# mise x -- ni "$@"',
    '# volta run ni',
    '# was: ~/.local/share/mise/installs/ni/1/ni',
    'echo "mise x -- ni"',
    'echo "try this; mise x -- ni"',
    'echo asdf exec ni',
    'run="mise x -- ni"',
    'export RUN="asdf exec ni"',
    'tool="$HOME/.local/share/mise/installs/ni/1/ni"',
    '[ -x "$HOME/.local/share/mise/installs/ni/1/ni" ]',
    'mise which ni',
    'mise activate exec',
    'mise en',
    'exec another-mise x -- ni "$@"',
    'exec mise.old x -- ni "$@"',
    'exec node mise x -- ni "$@"',
    'exec -a ni',
    'exec',
  ])('but a line that does not do so says nothing: %s', (line) => {
    expect(planOfScript(line, 'exec "$HOME/.ni/current/ni" "$@"')).toEqual({ kind: 'own' });
  });

  it('nor does a file that is not a start script', () => {
    const pc = computer();
    expect(planOf({ ...pc, file: write(join(pc.home, '.local/bin/ni'), 'mise x -- ni\n') })).toEqual({ kind: 'own' });
  });

  it('and pnpm keeps its copy when the script only takes its Node from mise', () => {
    const pc = computer();
    const home = join(pc.home, 'Library/pnpm');
    const file = write(join(home, 'ni'), `#!/bin/sh\nexec "$HOME/.local/share/mise/installs/node/24/bin/node" "$basedir/${PNPM_TARGET}" "$@"\n`);
    expect(planOf({ ...pc, file })).toEqual(pnpmInto(home));
  });

  it.each(['@rem mise x -- ni %*', ':: volta run ni', '@echo mise x -- ni %*', '@set RUN=mise x -- ni %*', '@set "RUN=volta run ni" & echo %*'])('nor does it on Windows: %s', (line) => {
    expect(planOfCmd(line)).toEqual({ kind: 'own' });
  });
});

/** A Homebrew under the base folder of this computer. */
function homebrewOn(pc: { readonly base: string }): string {
  const prefix = join(pc.base, 'homebrew');
  write(join(prefix, 'bin/brew'), '#!/bin/bash\n');
  return prefix;
}

onRealDisk('a copy from Homebrew is updated by Homebrew', () => {
  it.each([
    ['a formula', 'Cellar/ni-cli/1.2.0/bin/ni', false],
    ['a cask', 'Caskroom/ni-cli/1.2.0/ni-darwin-arm64', true],
  ])('%s', (_, path, cask) => {
    const pc = computer();
    const prefix = homebrewOn(pc);
    write(join(prefix, path), '\u0000');
    const file = link(join(prefix, 'bin/ni'), `../${path}`);
    expect(originOf({ ...pc, file })).toEqual({ origin: 'homebrew', homebrew: { prefix, name: 'ni-cli', cask } });
    expect(planOf({ ...pc, file })).toEqual({ kind: 'own' });
  });

  it('a version manager itself, which is not kept by itself', () => {
    const pc = computer();
    const prefix = homebrewOn(pc);
    write(join(prefix, 'Cellar/mise/2026.12.1/bin/mise'), '\u0000');
    const file = link(join(prefix, 'bin/mise'), '../Cellar/mise/2026.12.1/bin/mise');
    expect(originOf({ ...pc, file }, { name: 'mise', command: 'mise', installDirs: [] }).origin).toBe('homebrew');
  });

  it('a formula that was built with npm, although it looks like an npm folder', () => {
    const pc = computer();
    const prefix = homebrewOn(pc);
    npmPackage(join(prefix, 'Cellar/ni-cli/1.2.0/libexec'));
    link(join(prefix, 'Cellar/ni-cli/1.2.0/bin/ni'), '../libexec/bin/ni');
    const file = link(join(prefix, 'bin/ni'), '../Cellar/ni-cli/1.2.0/bin/ni');
    expect(originOf({ ...pc, file })).toMatchObject({ origin: 'homebrew', homebrew: { prefix, name: 'ni-cli', cask: false } });
  });

  it('also when its brew is a link, as on a Mac with Intel', () => {
    const pc = computer();
    const prefix = join(pc.base, 'homebrew');
    write(join(prefix, 'Homebrew/bin/brew'), '#!/bin/bash\n');
    link(join(prefix, 'bin/brew'), '../Homebrew/bin/brew');
    write(join(prefix, 'Cellar/ni-cli/1.2.0/bin/ni'), '\u0000');
    const file = link(join(prefix, 'bin/ni'), '../Cellar/ni-cli/1.2.0/bin/ni');
    expect(originOf({ ...pc, file })).toMatchObject({ homebrew: { prefix, name: 'ni-cli' } });
  });

  it('but not when that Homebrew is gone: its files alone cannot update it', () => {
    const pc = computer();
    const prefix = join(pc.base, 'homebrew');
    write(join(prefix, 'Cellar/ni-cli/1.2.0/bin/ni'), '\u0000');
    const file = link(join(prefix, 'bin/ni'), '../Cellar/ni-cli/1.2.0/bin/ni');
    link(join(prefix, 'bin/brew'), '../nowhere');
    expect(originOf({ ...pc, file })).toEqual({ origin: 'homebrew' });
    expect(hintOf({ ...pc, file })).toBe(cannotReach('Homebrew'));
  });
});

const INSTALLER_APP: CliProgram = {
  ...NI,
  installerApp: { folder: '.local/share/ni/versions', app: 'Ni.app', program: 'Contents/MacOS/ni', bundleId: 'com.example.ni' },
};

function app(folder: string, bundleId: string, program = 'Contents/MacOS/ni'): string {
  write(join(folder, 'Contents/Info.plist'), `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>CFBundleIdentifier</key><string>${bundleId}</string></dict></plist>`);
  return write(join(folder, program), '\u0000');
}

onRealDisk('a copy inside a macOS app is updated by that app', () => {
  const byApp = (name: string): string => `it is part of the app ${name}, which updates it; update that app to get a newer one`;

  it.each(['Ni Desktop.app/Contents/Resources/ni', 'Ni Desktop.app/Contents/Helpers/Inner.app/Contents/MacOS/ni'])('%s', (path) => {
    const pc = computer();
    const file = write(join(pc.base, 'Applications', path), '\u0000');
    const linked = link(join(pc.home, '.local/bin/ni'), file);
    for (const found of [file, linked]) {
      expect(originOf({ ...pc, file: found })).toMatchObject({ origin: 'app', app: 'Ni Desktop' });
      expect(hintOf({ ...pc, file: found })).toBe(byApp('Ni Desktop'));
    }
  });

  it('also when Homebrew brought the app, or the program has no npm package', () => {
    const pc = computer();
    const file = link(join(pc.base, 'homebrew/bin/ni'), app(join(pc.base, 'homebrew/Caskroom/ni/1/Ni.app'), 'com.example.ni'));
    expect(originOf({ ...pc, file }).origin).toBe('app');
    expect(hintOf({ ...pc, file }, { name: 'Ni', command: 'ni', installDirs: [] })).toBe(byApp('Ni'));
  });

  it.runIf(process.platform === 'darwin')('unless it is the app the vendor installs for the command itself', () => {
    const pc = computer();
    const file = link(join(pc.home, '.local/bin/ni'), app(join(pc.home, '.local/share/ni/versions/2.0/Ni.app'), 'com.example.ni'));
    expect(originOf({ ...pc, file }, INSTALLER_APP).origin).toBe('installer');
    expect(planOf({ ...pc, file }, INSTALLER_APP)).toEqual({ kind: 'own' });
  });

  it.each([
    ['another maker', '.local/share/ni/versions/2.0/Ni.app', 'com.example.other', 'Contents/MacOS/ni'],
    ['another folder', 'Applications/Ni.app', 'com.example.ni', 'Contents/MacOS/ni'],
    ['another app', '.local/share/ni/versions/2.0/Nice.app', 'com.example.ni', 'Contents/MacOS/ni'],
    ['another program of the app', '.local/share/ni/versions/2.0/Ni.app', 'com.example.ni', 'Contents/MacOS/helper'],
  ])('and an app that only resembles it stays an app: %s', (_, folder, bundleId, program) => {
    const pc = computer();
    const file = link(join(pc.home, '.local/bin/ni'), app(join(pc.home, folder), bundleId, program));
    expect(originOf({ ...pc, file }, INSTALLER_APP).origin).toBe('app');
  });

  it('and an app whose maker cannot be read stays an app', () => {
    const pc = computer();
    const folder = join(pc.home, '.local/share/ni/versions/2.0/Ni.app');
    const file = app(folder, 'com.example.ni');
    unlinkSync(join(folder, 'Contents/Info.plist'));
    expect(originOf({ ...pc, file }, INSTALLER_APP).origin).toBe('app');
  });

  it.runIf(process.platform === 'darwin').each([
    ['is no property list', (plist: string) => write(plist, 'no property list')],
    ['names no maker', (plist: string) => write(plist, '<plist version="1.0"><dict/></plist>')],
  ])('and an app whose description %s stays an app', (_, describeApp) => {
    const pc = computer();
    const folder = join(pc.home, '.local/share/ni/versions/2.0/Ni.app');
    const file = app(folder, 'com.example.ni');
    unlinkSync(join(folder, 'Contents/Info.plist'));
    describeApp(join(folder, 'Contents/Info.plist'));
    expect(originOf({ ...pc, file }, INSTALLER_APP).origin).toBe('app');
  });
});

onRealDisk('a copy from the vendor\'s installer is updated by its own command', () => {
  it('as a file, as a link to a version, and behind a link elsewhere', () => {
    const pc = computer();
    const plain = write(join(pc.home, '.ni/bin/ni'), '\u0000');
    const linked = link(join(pc.home, '.local/bin/ni'), write(join(pc.home, '.local/share/ni/versions/2.0.0'), '\u0000'));
    const elsewhere = link(join(pc.work, 'commands/ni'), linked);
    for (const file of [plain, linked, elsewhere]) {
      expect(originOf({ ...pc, file })).toEqual({ origin: 'installer' });
      expect(planOf({ ...pc, file })).toEqual({ kind: 'own' });
      expect(planOf({ ...pc, file }, { name: 'Ni', command: 'ni', installDirs: NI.installDirs })).toEqual({ kind: 'own' });
    }
  });

  it('also when the home folder is itself a link', () => {
    const pc = computer();
    const file = write(join(pc.home, '.ni/bin/ni'), '\u0000');
    const linkedHome = link(join(pc.base, 'home link'), pc.home);
    expect(originOf({ ...pc, home: linkedHome, file }).origin).toBe('installer');
    expect(originOf({ ...pc, file: join(linkedHome, '.ni/bin/ni') }).origin).toBe('installer');
  });

  it('but not when another command in that folder is meant', () => {
    const pc = computer();
    const file = link(join(pc.work, 'commands/ni'), write(join(pc.home, '.local/bin/something-else'), '\u0000'));
    expect(originOf({ ...pc, file }).origin).toBe('unknown');
  });
});

onRealDisk('the same command, whatever its file is called', () => {
  const DOTTED: CliProgram = { name: 'Tool', command: 'tool.v2', installDirs: ['.local/bin'] };
  const vendorFile = (name: string): string => `${KIM}\\.local\\bin\\${name}`;

  it.each(['ni.exe', 'ni.cmd', 'ni.bat', 'ni.ps1', 'ni.com', 'ni.js', 'ni.vbs', 'NI.EXE', 'Ni.Com', 'ni'])('on Windows the vendor\'s command is found as %s', (name) => {
    expect(planOnWindows(vendorFile(name), { [vendorFile(name)]: '\u0000' })).toEqual({ kind: 'own' });
  });

  it.each(['tool.v2', 'tool.v2.exe', 'TOOL.V2.COM'])('on Windows a command with a dot in its name is found as %s', (name) => {
    expect(planOnWindows(vendorFile(name), { [vendorFile(name)]: '\u0000' }, DOTTED)).toEqual({ kind: 'own' });
  });

  it.each(['ni.old.exe', 'nice.exe'])('on Windows %s is another command', (name) => {
    expect(sourceOnWindows(vendorFile(name), { [vendorFile(name)]: '\u0000' }).origin).toBe('unknown');
  });

  it.each(UNIX)('on %s a dot is part of the name', (platform) => {
    const pc = computer(platform);
    const at = (name: string): Asked => ({ ...pc, file: write(join(pc.home, '.local/bin', name), '\u0000') });
    expect(planOf(at('tool.v2'), DOTTED)).toEqual({ kind: 'own' });
    expect(originOf(at('tool'), DOTTED).origin).toBe('unknown');
    expect(originOf(at('ni.exe')).origin).toBe('unknown');
  });

  it.each(['mise.exe', 'mise.v2', 'volta-shim.exe'])('on macOS and Linux a link to %s does not lead to the launcher of that tool', (name) => {
    const pc = computer('linux');
    const file = link(join(pc.work, 'commands/ni'), write(join(pc.work, 'tools', name), '\u0000'));
    expect(hintOf({ ...pc, file })).toBe(BY_HAND);
  });
});

onRealDisk('an older package of the same program', () => {
  it('is moved by the program itself when npm installed it', () => {
    const pc = computer();
    const file = npmPackage(join(pc.home, '.npm-global'), 'ni-classic');
    expect(originOf({ ...pc, file })).toMatchObject({ origin: 'npm', package: 'ni-classic' });
    expect(planOf({ ...pc, file })).toEqual({ kind: 'own' });
  });

  it('is replaced by the new package with the same tool, in the same folders', () => {
    const pc = computer();
    const pnpmHome = join(pc.home, 'Library/pnpm');
    const pnpmFile = write(join(pnpmHome, 'ni'), startScript('global/5/.pnpm/ni-classic@1.0.0/node_modules/ni-classic/bin/ni.mjs'));
    expect(planOf({ ...pc, file: pnpmFile })).toEqual(pnpmInto(pnpmHome));

    const yarnFolder = join(pc.home, '.config/yarn/global');
    const yarnFile = link(join(pc.home, '.yarn/bin/ni'), packagesIn({ folder: yarnFolder, lock: 'yarn.lock', name: 'ni-classic' }));
    expect(planOf({ ...pc, file: yarnFile })).toEqual(yarnInto(yarnFolder, join(pc.home, '.yarn')));

    const bunFolder = join(pc.home, '.bun/install/global');
    packagesIn({ folder: bunFolder, lock: 'bun.lock', name: 'ni-classic' });
    const bunFile = link(join(pc.home, '.bun/bin/ni'), '../install/global/node_modules/ni-classic/bin/ni.mjs');
    expect(planOf({ ...pc, file: bunFile })).toEqual(bunInto(bunFolder, join(pc.home, '.bun/bin')));

    const voltaFile = volta(join(pc.home, '.volta'));
    renameSync(join(pc.home, '.volta/tools/image/packages/@antfu/ni'), join(pc.home, '.volta/tools/image/packages/ni-classic'));
    expect(planOf({ ...pc, file: voltaFile })).toEqual(voltaInto(join(pc.home, '.volta')));

    const vitePlusFile = vitePlus(join(pc.home, '.vite-plus'));
    renameSync(join(pc.home, '.vite-plus/packages/@antfu/ni'), join(pc.home, '.vite-plus/packages/ni-classic'));
    expect(planOf({ ...pc, file: vitePlusFile })).toEqual(VITE_PLUS);
  });
});

onRealDisk('a command that came with another package is not replaced by ours', () => {
  it('npm: the hint has the command that updates it', () => {
    const pc = computer();
    const prefix = join(pc.home, '.npm-global');
    const file = npmPackage(prefix, 'another-ni');
    expect(hintOf({ ...pc, file })).toBe(`it comes from the npm package another-ni, not from @antfu/ni; update it with: npm install another-ni@latest --global --prefix '${prefix}'`);
  });

  it('pnpm: the hint names the tool', () => {
    const pc = computer();
    const file = write(join(pc.home, 'Library/pnpm/ni'), startScript('global/5/.pnpm/another-ni@1.0.0/node_modules/another-ni/ni.mjs'));
    expect(hintOf({ ...pc, file })).toBe('it comes from the npm package another-ni, not from @antfu/ni; update another-ni with pnpm');
  });
});

const SHELLS = ['/bin/sh', '/bin/bash', '/bin/zsh', '/bin/dash'].filter((shell) => existsSync(shell));
const FISH = ['/usr/bin/fish', '/usr/local/bin/fish', '/opt/homebrew/bin/fish'].filter((shell) => existsSync(shell));

const STRANGE = ["it's", "''", 'a"b', '$HOME', '`id`', '$(id)', 'two  words', 'a(b)[c]{d,e}', 'a\\b', "a\\'b", 'a\\\\', '~', '*?', 'a;b&c|d', '<a>', '#1', 'wow!!', '%PATH%', 'żółw'];

onRealDisk('a folder in a command to type arrives as that very folder', () => {
  const commandIn = (hint: string): string => hint.slice(hint.indexOf(': ') + 2);

  /** What the tool is given when the person pastes the command into a shell. */
  function given(shell: string, command: string): ReadonlyArray<string> {
    const tools = ['npm', 'yarn'].map((tool) => `${tool}() { printf '%s\\0' "$@"; }`);
    return execFileSync(shell, ['-c', [...tools, command].join('\n')], { encoding: 'utf8' }).split('\0').slice(0, -1);
  }

  function typedFor(npmPrefix: string): string {
    const plan = agentCliUpdatePlan(NI, `${npmPrefix}/ni`, { origin: 'npm', package: 'another-ni', npmPrefix });
    return plan.kind === 'manual' ? commandIn(plan.hint) : '';
  }

  it.each(STRANGE)('in the shells of macOS and Linux: %s', (name) => {
    const pc = computer();
    const prefix = join(pc.work, name);
    const packages = join(pc.home, name, '.config/yarn/global');
    const npmCommand = commandIn(hintOf({ ...pc, file: npmPackage(prefix, 'another-ni') }));
    const yarnCommand = commandIn(hintOf({ ...pc, file: packagesIn({ folder: packages, lock: 'yarn.lock' }) }));
    for (const shell of SHELLS) {
      expect(given(shell, npmCommand)).toEqual(['install', 'another-ni@latest', '--global', '--prefix', prefix]);
      expect(given(shell, yarnCommand)).toEqual(['global', 'add', '@antfu/ni@latest', '--global-folder', packages]);
      expect(given(shell, typedFor(`/${name}`)).at(-1)).toBe(`/${name}`);
    }
  });

  it('in fish, where a backslash between quotes can stand for something else', () => {
    expect(typedFor("/it's a\\\\b")).toBe(String.raw`npm install another-ni@latest --global --prefix '/it'\''s a'\\''\\'b'`);
  });

  it.each([
    ['C:\\Users\\Kim\\npm', '"C:\\Users\\Kim\\npm"'],
    ['C:/node22', '"C:/node22"'],
    ['\\\\server\\share\\npm', '"\\\\server\\share\\npm"'],
    ["C:\\Kim O'Brien (x86) [1]", '"C:\\Kim O\'Brien (x86) [1]"'],
    ['C:\\100% & more', '"C:\\100% & more"'],
    ['C:\\$Kim', "'C:\\$Kim'"],
    ['C:\\`Kim', "'C:\\`Kim'"],
    ["C:\\Kim's $HOME", "'C:\\Kim''s $HOME'"],
    ['C:/Kim’s $HOME', "'C:/Kim’’s $HOME'"],
    ['//server/Kim\'s $HOME', "'//server/Kim''s $HOME'"],
    ['C:\\„Kim”', "'C:\\„Kim”'"],
    ['C:\\“Kim', "'C:\\“Kim'"],
    ['C:\\”Kim', "'C:\\”Kim'"],
    ['C:\\„Kim', "'C:\\„Kim'"],
    ['C:\\a"b', "'C:\\a\"b'"],
  ])('in PowerShell: %s', (prefix, typed) => {
    expect(typedFor(prefix)).toBe(`npm install another-ni@latest --global --prefix ${typed}`);
  });

  it('without quotes only when no shell has a meaning for any character of it', () => {
    expect(typedFor('/opt/Node-22.1_x64')).toBe('npm install another-ni@latest --global --prefix /opt/Node-22.1_x64');
    for (const character of '@%+=:,~^!#*?[]{}()<>|&;" $`\\ł') {
      expect(typedFor(`/opt/a${character}b`)).toMatch(/ '\/opt\/a.+b'$/);
    }
  });
});

onRealDisk('a whole command to type does what the plan says', () => {
  type RunPlan = Extract<AgentCliUpdatePlan, { readonly kind: 'run' }>;
  const run = (args: ReadonlyArray<string>, env?: RunPlan['env'], command = 'pnpm'): RunPlan => ({ kind: 'run', command, args, env });

  function typedFor(platform: NodeJS.Platform, npmPackage: string, source: AgentCliSource): string {
    const plan = agentCliUpdatePlan({ ...NI, npmPackage }, '/anywhere/ni', source);
    return plan.kind === 'run' ? commandToType(plan, platform) : '';
  }

  interface Call { readonly args: ReadonlyArray<string>; readonly first: string; readonly second: string }

  /** One folder for all: macOS takes its time over the first start of every new program. */
  const tools = join(computer().base, 'tools');

  /** What the program receives when the person pastes the line, and what the next program in that shell receives. */
  function callsAfter(shell: string, line: string, command = 'pnpm'): ReadonlyArray<Call> {
    for (const name of [command, 'again']) {
      if (!existsSync(join(tools, name))) write(join(tools, name), '#!/bin/sh\nprintf \'%s\\0\' "$#" "${FIRST-not set}" "${SECOND-not set}" "$@"\n');
    }
    const output = execFileSync(shell, ['-c', `${line}\nagain`], { encoding: 'utf8', env: { PATH: `${tools}:/usr/bin:/bin`, HOME: tools } });
    const calls: Call[] = [];
    for (let rest = output.split('\0'); rest.length > 1; ) {
      const [count = '', first = '', second = '', ...more] = rest;
      calls.push({ args: more.slice(0, Number(count)), first, second });
      rest = more.slice(Number(count));
    }
    return calls;
  }

  const TEXTS = [...STRANGE, '', '‘a’ ‚b‛ “c” „d”', '=ls', 'a=b', '@a', '-n', '--', '5', '\\', "'", "\\'\\", '^a~b', ' a ', '\ta'];

  describe.each([...SHELLS, ...FISH])('in %s', (shell) => {
    it.each(TEXTS)('arguments and variables arrive as they are, and only for this command: %j', (text) => {
      const line = commandToType(run(['add', text, `--name=${text}`, 'last'], { FIRST: text, SECOND: `/a/${text}` }), 'linux');
      expect(callsAfter(shell, line)).toEqual([
        { args: ['add', text, `--name=${text}`, 'last'], first: text, second: `/a/${text}` },
        { args: [], first: 'not set', second: 'not set' },
      ]);
    });

    it.each(['my tool', "it's", 'a=b', '$tool'])('a program with a name of any kind is started: %s', (command) => {
      expect(callsAfter(shell, commandToType(run(['add'], undefined, command), 'darwin'), command)[0]?.args).toEqual(['add']);
    });
  });

  it.each([
    ['npm', '@openai/codex', { origin: 'npm', npmPrefix: '/home/kim/.npm-global' }, 'npm install @openai/codex@latest --global --prefix /home/kim/.npm-global --allow-scripts=@openai/codex'],
    ['pnpm', 'opencode-ai', { origin: 'pnpm', toolFolders: { env: { PNPM_HOME: '/home/kim/pnpm' }, args: ['--config.global-bin-dir=/home/kim/pnpm/bin'] } }, 'PNPM_HOME=/home/kim/pnpm pnpm add --global --config.global-bin-dir=/home/kim/pnpm/bin --allow-build=opencode-ai opencode-ai@latest'],
    ['yarn', '@antfu/ni', { origin: 'yarn', toolFolders: { args: ['--global-folder', '/w/yg', '--prefix', '/w/my yp'] } }, "yarn global add @antfu/ni@latest --global-folder /w/yg --prefix '/w/my yp'"],
    ['bun', '@antfu/ni', { origin: 'bun', toolFolders: { env: { BUN_INSTALL_GLOBAL_DIR: '/w/b/install/global', BUN_INSTALL_BIN: '/w/b/bin' } } }, 'BUN_INSTALL_GLOBAL_DIR=/w/b/install/global BUN_INSTALL_BIN=/w/b/bin bun add --global @antfu/ni@latest'],
    ['Volta', '@antfu/ni', { origin: 'volta', toolFolders: { env: { VOLTA_HOME: '/home/kim/.volta' } } }, 'VOLTA_HOME=/home/kim/.volta volta install @antfu/ni@latest'],
    ['Vite+', '@antfu/ni', { origin: 'vite-plus', toolFolders: {} }, 'vp install -g @antfu/ni@latest'],
  ] satisfies ReadonlyArray<readonly [string, string, AgentCliSource, string]>)('on macOS and Linux the plan for %s is easy to read', (_, name, source, typed) => {
    for (const platform of UNIX) expect(typedFor(platform, name, source)).toBe(typed);
  });

  it.each([
    ['npm', '@openai/codex', { origin: 'npm', npmPrefix: 'C:\\node22' }, "npm install '@openai/codex@latest' --global --prefix 'C:\\node22' --allow-scripts=@openai/codex"],
    ['pnpm', 'opencode-ai', { origin: 'pnpm', toolFolders: { env: { PNPM_HOME: 'C:\\my pn' }, args: ['--config.global-bin-dir=C:\\my pn'] } }, "$env:PNPM_HOME='C:\\my pn'; pnpm add --global '--config.global-bin-dir=C:\\my pn' --allow-build=opencode-ai opencode-ai@latest"],
    ['yarn', 'ni', { origin: 'yarn', toolFolders: { args: ['--global-folder', 'C:\\yg', '--prefix', "C:\\Kim's"] } }, "yarn global add ni@latest --global-folder 'C:\\yg' --prefix 'C:\\Kim''s'"],
    ['bun', 'ni', { origin: 'bun', toolFolders: { env: { BUN_INSTALL_GLOBAL_DIR: 'C:\\b\\global', BUN_INSTALL_BIN: 'C:\\b\\bin' } } }, "$env:BUN_INSTALL_GLOBAL_DIR='C:\\b\\global'; $env:BUN_INSTALL_BIN='C:\\b\\bin'; bun add --global ni@latest"],
    ['Volta', 'ni', { origin: 'volta', toolFolders: { env: { VOLTA_HOME: 'C:\\volta' } } }, "$env:VOLTA_HOME='C:\\volta'; volta install ni@latest"],
    ['Vite+', 'ni', { origin: 'vite-plus', toolFolders: {} }, 'vp install -g ni@latest'],
  ] satisfies ReadonlyArray<readonly [string, string, AgentCliSource, string]>)('in PowerShell the plan for %s is easy to read', (_, name, source, typed) => {
    expect(typedFor('win32', name, source)).toBe(typed);
  });

  it.each([
    ['two words', "'two words'"],
    ["it's", "'it''s'"],
    ['a"b', "'a\"b'"],
    ['$HOME', "'$HOME'"],
    ['a`b', "'a`b'"],
    ['a\\b', "'a\\b'"],
    ['a;b', "'a;b'"],
    ['a&b', "'a&b'"],
    ['a(b', "'a(b'"],
    ['a,b', "'a,b'"],
    ['‘a’ ‚b‛ “c” „d”', "'‘‘a’’ ‚‚b‛‛ “c” „d”'"],
    ["'’", "'''’’'"],
    ['', "''"],
    ['@name', "'@name'"],
    ['-a.b', "'-a.b'"],
    ['-a:b', "'-a:b'"],
    ['--', "'--'"],
    ['--%', "'--%'"],
    ['1.0', "'1.0'"],
    ['.5', "'.5'"],
  ])('in PowerShell an argument and a variable arrive as they are: %j', (text, typed) => {
    expect(commandToType(run(['add', text], { FIRST: text }), 'win32')).toBe(`$env:FIRST=${typed}; pnpm add ${typed}`);
  });

  it('in PowerShell even a plain variable is in quotes, because without them it would be a command', () => {
    expect(commandToType(run([], { FIRST: 'yes' }), 'win32')).toBe("$env:FIRST='yes'; pnpm");
  });

  it('in PowerShell a program in a folder with a space is started and not only shown', () => {
    expect(commandToType(run(['add'], {}, 'C:\\Program Files\\pnpm.exe'), 'win32')).toBe("& 'C:\\Program Files\\pnpm.exe' add");
  });

  it('begins with the program when no variables are set', () => {
    for (const platform of ['darwin', 'linux', 'win32'] as const) {
      expect(commandToType(run(['add'], {}), platform)).toBe('pnpm add');
      expect(commandToType(run(['add']), platform)).toBe('pnpm add');
    }
  });

  it('has an argument in quotes when zsh can be set up to look for a program behind its "="', () => {
    expect(commandToType(run(['--name==ls', '--name=ls']), 'linux')).toBe("pnpm '--name==ls' --name=ls");
  });

  it('has a folder in quotes under the same rule as a hint', () => {
    for (const character of '@%+=:,~^!#*?[]{}()<>|&;" $`\\ł') {
      const folder = `/opt/a${character}b`;
      expect(commandToType(run(['--prefix', folder], { FIRST: folder }), 'linux')).toMatch(/^FIRST='\/opt\/a.+b' pnpm --prefix '\/opt\/a.+b'$/);
    }
    expect(commandToType(run([], { FIRST: 'pnpm@10' }), 'linux')).toBe("FIRST='pnpm@10' pnpm");
  });
});

onRealDisk('a package linked from a working folder (npm link)', () => {
  it('is left alone, because an update would cut it off from that folder', () => {
    const pc = computer();
    const source = join(pc.work, 'ni source');
    write(join(source, 'bin/ni.mjs'), '#!/usr/bin/env node\n');
    const prefix = join(pc.home, '.npm-global');
    link(join(prefix, 'lib/node_modules/@antfu/ni'), source);
    const file = link(join(prefix, 'bin/ni'), '../lib/node_modules/@antfu/ni/bin/ni.mjs');
    expect(hintOf({ ...pc, file })).toBe(`it runs from the working folder ${source}; update it there`);
  });
});

onRealDisk('a program without an npm package', () => {
  const WITHOUT: CliProgram = { name: 'Ni', command: 'ni', installDirs: ['.local/bin'] };

  it.each(['Cellar/ni-cli/1.2.0/bin/ni', 'Caskroom/ni-cli/1.2.0/ni-darwin-arm64'])('is updated by Homebrew when it came from there: %s', (path) => {
    const pc = computer();
    const prefix = homebrewOn(pc);
    write(join(prefix, path), '\u0000');
    expect(planOf({ ...pc, file: link(join(prefix, 'bin/ni'), `../${path}`) }, WITHOUT)).toEqual({ kind: 'own' });
  });

  it('is updated by winget when it came from there', () => {
    const file = `${LOCAL}\\Microsoft\\WinGet\\Packages\\Vendor.Ni_Microsoft.Winget.Source_8wekyb3d8bbwe\\ni.exe`;
    expect(planOnWindows(file, { [file]: '\u0000' }, WITHOUT)).toEqual({ kind: 'own' });
  });

  it.each([
    ['mise', managedBy('mise')],
    ['asdf, shim on PATH', managedBy('asdf')],
    ['copy of a project', inProject('<WORK>/projekt')],
    ['npm, own prefix', "it was installed with npm; update it with: npm install @antfu/ni@latest --global --prefix '<HOME>/.npm-global'"],
    ['yarn, usual folder', "it was installed with yarn; update it with: yarn global add @antfu/ni@latest --global-folder '<HOME>/.config/yarn/global' --prefix '<HOME>/.yarn'"],
    ['pnpm, usual folder', 'it was installed with pnpm; update the package @antfu/ni with pnpm'],
    ['bun, usual folder', 'it was installed with bun; update the package @antfu/ni with bun'],
    ['Volta', 'it was installed with Volta; update it with Volta'],
    ['Vite+', 'it was installed with Vite+; update it with Vite+'],
  ])('is updated by the person where it came from: %s', (label, hint) => {
    const copy = install(label);
    expect(hintOf(copy, WITHOUT)).toBe(copy.at(hint));
  });

  it('is updated by the person with proto', () => {
    const pc = computer();
    expect(hintOf({ ...pc, file: write(join(pc.home, '.proto/tools/ni/1.0.0/ni'), '\u0000') }, WITHOUT)).toBe(managedBy('proto'));
  });

  it('is updated by the person in the project also when nothing names its package', () => {
    const pc = computer();
    const file = write(join(pc.work, 'site/node_modules/.bin/ni'), '\u0000');
    expect(hintOf({ ...pc, file }, WITHOUT)).toBe(`it belongs to the project in ${join(pc.work, 'site')}; update it in that project`);
  });

  it('is updated by the person in the working folder it runs from', () => {
    const pc = computer();
    const source = join(pc.work, 'ni source');
    write(join(source, 'bin/ni.mjs'), '#!/usr/bin/env node\n');
    const prefix = join(pc.home, '.npm-global');
    link(join(prefix, 'lib/node_modules/@antfu/ni'), source);
    const file = link(join(prefix, 'bin/ni'), '../lib/node_modules/@antfu/ni/bin/ni.mjs');
    expect(hintOf({ ...pc, file }, WITHOUT)).toBe(`it runs from the working folder ${source}; update it there`);
  });

  it('was installed by hand when nothing shows who put it there', () => {
    const pc = computer();
    const files = [write(join(pc.home, 'Downloads/ni'), '\u0000'), write(join(pc.work, 'yarn/bin/ni'), '\u0000')];
    for (const file of files) expect(hintOf({ ...pc, file }, WITHOUT)).toBe(BY_HAND);
  });
});

interface WindowsCopy {
  readonly label: string;
  readonly found: string;
  readonly content: string;
  readonly theFileItRuns?: string;
  readonly linksTo?: string;
  readonly alsoInTheFolder?: ReadonlyArray<string>;
  readonly alsoOnDisk?: ReadonlyArray<string>;
  readonly packageFolder?: string;
}

function recordedOnWindows(): ReadonlyArray<WindowsCopy> {
  const file = fileURLToPath(new URL('./fixtures/cli-layouts/win32.json', import.meta.url));
  const data: { readonly rows: ReadonlyArray<WindowsCopy> } = JSON.parse(readFileSync(file, 'utf8'));
  return data.rows;
}

const KIM = 'C:\\Users\\Kim';
const LOCAL = `${KIM}\\AppData\\Local`;

/** A Windows disk: each path with its text, or with the link target after "->". Upper and lower case are the same. */
function windowsDisk(entries: Readonly<Record<string, string>>): CliFiles {
  const plain = (path: string): string => path.replaceAll('/', '\\').replace(/\\$/, '').toLowerCase();
  const disk = new Map(Object.entries(entries).map(([path, content]) => [plain(path), { path, content }]));
  const at = (path: string): { readonly path: string; readonly content: string } | undefined => disk.get(plain(path));
  const target = (path: string): string | undefined => /^->(.+)$/.exec(at(path)?.content ?? '')?.[1];
  const below = (folder: string): ReadonlyArray<string> =>
    [...disk.values()].filter(({ path }) => plain(path).startsWith(`${plain(folder)}\\`)).map(({ path }) => path.slice(plain(folder).length + 1).split('\\')[0] ?? '');
  const realPath = (path: string): string | undefined => {
    const next = target(path);
    if (next !== undefined) return realPath(next);
    return at(path)?.path ?? (below(path).length > 0 ? path : undefined);
  };
  return {
    look: (path) => {
      const seen = at(path);
      if (seen === undefined) return below(path).length > 0 ? { kind: 'other', size: 0 } : undefined;
      return { kind: target(path) === undefined ? 'file' : 'link', size: seen.content.length };
    },
    linkTarget: target,
    realPath,
    list: (folder) => [...new Set(below(folder))],
    read: (path) => (at(path) === undefined ? undefined : new TextEncoder().encode(at(path)?.content)),
  };
}

function onDisk(row: WindowsCopy): Record<string, string> {
  const folder = row.found.slice(0, row.found.lastIndexOf('\\'));
  const entries: Record<string, string> = { [row.found]: row.content.startsWith('(') ? '\u0000' : row.content };
  for (const name of row.alsoInTheFolder ?? []) entries[`${folder}\\${name}`] = '\u0000';
  for (const path of row.alsoOnDisk ?? []) entries[path] = '';
  if (row.theFileItRuns?.includes('\\') === true) entries[row.theFileItRuns] = '';
  if (row.packageFolder !== undefined) entries[`${row.packageFolder}\\package.json`] = '';
  if (row.linksTo !== undefined) Object.assign(entries, { [row.found]: `->${row.linksTo}`, [row.linksTo]: '\u0000' });
  return entries;
}

function sourceOnWindows(file: string, entries: Readonly<Record<string, string>>, program: CliProgram = NI): AgentCliSource {
  return agentCliOrigin(program, file, { home: KIM, platform: 'win32', files: windowsDisk(entries) });
}

function planOnWindows(file: string, entries: Readonly<Record<string, string>>, program: CliProgram = NI): AgentCliUpdatePlan {
  return agentCliUpdatePlan(program, file, sourceOnWindows(file, entries, program));
}

const YARN_USUAL = `${LOCAL}\\Yarn\\Data\\global`;

const ON_WINDOWS: ReadonlyArray<readonly [string, AgentCliUpdatePlan]> = [
  ['npm, usual folder', npmInto(`${KIM}\\AppData\\Roaming\\npm`)],
  ['npm of a second Node', npmInto('C:\\node22')],
  ['copy of a project', { kind: 'manual', hint: inProject('C:\\projekt') }],
  ['pnpm 10, usual folder', pnpmInto(`${LOCAL}\\pnpm`)],
  ['pnpm 10, own folder', pnpmInto('C:\\inne\\pn')],
  ['pnpm 12, own folder', pnpmInto('C:\\inne\\pn12', 'C:\\inne\\pn12\\bin')],
  ['mise (npm backend)', { kind: 'manual', hint: managedBy('mise') }],
  ['yarn 1, usual folder, the command on PATH', yarnInto(YARN_USUAL, `${KIM}\\AppData\\Roaming\\npm`)],
  ['yarn 1, own folder, the command on PATH', yarnInto('C:\\inne\\yg', 'C:\\inne\\yp')],
  ['Volta, usual folder', voltaInto(`${LOCAL}\\Volta`)],
  ['Volta, own folder', voltaInto('C:\\inne\\volta')],
  ['bun, usual folder', bunInto(`${KIM}\\.bun\\install\\global`, `${KIM}\\.bun\\bin`)],
  ['bun, own folder', bunInto('C:\\inne\\bun\\install\\global', 'C:\\inne\\bun\\bin')],
  ['Vite+, usual folder', VITE_PLUS],
];

describe('on Windows each copy is updated by the tool that installed it, in its own folders', () => {
  const cases = ON_WINDOWS.flatMap(([label, plan]) => recordedOnWindows().filter((row) => row.label === label).map((row) => ({ label, row, plan })));

  it('covers every recorded command that is on PATH', () => {
    expect(cases.length).toBe(23);
  });

  it.each(cases)('$label: $row.found', ({ row, plan }) => {
    expect(planOnWindows(row.found, onDisk(row))).toEqual(plan);
  });

  it.each(cases)('and whatever the case of the letters: $row.found', ({ row, plan }) => {
    const shouted = planOnWindows(row.found.toUpperCase(), onDisk(row));
    expect(JSON.stringify(shouted).toLowerCase()).toBe(JSON.stringify(plan).toLowerCase());
  });

  it('with the text of a command that has no extension', () => {
    const file = `${KIM}\\AppData\\Roaming\\npm\\ni`;
    expect(planOnWindows(file, { [file]: startScript('node_modules/@antfu/ni/bin/ni.mjs') })).toEqual(npmInto(`${KIM}\\AppData\\Roaming\\npm`));
  });

  it('from npm also where a package.json lies in its usual folder, unless that is a project', () => {
    const prefix = `${KIM}\\AppData\\Roaming\\npm`;
    const command = { [`${prefix}\\ni`]: startScript('node_modules/@antfu/ni/bin/ni.mjs') };
    const withManifest = (manifest: object) => planOnWindows(`${prefix}\\ni`, { ...command, [`${prefix}\\package.json`]: JSON.stringify(manifest) });
    expect(withManifest({ dependencies: { 'left-pad': '^1.3.0' } })).toEqual(npmInto(prefix));
    expect(withManifest({ name: 'site', dependencies: {} })).toEqual({ kind: 'manual', hint: inProject(prefix) });
  });

  it('with "/" between the folders', () => {
    const file = 'C:/node22/ni.cmd';
    const row = recordedOnWindows().find(({ found }) => found === 'C:\\node22\\ni.cmd');
    expect(planOnWindows(file, row === undefined ? {} : onDisk(row))).toEqual(npmInto('C:/node22'));
  });
});

describe('a yarn command found among its packages on Windows', () => {
  const row = (label: string, extension: string): WindowsCopy => {
    const found = recordedOnWindows().find((one) => one.label === label && one.found.endsWith(extension));
    if (found === undefined) throw new Error(`no recorded copy: ${label}`);
    return found;
  };

  it.each(['.cmd', '.ps1'])('is updated when the command on PATH leads to it (%s)', (extension) => {
    const inside = row('yarn 1, usual folder, the shim inside its global folder', extension);
    const entries = { ...onDisk(inside), ...onDisk(row('yarn 1, usual folder, the command on PATH', extension)) };
    expect(planOnWindows(inside.found, entries)).toEqual(yarnInto(YARN_USUAL, `${KIM}\\AppData\\Roaming\\npm`));
  });

  it('is updated when its twin lies where yarn puts commands unless npm is set to another folder', () => {
    const inside = row('yarn 1, usual folder, the shim inside its global folder', '.cmd');
    const twin = { [`${LOCAL}\\Yarn\\bin\\ni.cmd`]: '@"%~dp0\\..\\Data\\global\\node_modules\\.bin\\ni.cmd" %*\r\n' };
    expect(planOnWindows(inside.found, { ...onDisk(inside), ...twin })).toEqual(yarnInto(YARN_USUAL, `${LOCAL}\\Yarn`));
  });

  it('gets a command to type when no command on PATH leads to it', () => {
    const inside = row('yarn 1, usual folder, the shim inside its global folder', '.cmd');
    expect(planOnWindows(inside.found, onDisk(inside))).toEqual({
      kind: 'manual',
      hint: `it was installed with yarn, but Moxxy cannot tell where yarn keeps its commands; update it with: yarn global add @antfu/ni@latest --global-folder "${YARN_USUAL}"`,
    });
  });

  it('is told from a project in a folder of its own only by the lock file of yarn', () => {
    const inside = row('yarn 1, own folder, the shim inside its global folder', '.cmd');
    expect(sourceOnWindows(inside.found, onDisk(inside))).toMatchObject({ origin: 'unknown', project: 'C:\\inne\\yg' });
    expect(sourceOnWindows(inside.found, { ...onDisk(inside), 'C:\\inne\\yg\\yarn.lock': '' }).origin).toBe('yarn');
  });
});

describe('a copy from winget is updated by winget', () => {
  const CLAUDE: CliProgram = { name: 'Claude Code', command: 'claude', npmPackage: '@anthropic-ai/claude-code', installDirs: ['.local/bin'] };
  const recordedLink = recordedOnWindows().find(({ label }) => label === 'winget');
  const packages = `${LOCAL}\\Microsoft\\WinGet\\Packages`;

  it('as recorded: its link, and the file behind it', () => {
    if (recordedLink?.linksTo === undefined) throw new Error('no recorded copy: winget');
    for (const file of [recordedLink.found, recordedLink.linksTo]) {
      expect(sourceOnWindows(file, onDisk(recordedLink), CLAUDE)).toEqual({ origin: 'winget', winget: { id: 'Anthropic.ClaudeCode' } });
      expect(planOnWindows(file, onDisk(recordedLink), CLAUDE)).toEqual({ kind: 'own' });
    }
  });

  it('when its link cannot be read, only if one package has the command', () => {
    const file = `${LOCAL}\\Microsoft\\WinGet\\Links\\ni.exe`;
    const one = { [file]: '\u0000', [`${packages}\\Vendor.Ni_Cli_Microsoft.Winget.Source_8wekyb3d8bbwe\\ni.exe`]: '\u0000' };
    expect(sourceOnWindows(file, one)).toEqual({ origin: 'winget', winget: { id: 'Vendor.Ni_Cli' } });
    expect(sourceOnWindows(file, { ...one, [`${packages}\\Other.Ni_winget\\ni.exe`]: '\u0000' }).origin).toBe('unknown');
  });

  it('but npm updates what the person installed into the Node that winget brought', () => {
    const node = `${packages}\\OpenJS.NodeJS_Microsoft.Winget.Source_8wekyb3d8bbwe\\node-v24-win-x64`;
    const entries = { [`${node}\\node.exe`]: '\u0000', [`${node}\\ni`]: startScript('node_modules/@antfu/ni/bin/ni.mjs') };
    expect(planOnWindows(`${node}\\ni`, entries)).toEqual(npmInto(node));
  });
});

describe('on Windows a copy without certain traces is left to the person', () => {
  it('the vendor\'s installer is known by its folder', () => {
    const file = `${KIM}\\.local\\bin\\ni.exe`;
    expect(planOnWindows(file, { [file]: '\u0000' })).toEqual({ kind: 'own' });
  });

  it('a mise shim is a program of its own, known by its folder', () => {
    const file = `${LOCAL}\\mise\\shims\\ni.exe`;
    expect(sourceOnWindows(file, { [file]: '\u0000' }).origin).toBe('mise');
  });

  it('a downloaded file, and a launcher of another tool with the same kind of files', () => {
    const shims = `${KIM}\\launchers\\bin`;
    expect(planOnWindows('C:\\Downloads\\ni.exe', { 'C:\\Downloads\\ni.exe': '\u0000' })).toEqual({ kind: 'manual', hint: BY_HAND });
    expect(planOnWindows(`${shims}\\ni.exe`, { [`${shims}\\ni.exe`]: '\u0000', [`${shims}\\ni.shim`]: '', [`${shims}\\vp.exe`]: '\u0000' })).toEqual({ kind: 'manual', hint: BY_HAND });
  });

  it('a launcher with the files of Vite+, but without its vp', () => {
    const root = `${KIM}\\launchers`;
    const entries = { [`${root}\\bin\\ni.exe`]: '\u0000', [`${root}\\bin\\ni.shim`]: '', [`${root}\\data\\packages\\ni\\package.json`]: '' };
    expect(planOnWindows(`${root}\\bin\\ni.exe`, entries)).toEqual({ kind: 'manual', hint: BY_HAND });
  });

  it('but npm keeps its command in a folder where bun put one of the same name', () => {
    const folder = `${KIM}\\AppData\\Roaming\\npm`;
    const entries = { [`${folder}\\ni`]: startScript('node_modules/@antfu/ni/bin/ni.mjs'), [`${folder}\\NI.EXE`]: '\u0000', [`${folder}\\ni.bunx`]: '\u0000' };
    expect(planOnWindows(`${folder}\\ni`, entries)).toEqual(npmInto(folder));
    expect(sourceOnWindows(`${folder}\\NI.EXE`, entries).origin).toBe('bun');
  });

  it('bun with its packages somewhere else', () => {
    const commands = 'C:\\commands';
    const plan = planOnWindows(`${commands}\\ni.exe`, { [`${commands}\\ni.exe`]: '\u0000', [`${commands}\\ni.bunx`]: '\u0000' });
    expect(plan).toEqual({ kind: 'manual', hint: cannotReach('bun') });
  });

  it('a bun command inside a project', () => {
    const bin = 'C:\\site\\node_modules\\.bin';
    expect(planOnWindows(`${bin}\\ni.exe`, { [`${bin}\\ni.exe`]: '\u0000', [`${bin}\\ni.bunx`]: '\u0000' })).toEqual({ kind: 'manual', hint: inProject('C:\\site') });
  });

  it('a start script of a project that sits beside its packages', () => {
    const entries = { 'C:\\site\\ni': startScript('node_modules/@antfu/ni/bin/ni.mjs'), 'C:\\site\\package.json': '{}' };
    expect(planOnWindows('C:\\site\\ni', entries)).toEqual({ kind: 'manual', hint: inProject('C:\\site') });
  });
});

onRealDisk('what cannot be read proves nothing and never stops the app', () => {
  it('a link that leads nowhere, even from a folder of the vendor or into a folder of npm', () => {
    const pc = computer();
    const files = [
      link(join(pc.home, '.local/bin/ni'), '../share/ni/versions/1.0.0'),
      link(join(pc.home, '.npm-global/bin/ni'), '../lib/node_modules/@antfu/ni/bin/ni.mjs'),
      link(join(pc.home, '.volta/bin/ni'), 'volta-shim'),
    ];
    for (const file of files) expect(hintOf({ ...pc, file })).toBe(BY_HAND);
  });

  it('links that lead to each other', () => {
    const pc = computer();
    const file = link(join(pc.home, '.local/bin/ni'), 'ni-2');
    link(join(pc.home, '.local/bin/ni-2'), 'ni');
    expect(hintOf({ ...pc, file })).toBe(BY_HAND);
  });

  it('a path with nothing there, and an empty disk', () => {
    const pc = computer();
    expect(hintOf({ ...pc, file: join(pc.home, 'nothing/ni') })).toBe(BY_HAND);
    expect(planOnWindows('C:\\nothing\\ni.cmd', {})).toEqual({ kind: 'manual', hint: BY_HAND });
  });

  it.skipIf(process.getuid?.() === 0)('a start script and a folder closed to the person', () => {
    const pc = computer();
    const script = write(join(pc.home, 'Library/pnpm/ni'), startScript(PNPM_TARGET));
    chmodSync(script, 0o000);
    expect(hintOf({ ...pc, file: script })).toBe(BY_HAND);

    const file = link(join(pc.work, 'commands/ni'), npmPackage(join(pc.work, 'closed')));
    chmodSync(join(pc.work, 'closed'), 0o000);
    expect(hintOf({ ...pc, file })).toBe(BY_HAND);
    chmodSync(join(pc.work, 'closed'), 0o755);
  });

  it('a package.json that is not JSON', () => {
    const pc = computer();
    const packages = join(pc.home, '.config/yarn/global');
    const file = link(join(pc.home, '.yarn/bin/ni'), packagesIn({ folder: packages, lock: 'yarn.lock' }));
    write(join(packages, 'package.json'), '{ broken');
    expect(planOf({ ...pc, file })).toEqual(yarnInto(packages, join(pc.home, '.yarn')));
  });

  it.skipIf(process.getuid?.() === 0)('the disk itself: the answer is nothing, never an error', () => {
    const { work } = computer();
    const file = write(join(work, 'file'), 'text');
    const broken = link(join(work, 'broken'), 'nowhere');
    const closed = dirname(write(join(work, 'closed/ni')));
    const answers = (path: string): Record<keyof CliFiles, unknown> => ({
      look: nodeFiles.look(path)?.kind,
      linkTarget: nodeFiles.linkTarget(path),
      realPath: nodeFiles.realPath(path),
      list: nodeFiles.list(path),
      read: nodeFiles.read(path)?.length,
    });
    chmodSync(closed, 0o000);
    const inClosed = answers(join(closed, 'ni'));
    const ofClosed = answers(closed);
    chmodSync(closed, 0o755);

    const nothing = { look: undefined, linkTarget: undefined, realPath: undefined, list: [], read: undefined };
    for (const path of [join(work, 'missing'), join(file, 'ni'), join(work, 'no\u0000path')]) expect(answers(path)).toEqual(nothing);
    expect(inClosed).toEqual(nothing);
    expect(ofClosed).toEqual({ ...nothing, look: 'other', realPath: closed });
    expect(answers(broken)).toEqual({ ...nothing, look: 'link', linkTarget: 'nowhere' });
    expect(answers(file)).toEqual({ ...nothing, look: 'file', realPath: file, read: 4 });
  });

  it('but a mistake in a reader the caller brings comes to light', () => {
    const pc = computer();
    const packages = join(pc.home, '.config/yarn/global');
    const file = link(join(pc.home, '.yarn/bin/ni'), packagesIn({ folder: packages, lock: 'yarn.lock' }));
    write(join(packages, 'package.json'), '{}');
    const files: CliFiles = {
      ...nodeFiles,
      read: (path) => {
        if (basename(path) === 'package.json') throw new Error('mistake in the reader');
        return nodeFiles.read(path);
      },
    };
    expect(() => agentCliOrigin(NI, file, { home: pc.home, platform: 'darwin', files })).toThrow('mistake in the reader');
  });
});

onRealDisk('a large program is never read', () => {
  it.each(['Volta', 'a downloaded program of 200 MB', 'a start script of 200 MB'])('%s', (label) => {
    const copy = label === 'Volta' ? install(label) : { ...computer(), file: '' };
    const file = label === 'Volta' ? copy.file : write(join(copy.home, 'Downloads/ni'), label.startsWith('a start') ? '#!/bin/sh\n' : '\u007fELF\u0000');
    if (label !== 'Volta') truncateSync(file, 200 * 1024 * 1024);
    const sizes: number[] = [];
    const files: CliFiles = {
      ...nodeFiles,
      read: (path) => {
        const bytes = nodeFiles.read(path);
        sizes.push(bytes?.length ?? 0);
        return bytes;
      },
    };
    agentCliOrigin(NI, file, { home: copy.home, platform: 'darwin', files });
    expect(Math.max(0, ...sizes)).toBeLessThanOrEqual(64 * 1024);
  });
});

onRealDisk('a home folder that is itself a link changes nothing', () => {
  it('for Volta, Vite+, npm and pnpm', () => {
    const pc = computer();
    const home = link(join(pc.base, 'home link'), pc.home);
    volta(join(pc.home, '.volta'));
    vitePlus(join(pc.home, '.local/share/vite-plus'));
    npmPackage(join(pc.home, '.npm-global'));
    write(join(pc.home, 'Library/pnpm/ni'), startScript(PNPM_TARGET));
    const at = (path: string): AgentCliUpdatePlan => planOf({ ...pc, home, file: join(home, path) });
    expect(at('.volta/bin/ni')).toEqual(voltaInto(join(home, '.volta')));
    expect(at('.local/share/vite-plus/bin/ni')).toEqual(VITE_PLUS);
    expect(at('.npm-global/bin/ni')).toEqual(npmInto(join(home, '.npm-global')));
    expect(at('Library/pnpm/ni')).toEqual(pnpmInto(join(home, 'Library/pnpm')));
  });

  it('for a folder of commands that is a link: ".." is taken from where it really is', () => {
    const pc = computer();
    const prefix = join(pc.work, 'deep/er/npm');
    npmPackage(prefix);
    const file = join(link(join(pc.home, 'bin'), join(prefix, 'bin')), 'ni');
    expect(planOf({ ...pc, file })).toEqual(npmInto(prefix));
  });
});

onRealDisk('several signs at once: what the command points at decides', () => {
  it('a folder with the name of one tool and a command from another', () => {
    const pc = computer();
    const pnpmHome = join(pc.home, 'Library/pnpm');
    write(join(pnpmHome, 'ni'), startScript(PNPM_TARGET));
    const prefix = join(pc.home, '.npm-global');
    npmPackage(prefix);
    expect(planOf({ ...pc, file: link(join(pc.home, '.volta/bin/ni'), join(pnpmHome, 'ni')) })).toEqual(pnpmInto(pnpmHome));
    expect(planOf({ ...pc, file: link(join(pc.home, '.bun/bin/ni'), join(prefix, 'bin/ni')) })).toEqual(npmInto(prefix));
    expect(planOf({ ...pc, file: link(join(pc.home, '.local/bin/ni'), join(prefix, 'bin/ni')) })).toEqual(npmInto(prefix));
  });

  it('a start script of mise in ~/.local/bin is not the work of the vendor', () => {
    const pc = computer();
    const file = write(join(pc.home, '.local/bin/ni'), '#!/bin/sh\nexec "$HOME/.local/share/mise/installs/ni/1.0.0/ni" "$@"\n');
    expect(originOf({ ...pc, file }).origin).toBe('mise');
  });

  it('a start script that runs two different programs says nothing', () => {
    const pc = computer();
    const file = write(join(pc.home, 'Library/pnpm/ni'), `${startScript(PNPM_TARGET)}exec node "$basedir/another/program.mjs" "$@"\n`);
    expect(hintOf({ ...pc, file })).toBe(BY_HAND);
  });
});

onRealDisk('a start script proves who installed the program only by the lines that run it', () => {
  const PROGRAM = `$basedir/${PNPM_TARGET}`;
  const ON_WINDOWS_PROGRAM = `%~dp0\\${PNPM_TARGET.replaceAll('/', '\\')}`;
  const pc = computer();
  const pnpmHome = join(pc.work, 'pn');
  const pnpmHomeOnWindows = 'C:\\inne\\pn';

  function planOfScript(...lines: ReadonlyArray<string>): AgentCliUpdatePlan {
    return planOf({ ...pc, file: write(join(pnpmHome, 'ni'), ['#!/bin/sh', ...lines, 'exit $?', ''].join('\n')) });
  }

  function planOfCmd(line: string): AgentCliUpdatePlan {
    const file = `${pnpmHomeOnWindows}\\ni.cmd`;
    return planOnWindows(file, { [file]: `@SETLOCAL\r\n${line}\r\n` });
  }

  it.each([
    `"${PROGRAM}"   "$@"`,
    `exec "${PROGRAM}" "$@"`,
    `[ -x "${PROGRAM}" ] && exec "${PROGRAM}" "$@"`,
    `[ -x "${PROGRAM}" ] && "${PROGRAM}" "$@"`,
    `if [ -x "${PROGRAM}" ]; then exec "${PROGRAM}" "$@"; fi`,
    `{ exec "${PROGRAM}" "$@"; }`,
  ])('it runs the program: %s', (line) => {
    expect(planOfScript(line)).toEqual(pnpmInto(pnpmHome));
  });

  it.each([
    `target="${PROGRAM}"`,
    `export TARGET="${PROGRAM}"`,
    `run="exec ${PROGRAM}"`,
    `# "${PROGRAM}" "$@"`,
    `# exec "${PROGRAM}" "$@"`,
    `# it's here; "${PROGRAM}" "$@"`,
    `echo "${PROGRAM}" "$@"`,
    `echo exec "${PROGRAM}" "$@"`,
    `echo "to start it; exec ${PROGRAM}"`,
    `echo 'to start it; exec "${PROGRAM}"'`,
    `[ -x "${PROGRAM}" ]`,
    `[ -x "${PROGRAM}" ] && echo yes`,
    `[ -x "${PROGRAM}" ] && exec another "$@"`,
    `if [ -x "${PROGRAM}" ]; then`,
    `test -x "${PROGRAM}" && exec another "$@"`,
  ])('it only mentions the program: %s', (line) => {
    expect(planOfScript(line)).toEqual({ kind: 'manual', hint: BY_HAND });
  });

  it.each([
    [`"${PROGRAM}" "$@"`, '"$basedir/another/program" "$@"'],
    [`"${PROGRAM}" "$@"`, 'exec "$basedir/another/program" "$@"'],
    ['"$basedir/another/program"', `"${PROGRAM}" "$@"`],
    [`"$basedir/another/program" "${PROGRAM}" "$@"`],
  ])('it names two different programs: %s', (...lines) => {
    expect(planOfScript(...lines)).toEqual({ kind: 'manual', hint: BY_HAND });
  });

  it.each([`@"${ON_WINDOWS_PROGRAM}"   %*`, `@node  "${ON_WINDOWS_PROGRAM}" %*`])('on Windows it runs the program: %s', (line) => {
    expect(planOfCmd(line)).toEqual(pnpmInto(pnpmHomeOnWindows));
  });

  it.each([
    `@echo "${ON_WINDOWS_PROGRAM}" %*`,
    `@rem "${ON_WINDOWS_PROGRAM}" %*`,
    `:: "${ON_WINDOWS_PROGRAM}" %*`,
    `@set "TARGET=${ON_WINDOWS_PROGRAM}" & echo %*`,
    `@set RUN="${ON_WINDOWS_PROGRAM}" %*`,
    `@set RUN=node "${ON_WINDOWS_PROGRAM}" %*`,
    `@if exist "${ON_WINDOWS_PROGRAM}" echo %*`,
  ])('on Windows a line that only mentions it does not: %s', (line) => {
    expect(planOfCmd(line)).toEqual({ kind: 'manual', hint: BY_HAND });
  });

  describe('and only when it names its own folder in the way of its tool', () => {
    const TARGET_ON_WINDOWS = PNPM_TARGET.replaceAll('/', '\\');

    it.each([
      [`exec node  "$basedir_abs"/'${PNPM_TARGET}' "$@"`],
      [`exec node  "$basedir_win"/'${PNPM_TARGET}' "$@"`],
      [`exec "$basedir/node.exe"  "$basedir_win"/'${PNPM_TARGET}' "$@"`, `exec "$basedir_abs"/'${PNPM_TARGET}'  "$@"`],
    ])('newest pnpm: %s', (...lines) => {
      expect(planOfScript(...lines)).toEqual(pnpmInto(pnpmHome));
    });

    it.each([
      `exec node "$basedir_abs/${PNPM_TARGET}" "$@"`,
      `exec node "$basedir_win/${PNPM_TARGET}" "$@"`,
      `exec node "$basedir_abs"/"${PNPM_TARGET}" "$@"`,
      `exec node "$basedir"/'${PNPM_TARGET}' "$@"`,
      `exec node "$basedir"/${PNPM_TARGET} "$@"`,
      `exec node $basedir/${PNPM_TARGET} "$@"`,
      `exec node '$basedir/${PNPM_TARGET}' "$@"`,
      `exec node "\${basedir}/${PNPM_TARGET}" "$@"`,
      `exec node "$basedir/${PNPM_TARGET}"'' "$@"`,
      `exec node "$basedir//${PNPM_TARGET}"/ "$@"`,
      `exec node "$basedir/global"/"${PNPM_TARGET.replace('global/', '')}" "$@"`,
      `exec node "$basedir/"$FOLDER"/${PNPM_TARGET}" "$@"`,
      `exec node "$basedir/${PNPM_TARGET}"/"more" "$@"`,
    ])('no tool writes: %s', (line) => {
      expect(planOfScript(line)).toEqual({ kind: 'manual', hint: BY_HAND });
    });

    it.each([
      `@node "%~dp0${TARGET_ON_WINDOWS}" %*`,
      `@node "%~dp0/${PNPM_TARGET}" %*`,
      `@node "%~dp0%\\${TARGET_ON_WINDOWS}" %*`,
      `@node "%dp0\\${TARGET_ON_WINDOWS}" %*`,
      `@node "%dp0%/${PNPM_TARGET}" %*`,
      `@node "~dp0\\${TARGET_ON_WINDOWS}" %*`,
      `@node %~dp0\\${TARGET_ON_WINDOWS} %*`,
      `@node '%~dp0\\${TARGET_ON_WINDOWS}' %*`,
    ])('no tool writes on Windows: %s', (line) => {
      expect(planOfCmd(line)).toEqual({ kind: 'manual', hint: BY_HAND });
    });

    it.each(['"$basedir_abs/another/program"', '"${basedir}/another/program"', '"$basedir"/another/program'])('a second program counts in any spelling, so two still prove nothing: %s', (another) => {
      expect(planOfScript(`"${PROGRAM}" "$@"`, `exec ${another} "$@"`)).toEqual({ kind: 'manual', hint: BY_HAND });
    });

    it('a folder with an apostrophe in its name is read to its end', () => {
      expect(planOfScript(`exec node "$basedir/../Kim's pn/${PNPM_TARGET}" "$@"`)).toEqual({ kind: 'manual', hint: cannotReach('pnpm') });
    });

    it.each([
      ['npm, usual folder', '"%dp0%\\', '"%~dp0\\'],
      ['npm of a second Node', '"%dp0%\\', '"%~dp0\\'],
      ['pnpm 10, usual folder', '"%~dp0\\', '"%dp0%\\'],
      ['pnpm 12, own folder', '"%~dp0\\', '"%dp0%\\'],
      ['yarn 1, own folder, the command on PATH', '"%~dp0\\', '"%dp0%\\'],
    ])('the recorded script of %s with the spelling of another tool is not the work of either', (label, own, foreign) => {
      const row = recordedOnWindows().find((one) => one.label === label && one.found.endsWith('.cmd'));
      if (row === undefined) throw new Error(`no recorded copy: ${label}`);
      expect(sourceOnWindows(row.found, onDisk(row)).origin).not.toBe('unknown');
      const respelled = { ...row, content: row.content.replaceAll(own, foreign) };
      expect(planOnWindows(row.found, onDisk(respelled))).toEqual({ kind: 'manual', hint: BY_HAND });
    });

    it('a script of newest pnpm that leads into a folder of npm is not the work of either', () => {
      const entries = { 'C:\\node22\\ni': '#!/bin/sh\nexec node  "$basedir_abs"/\'node_modules/@antfu/ni/bin/ni.mjs\' "$@"\n' };
      expect(planOnWindows('C:\\node22\\ni', entries)).toEqual({ kind: 'manual', hint: BY_HAND });
    });

    it('but the folder of mise and a project decide by themselves, whatever tool wrote the script in them', () => {
      const script = '#!/bin/sh\nexec node  "$basedir_abs"/\'../5/node_modules/@antfu/ni/bin/ni.mjs\' "$@"\n';
      const ofMise = write(join(pc.home, '.local/share/mise/installs/npm-ni/1.0.0/bin/ni'), script);
      const ofProject = write(join(pc.work, 'site/node_modules/.bin/ni'), '#!/bin/sh\nexec node "${basedir}/../ni/ni.mjs" "$@"\n');
      expect(hintOf({ ...pc, file: ofMise })).toBe(managedBy('mise'));
      expect(hintOf({ ...pc, file: ofProject }, { ...NI, npmPackage: undefined })).toContain(`it belongs to the project in ${join(pc.work, 'site')}`);
    });
  });
});

describe('an origin without the folders it needs', () => {
  it.each(['npm', 'pnpm', 'yarn', 'bun'] as const)('starts nothing: %s', (origin) => {
    expect(agentCliUpdatePlan(NI, '/anywhere/ni', { origin })).toEqual({ kind: 'manual', hint: cannotReach(origin) });
  });
});

onRealDisk('without any options', () => {
  it('the home and the system of this computer are used', () => {
    const pc = computer();
    expect(agentCliOrigin(NI, write(join(pc.work, 'ni'))).origin).toBe('unknown');
  });

  it('a Windows layout is read from the real disk too', () => {
    const pc = computer();
    const prefix = join(pc.home, 'AppData/Roaming/npm');
    const command = recordedOnWindows().find(({ label, found }) => label === 'npm, usual folder' && found.endsWith('.cmd'));
    const file = write(join(prefix, 'ni.cmd'), command?.content);
    const source = agentCliOrigin(NI, file, { home: pc.home, platform: 'win32' });
    expect(source).toMatchObject({ origin: 'npm', npmPrefix: prefix });
  });
});

onRealDisk('hints read well inside the sentences of the app', () => {
  it('start with a small letter and have no full stop', () => {
    const pc = computer();
    const other = npmPackage(join(pc.home, '.npm-global'), 'another-ni');
    const hints = [
      hintOf({ ...pc, file: other }),
      hintOf({ ...pc, file: write(join(pc.home, 'Downloads/ni')) }),
      hintOf({ ...pc, file: vitePlus(join(pc.work, 'vp')) }),
      ...['mise', 'asdf, shim on PATH', 'copy of a project'].map((label) => hintOf(install(label))),
    ];
    for (const hint of hints) expect(hint).toMatch(/^[a-z].*[^.]$/);
  });
});
