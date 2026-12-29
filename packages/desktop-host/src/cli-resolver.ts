/**
 * Find a working moxxy CLI invocation.
 *
 * Strategy, in order:
 *   1. `MOXXY_CLI_ENTRY` env var pointing at a bin.js — invoked as
 *      `node <path>`.
 *   2. Monorepo dev tree (`packages/cli/dist/bin.js`) — invoked as
 *      `node <path>`. A local build must win over an older global install.
 *   3. `moxxy` on PATH — typically the npm-installed global. The npm
 *      shim is a Node shebang that resolves its own deps.
 *
 * macOS Finder launches strip PATH of nvm/homebrew dirs. The
 * supervisor opts into [`augmentedPaths()`] when running for real;
 * tests skip it so PATH isolation actually isolates.
 */

import { spawn, type ChildProcess, type ChildProcessByStdio, type SpawnOptions } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import type { Readable } from 'node:stream';
import { PATH_FALLBACK_ENV } from '@moxxy/agent-connection-kit';
import { compareSemver, z } from '@moxxy/sdk';
import path from 'node:path';
import { delimiter } from 'node:path';
import {
  executableCandidates,
  findExecutable,
  resolveExecutableTarget,
} from '@moxxy/sdk/server';

export { executableCandidates, findExecutable };

export type CliInvocation =
  | { kind: 'direct'; bin: string }
  | { kind: 'node'; entry: string };

export interface ResolveOptions {
  /** Extra directories to consult in addition to PATH. The main
   *  process passes the macOS GUI-launch fallbacks; tests pass none. */
  readonly extraPaths?: ReadonlyArray<string>;
  /** Test seams for exercising Windows resolution on another host. */
  readonly platform?: NodeJS.Platform;
  readonly pathEnv?: string;
  readonly pathext?: string;
}

/**
 * The `dist/bin.js` path the desktop should run. A writable copy wins only
 * when its package version is newer than the bundled floor. Mirrors the Electron main's
 * boot block applies to `MOXXY_CLI_ENTRY`, factored out so the in-app
 * "Update CLI" action can re-point at the freshly-installed copy without
 * duplicating the path logic. Returns null when neither exists.
 */
export function preferredCliEntry(userDataDir: string, resourcesPath: string): string | null {
  const updatedCli = path.join(
    userDataDir,
    'cli',
    'node_modules',
    '@moxxy',
    'cli',
    'dist',
    'bin.js',
  );
  const bundledCli = path.join(resourcesPath, 'moxxy-cli', 'dist', 'bin.js');
  if (!isReadableFile(bundledCli)) return isReadableFile(updatedCli) ? updatedCli : null;
  if (!isReadableFile(updatedCli)) return bundledCli;
  const version = (entry: string): string | null => {
    try {
      return z.object({ version: z.string().regex(/^\d+\.\d+\.\d+(?:[-+].+)?$/) })
        .parse(JSON.parse(readFileSync(path.join(path.dirname(entry), '..', 'package.json'), 'utf8'))).version;
    } catch { return null; }
  };
  const updated = version(updatedCli), bundled = version(bundledCli);
  // Equal versions may be pre-release builds with different protocol floors.
  // The CLI delivered with this desktop is the compatible default.
  return updated && bundled && compareSemver(updated, bundled) > 0 ? updatedCli : bundledCli;
}

export function resolveMoxxyCli(opts: ResolveOptions = {}): CliInvocation | null {
  const envEntry = process.env.MOXXY_CLI_ENTRY;
  if (envEntry && isReadableFile(envEntry)) {
    return { kind: 'node', entry: envEntry };
  }

  const monorepo = walkUpForMonorepoCli();
  if (monorepo) return { kind: 'node', entry: monorepo };

  const onPath = resolveExecutableTarget('moxxy', {
    extraPaths: opts.extraPaths ?? [],
    ...(opts.platform ? { platform: opts.platform } : {}),
    ...(opts.pathEnv !== undefined ? { pathEnv: opts.pathEnv } : {}),
    ...(opts.pathext !== undefined ? { pathext: opts.pathext } : {}),
  });
  if (onPath?.kind === 'node') return { kind: 'node', entry: onPath.entry };
  if (onPath) return { kind: 'direct', bin: onPath.command };

  return null;
}

/**
 * Directories where a working `moxxy` / `node` / `npm` commonly lives that
 * are not always on a GUI-launch PATH. The supervisor + onboarding probe pass
 * these as `extraPaths` so a user with moxxy in nvm + a desktop launched from
 * Finder still resolves it — and, critically on Windows, so a Node installed
 * AFTER the desktop launched is found on the next "re-check" even though the
 * running process's PATH never picked up the installer's SYSTEM-PATH edit.
 */
export function augmentedPaths(platform: NodeJS.Platform = process.platform): string[] {
  const out: string[] = [];
  if (platform === 'darwin') {
    out.push('/usr/local/bin', '/opt/homebrew/bin');
  } else if (platform === 'win32') {
    // The official Node installer drops node.exe / npm.cmd in <ProgramFiles>\nodejs
    // and edits the SYSTEM PATH — which a process started before the install
    // never sees. Consult the standard install dirs directly so the onboarding
    // "Install Node → re-check" loop clears without an app restart.
    for (const key of ['ProgramFiles', 'ProgramFiles(x86)', 'ProgramW6432']) {
      const base = process.env[key];
      if (base) out.push(path.join(base, 'nodejs'));
    }
    const localAppData = process.env.LOCALAPPDATA;
    if (localAppData) out.push(path.join(localAppData, 'Programs', 'nodejs'));
    // nvm-windows keeps the active version behind this "current" symlink.
    const nvmSymlink = process.env.NVM_SYMLINK;
    if (nvmSymlink) out.push(nvmSymlink);
  }
  const home = process.env.HOME;
  const nvmDir = process.env.NVM_DIR?.trim() || (home ? path.join(home, '.nvm') : '');
  if (nvmDir) out.push(...nvmBinDirs(nvmDir));
  return out;
}

/**
 * The bin folder of every node version nvm installed: the one a new terminal
 * gets (nvm's `default` alias) first, then the rest newest first. A GUI launch
 * then finds the same `opencode` / `npm` the terminal would, not whichever
 * version sorts first by name.
 */
function nvmBinDirs(nvmDir: string): string[] {
  const versionsDir = path.join(nvmDir, 'versions', 'node');
  let versions: string[];
  try {
    versions = readdirSync(versionsDir);
  } catch {
    return [];
  }
  const byNewest = [...versions].sort((a, b) => compareSemver(bareVersion(b), bareVersion(a)));
  const preferred = nvmDefaultVersion(nvmDir, byNewest);
  const ordered = preferred ? [preferred, ...byNewest.filter((v) => v !== preferred)] : byNewest;
  return ordered.map((v) => path.join(versionsDir, v, 'bin'));
}

const bareVersion = (version: string): string => (version.startsWith('v') ? version.slice(1) : version);

/**
 * The installed version nvm's `default` alias stands for. Like nvm, it follows
 * an alias naming another (`lts/*` → `lts/jod` → `v22.22.0`), reads `node` and
 * `stable` as the newest, and a partial version (`22`) as its newest install.
 */
function nvmDefaultVersion(nvmDir: string, byNewest: readonly string[]): string | undefined {
  let spec = 'default';
  for (let hop = 0; hop < 8; hop += 1) {
    if (spec === 'node' || spec === 'stable') return byNewest[0];
    if (/^v?\d+(\.\d+){0,2}$/.test(spec)) {
      const want = bareVersion(spec);
      return byNewest.find((v) => bareVersion(v) === want || bareVersion(v).startsWith(`${want}.`));
    }
    if (spec.split('/').includes('..')) return undefined;
    try {
      spec = readFileSync(path.join(nvmDir, 'alias', spec), 'utf8').trim();
    } catch {
      return undefined;
    }
  }
  return undefined;
}

/**
 * Build the PATH to use when SPAWNING the moxxy CLI / npm from the desktop.
 *
 * macOS Finder/Dock launches don't inherit the shell PATH, so `node` — which
 * moxxy's (and npm's) `#!/usr/bin/env node` shebang needs, and which lives in
 * the SAME bin dir as the resolved `moxxy`/`npm` (nvm, homebrew, global npm) —
 * isn't found by the child. Without this, `moxxy serve` exits 127 and
 * `moxxy login <provider>` dies with "env: node: No such file or directory".
 *
 * Prepend the caller-supplied dirs (typically the resolved binary's own
 * directory), keep the inherited shell PATH ahead of GUI fallbacks, then add
 * known install locations for GUI-only launches.
 */
export function spawnPath(
  extraDirs: ReadonlyArray<string> = [],
  platform: NodeJS.Platform = process.platform,
): string {
  const dirs = [
    ...extraDirs,
    ...(process.env.PATH ?? '').split(delimiter),
    ...augmentedPaths(platform),
  ].filter(Boolean);
  return [...new Set(dirs)].join(delimiter);
}

/**
 * The folders {@link spawnPath} adds only for a GUI launch: those of
 * {@link augmentedPaths} the PATH does not have yet. One the terminal's PATH
 * already has stays where the terminal put it and is not a fallback.
 */
export function fallbackPathDirs(platform: NodeJS.Platform = process.platform): string[] {
  const have = new Set((process.env.PATH ?? '').split(delimiter).filter(Boolean));
  return [...new Set(augmentedPaths(platform))].filter((dir) => !have.has(dir));
}

/**
 * How to launch a Node script from the desktop. In a packaged Electron app
 * there is no system `node`, but the Electron binary runs as Node when
 * ELECTRON_RUN_AS_NODE=1 — use that so the bundled CLI runs with zero external
 * dependencies. Falls back to `node` (dev / tests / non-Electron).
 */
export function nodeLauncher(): { command: string; env: NodeJS.ProcessEnv } {
  if (process.versions.electron) {
    return { command: electronNodeBinary(process.execPath), env: { ELECTRON_RUN_AS_NODE: '1' } };
  }
  return { command: 'node', env: {} };
}

/**
 * The Electron binary to use for ELECTRON_RUN_AS_NODE children.
 *
 * On macOS, launching the MAIN bundle executable registers a Foreground
 * LaunchServices entry even under ELECTRON_RUN_AS_NODE — the runner showed up
 * in the Dock as a ghost generic-executable ("exec") icon named after the app.
 * The `<App> Helper.app` bundle ships `LSUIElement=true`, so the same
 * framework binary launched from there checks in as a UIElement (no Dock
 * presence) and still runs Node identically. Prefer it whenever `execPath`
 * sits inside an `.app` bundle and the helper exists; everywhere else (Linux,
 * Windows, bare binaries, tests) the execPath is returned unchanged.
 */
export function electronNodeBinary(
  execPath: string,
  platform: NodeJS.Platform = process.platform,
  exists: (p: string) => boolean = existsSync,
): string {
  if (platform !== 'darwin') return execPath;
  const macosDir = path.dirname(execPath);
  const contentsDir = path.dirname(macosDir);
  const inBundle = path.basename(macosDir) === 'MacOS' && path.basename(contentsDir) === 'Contents';
  if (!inBundle) return execPath;
  const name = path.basename(execPath);
  const helper = path.join(
    contentsDir,
    'Frameworks',
    `${name} Helper.app`,
    'Contents',
    'MacOS',
    `${name} Helper`,
  );
  return exists(helper) ? helper : execPath;
}

/**
 * Runs Node with `args` in a process of its own: the app's Electron as Node
 * (see {@link electronNodeBinary}), or the Node that runs this code outside
 * Electron. Stdin is closed; the caller reads stdout and stderr.
 */
export function spawnElectronNode(args: ReadonlyArray<string>): ChildProcessByStdio<null, Readable, Readable> {
  return spawn(electronNodeBinary(process.execPath), [...args], {
    shell: false,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
  });
}

/**
 * Spawn the resolved moxxy CLI with `args`, hiding the
 * direct-bin-vs-Electron-Node branch and the GUI-launch PATH dance that every
 * caller otherwise hand-rolls. `opts.env` is merged onto `process.env`, then
 * PATH is forced to the spawn PATH (caller env can't clobber it) so moxxy's
 * `#!/usr/bin/env node` shebang resolves even on a Finder/Dock launch. `stdio`
 * defaults to ignore-stdin / piped stdout+stderr. The returned child is
 * unhandled — callers attach their own stdout/stderr/stdin/exit wiring.
 */
export function spawnCli(
  cli: CliInvocation,
  args: ReadonlyArray<string>,
  opts: CliSpawnOptions = {},
): ChildProcess {
  const launch = cliLaunch(cli, args, opts);
  return spawn(launch.command, launch.args, launch.options);
}

export interface CliSpawnOptions {
  readonly env?: NodeJS.ProcessEnv;
  readonly stdio?: SpawnOptions['stdio'];
  readonly cwd?: string;
}

/** Everything `spawn` is given for one start of the CLI. */
export interface CliLaunch {
  readonly command: string;
  readonly args: string[];
  readonly options: SpawnOptions;
}

/** What {@link spawnCli} runs, as data. */
export function cliLaunch(
  cli: CliInvocation,
  args: ReadonlyArray<string>,
  opts: CliSpawnOptions = {},
): CliLaunch {
  const cliDir = cli.kind === 'direct' ? path.dirname(cli.bin) : path.dirname(cli.entry);
  const env = {
    ...process.env,
    ...opts.env,
    PATH: spawnPath([cliDir]),
    // An agent CLI in these is found after the copy its vendor's installer put in place.
    [PATH_FALLBACK_ENV]: fallbackPathDirs().join(delimiter),
  };
  const options: SpawnOptions = { env, stdio: opts.stdio ?? ['ignore', 'pipe', 'pipe'] };
  if (opts.cwd) options.cwd = opts.cwd;
  if (cli.kind === 'direct') return { command: cli.bin, args: [...args], options };
  // No system `node` on a GUI launch — run the bundled CLI with Electron's own
  // Node (ELECTRON_RUN_AS_NODE), merged onto the PATH env above.
  const { command, env: nodeEnv } = nodeLauncher();
  return { command, args: [cli.entry, ...args], options: { ...options, env: { ...env, ...nodeEnv } } };
}

function isReadableFile(p: string): boolean {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
}

function walkUpForMonorepoCli(): string | null {
  let cur = process.cwd();
  for (let i = 0; i < 12; i += 1) {
    const candidate = path.join(cur, 'packages', 'cli', 'dist', 'bin.js');
    if (existsSync(candidate)) return candidate;
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return null;
}
