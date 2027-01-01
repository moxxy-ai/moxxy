/**
 * The agent CLIs Moxxy connects to: where each one lives, whether it is new
 * enough, and installing or updating it with the vendor's own commands. The
 * CLIs here are real executables in a temporary home; only the npm registry
 * is stood in for.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { fakeInstaller, writeFakeCli } from '@moxxy/vitest-preset/fake-cli';
import { posixShell } from '@moxxy/vitest-preset/platform';
import { removeDirSync } from '@moxxy/vitest-preset/fs';
import {
  AGENT_CLIS,
  CLAUDE_CLI,
  CODEX_CLI,
  OPENCODE_CLI,
  agentCliTargetAt,
  agentCliToolTarget,
  agentVersionSource,
  checkAgentCli,
  findAgentCli,
  installFailureHint,
  installInvocation,
  installLeftNothing,
  latestAgentVersion,
  runAgentCliAction,
  updaterEnv,
  type AgentCliDescriptor,
} from './agent-cli.js';
import { BLOCKED_AGENT_VERSIONS_URL } from './agent-versions-blocked.js';
import { agentCliOrigin, agentCliUpdatePlan } from './cli-owner.js';

let home: string | undefined;
afterEach(() => {
  if (home) removeDirSync(home);
  home = undefined;
});

function newHome(): string {
  home = mkdtempSync(path.join(tmpdir(), 'moxxy-agent-cli-'));
  return home;
}

/**
 * `desc`'s CLI at `relative` under the home: it prints `version` for
 * `--version` and runs `script` (Node, `args` in scope) otherwise. Only the
 * folder it lies in says who installed it, on Windows too, where it is a
 * `.cmd` with the script where `desc` says it is.
 */
function cli(desc: AgentCliDescriptor, relative: string, version: string, script = ''): string {
  const file = path.join(home ?? newHome(), ...relative.split('/'));
  return writeFakeCli(file, `if (args[0] === '--version') { console.log(${JSON.stringify(version)}); process.exit(0); }\n${script}`, {
    windowsEntry: desc.windowsShim.entry,
    standalone: true,
  });
}

/** The same with something it needs missing: it ends with an error, whatever it is asked. */
function broken(desc: AgentCliDescriptor, relative: string): string {
  return writeFakeCli(path.join(home ?? newHome(), ...relative.split('/')), 'process.exit(1);', { windowsEntry: desc.windowsShim.entry, standalone: true });
}

const noRegistry = async (): Promise<string | null> => null;

describe('the agent CLIs Moxxy knows', () => {
  it('names each by its connection, with the oldest version Moxxy was checked against', () => {
    expect(AGENT_CLIS['claude-code']).toBe(CLAUDE_CLI);
    expect(AGENT_CLIS['codex-agent']).toBe(CODEX_CLI);
    expect(AGENT_CLIS.opencode).toBe(OPENCODE_CLI);
    expect([CLAUDE_CLI, CODEX_CLI, OPENCODE_CLI].map((d) => [d.command, d.npmPackage, d.minimumVersion, d.executableEnv])).toEqual([
      ['claude', '@anthropic-ai/claude-code', '2.1.296', 'CLAUDE_CODE_EXECUTABLE'],
      ['codex', '@openai/codex', '0.155.1', 'CODEX_EXECUTABLE'],
      ['opencode', '@opencode/cli', '1.19.0', 'OPENCODE_EXECUTABLE'],
    ]);
  });

  it("updates each with the agent's own command, which knows how it was installed", () => {
    expect(CLAUDE_CLI.updateArgs).toEqual(['update']);
    expect(CODEX_CLI.updateArgs).toEqual(['update']);
    expect(OPENCODE_CLI.updateArgs).toEqual(['upgrade']);
    expect(OPENCODE_CLI.majorUpdateArgs).toEqual(['upgrade', '--major']);
  });

  it("installs each with the vendor's installer, on Windows through PowerShell", () => {
    expect(installInvocation(CLAUDE_CLI, 'darwin')).toEqual({
      command: '/bin/sh',
      args: ['-c', expect.stringMatching(/https:\/\/claude\.ai\/install\.sh.*\| bash$/)],
    });
    expect(installInvocation(CODEX_CLI, 'linux').args[1]).toMatch(/https:\/\/chatgpt\.com\/codex\/install\.sh.*\| sh$/);
    expect(installInvocation(OPENCODE_CLI, 'linux').args[1]).toMatch(/https:\/\/opencode\.ai\/v2\/install.*\| bash$/);
    expect(installInvocation(CODEX_CLI, 'win32')).toEqual({
      command: expect.stringMatching(/\\WindowsPowerShell\\v1\.0\\powershell\.exe$/),
      args: ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', 'irm https://chatgpt.com/codex/install.ps1 | iex'],
    });
    expect(installInvocation(OPENCODE_CLI, 'win32').args.at(-1)).toBe('npm install -g @opencode/cli');
  });
});

describe('finding a CLI', () => {
  it('finds one the installer put outside the PATH a desktop app starts with', () => {
    const file = cli(OPENCODE_CLI, '.opencode/bin/opencode', '1.19.0');

    expect(findAgentCli(OPENCODE_CLI, { home, pathEnv: '' })).toBe(file);
  });

  it("finds Codex where its Windows installer puts it, which a running app's PATH does not have yet", () => {
    const file = cli(CODEX_CLI, 'AppData/Local/Programs/OpenAI/Codex/bin/codex', 'codex-cli 0.166.0');

    expect(findAgentCli(CODEX_CLI, { home, pathEnv: '' })).toBe(file);
  });

  it('prefers the one on PATH, as a terminal would', () => {
    cli(CODEX_CLI, '.local/bin/codex', 'codex-cli 0.150.0');
    const onPath = cli(CODEX_CLI, 'tools/codex', 'codex-cli 0.162.1');

    expect(findAgentCli(CODEX_CLI, { home, pathEnv: path.dirname(onPath) })).toBe(onPath);
  });

  describe('when the person points at another file', () => {
    const saved = process.env.CODEX_EXECUTABLE;
    afterEach(() => {
      if (saved === undefined) delete process.env.CODEX_EXECUTABLE;
      else process.env.CODEX_EXECUTABLE = saved;
    });

    it("takes the agent's own variable, so a check, a conversation and an update use that file", async () => {
      const updated = path.join(newHome(), 'updated');
      cli(CODEX_CLI, '.local/bin/codex', 'codex-cli 0.163.0');
      const chosen = cli(CODEX_CLI, 'AppData/Local/Programs/OpenAI/Codex/bin/codex', 'codex-cli 0.150.0', `if (args[0] === 'update') { console.log('Updated'); require('fs').writeFileSync(${JSON.stringify(updated)}, ''); }`);
      process.env.CODEX_EXECUTABLE = chosen;

      expect(findAgentCli(CODEX_CLI, { home, pathEnv: '' })).toBe(chosen);
      expect(await runAgentCliAction(CODEX_CLI, 'update', { home, pathEnv: '' })).toEqual({ ok: true, message: 'Updated' });
      expect(existsSync(updated)).toBe(true);
    });
  });

  it('finds nothing when there is nothing', () => {
    expect(findAgentCli(CLAUDE_CLI, { home: newHome(), pathEnv: '' })).toBeNull();
  });

  describe('when the desktop could not read the terminal’s PATH', () => {
    it("prefers the vendor installer's copy to an old one in a folder added only as a fallback", () => {
      const current = cli(CLAUDE_CLI, '.local/bin/claude', '2.1.307 (Claude Code)');
      const old = cli(CLAUDE_CLI, 'homebrew/bin/claude', '2.1.63 (Claude Code)');
      const fallback = path.dirname(old);

      expect(findAgentCli(CLAUDE_CLI, { home, pathEnv: ['/usr/bin', fallback].join(path.delimiter), fallbackPathEnv: fallback })).toBe(current);
    });

    it('knows a fallback folder however its end is written', () => {
      const current = cli(CLAUDE_CLI, '.local/bin/claude', '2.1.307 (Claude Code)');
      const old = cli(CLAUDE_CLI, 'homebrew/bin/claude', '2.1.63 (Claude Code)');

      expect(findAgentCli(CLAUDE_CLI, { home, pathEnv: path.dirname(old), fallbackPathEnv: `${path.dirname(old)}${path.sep}` })).toBe(current);
    });

    it('still finds a copy that only a fallback folder has', () => {
      const only = cli(CODEX_CLI, 'homebrew/bin/codex', 'codex-cli 0.163.0');
      const fallback = path.dirname(only);

      expect(findAgentCli(CODEX_CLI, { home, pathEnv: fallback, fallbackPathEnv: fallback })).toBe(only);
    });

    it('keeps the order of the PATH it has when no folder is a fallback, as in a terminal', () => {
      cli(CLAUDE_CLI, '.local/bin/claude', '2.1.307 (Claude Code)');
      const chosen = cli(CLAUDE_CLI, 'homebrew/bin/claude', '2.1.63 (Claude Code)');

      expect(findAgentCli(CLAUDE_CLI, { home, pathEnv: path.dirname(chosen), fallbackPathEnv: '' })).toBe(chosen);
    });
  });
});

describe('running a CLI found on Windows', () => {
  const npm = 'C:\\Users\\ada\\AppData\\Roaming\\npm';
  const win = { platform: 'win32' as const, exists: () => true, electron: false };

  it("starts Codex's own codex.exe behind the npm shim, so Windows opens no console window for it", () => {
    const codexPackage = `${npm}\\node_modules\\@openai\\codex`;
    const exe = `${codexPackage}\\node_modules\\@openai\\codex-win32-x64\\vendor\\x86_64-pc-windows-msvc\\bin\\codex.exe`;
    expect(agentCliTargetAt(CODEX_CLI, `${npm}\\codex.cmd`, { ...win, arch: 'x64', exists: (file) => file === exe })).toEqual({
      kind: 'direct',
      command: exe,
      env: { CODEX_MANAGED_BY_NPM: '1', CODEX_MANAGED_PACKAGE_ROOT: codexPackage },
    });
  });

  it("starts the codex.exe pnpm links beside Codex in its store, since codex.js would open a console window for it", () => {
    const pnpm = 'D:\\Testy\\mxwin\\pnpm';
    const shim = '"%~dp0\\..\\global\\v11\\abc\\node_modules\\@openai\\codex\\bin\\codex.js" %*';
    const linked = `${pnpm}\\global\\v11\\abc\\node_modules\\@openai\\codex`;
    const store = `${pnpm}\\global\\v11\\def\\node_modules\\.pnpm\\@openai+codex@0.166.0\\node_modules\\@openai`;
    const exe = `${store}\\codex-win32-x64\\vendor\\x86_64-pc-windows-msvc\\bin\\codex.exe`;
    const target = agentCliTargetAt(CODEX_CLI, `${pnpm}\\bin\\codex.cmd`, {
      ...win,
      arch: 'x64',
      read: () => shim,
      realpath: (file) => (file === linked ? `${store}\\codex` : file),
      exists: (file) => file === exe,
    });
    expect(target).toEqual({
      kind: 'direct',
      command: exe,
      env: { CODEX_MANAGED_BY_PNPM: '1', CODEX_MANAGED_PACKAGE_ROOT: `${store}\\codex` },
    });
  });

  it('finds the codex.exe npm placed beside Codex, and the one for ARM', () => {
    const exe = `${npm}\\node_modules\\@openai\\codex-win32-arm64\\vendor\\aarch64-pc-windows-msvc\\bin\\codex.exe`;
    expect(agentCliTargetAt(CODEX_CLI, `${npm}\\codex.cmd`, { ...win, arch: 'arm64', exists: (file) => file === exe })).toMatchObject({
      kind: 'direct',
      command: exe,
    });
  });

  it('finds the codex.exe that codex.js would find in a folder above the npm prefix, since codex.js would open a console window for it', () => {
    const prefix = 'D:\\Tools\\npm';
    const exe = 'D:\\Tools\\node_modules\\@openai\\codex-win32-x64\\vendor\\x86_64-pc-windows-msvc\\bin\\codex.exe';
    expect(agentCliTargetAt(CODEX_CLI, `${prefix}\\codex.cmd`, { ...win, arch: 'x64', exists: (file) => file === exe })).toEqual({
      kind: 'direct',
      command: exe,
      env: { CODEX_MANAGED_BY_NPM: '1', CODEX_MANAGED_PACKAGE_ROOT: `${prefix}\\node_modules\\@openai\\codex` },
    });
  });

  it('runs the script behind an npm shim with Node when its program is not there, since only a shell runs the shim', () => {
    const scriptsOnly = { ...win, exists: (file: string) => !file.endsWith('.exe') };
    expect(agentCliTargetAt(CODEX_CLI, `${npm}\\codex.cmd`, scriptsOnly)).toEqual({
      kind: 'node',
      command: process.execPath,
      entry: `${npm}\\node_modules\\@openai\\codex\\bin\\codex.js`,
      env: {},
    });
    expect(agentCliTargetAt(CLAUDE_CLI, `${npm}\\claude.cmd`, { ...scriptsOnly, electron: true })).toEqual({
      kind: 'node',
      command: process.execPath,
      entry: `${npm}\\node_modules\\@anthropic-ai\\claude-code\\cli.js`,
      env: { ELECTRON_RUN_AS_NODE: '1' },
    });
  });

  describe('Claude Code, whose package holds a program and no script', () => {
    const claude = (file: string, shims: Readonly<Record<string, string>>, exe: string, arch = 'x64', links: Readonly<Record<string, string>> = {}) =>
      agentCliTargetAt(CLAUDE_CLI, file, { ...win, arch, read: (name) => shims[name] ?? '', realpath: (name) => links[name] ?? name, exists: (name) => name === exe });

    it.each(['x64', 'arm64'])('is started by the program npm put inside it for %s', (arch) => {
      const exe = `${npm}\\node_modules\\@anthropic-ai\\claude-code\\node_modules\\@anthropic-ai\\claude-code-win32-${arch}\\claude.exe`;
      const shims = { [`${npm}\\claude.cmd`]: '"%dp0%\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe"   %*' };

      expect(claude(`${npm}\\claude.cmd`, shims, exe, arch)).toEqual({ kind: 'direct', command: exe });
    });

    it('is started by the one its install script put in place, where that is all there is', () => {
      const exe = `${npm}\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe`;

      expect(claude(`${npm}\\claude.cmd`, {}, exe)).toEqual({ kind: 'direct', command: exe });
    });

    it('is found behind both start scripts of yarn', () => {
      const yarn = 'C:\\Users\\ada\\AppData\\Local\\Yarn';
      const modules = `${yarn}\\Data\\global\\node_modules`;
      const shims = {
        [`${yarn}\\bin\\claude.cmd`]: '@"%~dp0\\..\\Data\\global\\node_modules\\.bin\\claude.cmd"   %*',
        [`${modules}\\.bin\\claude.cmd`]: '@"%~dp0\\..\\@anthropic-ai\\claude-code\\bin\\claude.exe"   %*',
      };
      const exe = `${modules}\\@anthropic-ai\\claude-code-win32-x64\\claude.exe`;

      for (const file of Object.keys(shims)) expect(claude(file, shims, exe)).toEqual({ kind: 'direct', command: exe });
    });

    it('is found beside the package in the store of pnpm', () => {
      const pnpm = 'D:\\pnpm';
      const linked = `${pnpm}\\global\\5\\node_modules\\@anthropic-ai\\claude-code`;
      const store = `${pnpm}\\global\\5\\.pnpm\\@anthropic-ai+claude-code@2.1.350\\node_modules\\@anthropic-ai`;
      const shims = { [`${pnpm}\\claude.cmd`]: '@"%~dp0\\global\\5\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe" %*' };
      const exe = `${store}\\claude-code-win32-x64\\claude.exe`;

      expect(claude(`${pnpm}\\claude.cmd`, shims, exe, 'x64', { [linked]: `${store}\\claude-code` })).toEqual({ kind: 'direct', command: exe });
    });

    it('is never another copy, in a folder above, whose version Moxxy did not read', () => {
      const script = `${npm}\\node_modules\\@anthropic-ai\\claude-code\\cli.js`;
      const files = [script, 'C:\\Users\\ada\\node_modules\\@anthropic-ai\\claude-code-win32-x64\\claude.exe', 'C:\\node_modules\\@anthropic-ai\\claude-code-win32-x64\\claude.exe'];

      expect(agentCliTargetAt(CLAUDE_CLI, `${npm}\\claude.cmd`, { ...win, arch: 'x64', realpath: (name) => name, exists: (name) => files.includes(name) })).toMatchObject({ kind: 'node', entry: script });
    });
  });

  it("runs the program behind OpenCode 1's npm shim as it is", () => {
    const exe = `${npm}\\node_modules\\opencode-ai\\bin\\opencode.exe`;
    expect(agentCliTargetAt(OPENCODE_CLI, `${npm}\\opencode.cmd`, { ...win, exists: (file) => file === exe })).toEqual({
      kind: 'direct',
      command: `${npm}\\node_modules\\opencode-ai\\bin\\opencode.exe`,
    });
  });

  it('runs the program behind the npm shim of OpenCode 2, published as @opencode/cli', () => {
    const exe = `${npm}\\node_modules\\@opencode\\cli\\bin\\opencode.exe`;
    expect(agentCliTargetAt(OPENCODE_CLI, `${npm}\\opencode.cmd`, { ...win, exists: (file) => file === exe })).toEqual({
      kind: 'direct',
      command: exe,
    });
  });

  it('runs a native program as it is, and any CLI outside Windows', () => {
    expect(agentCliTargetAt(CODEX_CLI, 'C:\\Tools\\codex.exe', win)).toEqual({ kind: 'direct', command: 'C:\\Tools\\codex.exe' });
    expect(agentCliTargetAt(CODEX_CLI, '/usr/local/bin/codex', { platform: 'darwin' })).toEqual({ kind: 'direct', command: '/usr/local/bin/codex' });
  });

  it('refuses a shim whose program is gone, and a file Windows cannot run', () => {
    expect(() => agentCliTargetAt(CODEX_CLI, `${npm}\\codex.cmd`, { ...win, exists: () => false })).toThrow(/Cannot find .*codex\.js.*reinstall Codex/);
    expect(() => agentCliTargetAt(CODEX_CLI, `${npm}\\codex`, win)).toThrow(/Cannot run Codex from/);
  });
});

describe('checking a CLI', () => {
  const at = (latest: string | null) => checkAgentCli(CODEX_CLI, { home, pathEnv: '' }, { latest: async () => latest, now: () => 42 });

  it('says it is missing when it is not installed', async () => {
    newHome();
    expect(await at('0.162.1')).toEqual({ state: 'missing', command: 'codex', installed: null, latest: '0.162.1', minimum: '0.155.1', checkedAt: 42 });
  });

  it('goes on when the system cannot start the file at all, so that an update can put it right', async () => {
    newHome();
    const file = path.join(home!, 'bin', process.platform === 'win32' ? 'codex.exe' : 'codex');
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, 'not a program', { mode: 0o755 });

    expect(await checkAgentCli(CODEX_CLI, { home, pathEnv: path.dirname(file) }, { latest: noRegistry })).toMatchObject({ state: 'unknown', installed: null, repair: 'by-hand', manualUpdate: expect.stringContaining('install Codex from Moxxy') });
  });

  it('says that an agent where its installer puts it does not start, and that an install puts it right', async () => {
    newHome();
    broken(CODEX_CLI, '.local/bin/codex');

    expect(await at('0.162.1')).toMatchObject({ state: 'unknown', installed: null, repair: 'install' });
  });

  it.skipIf(process.platform === 'win32')('leaves an agent to the person when only the agent itself could update it, and it does not start', async () => {
    const npm = path.join(newHome(), 'npm');
    const folder = path.join(npm, 'lib', 'node_modules', 'opencode-ai');
    mkdirSync(path.join(npm, 'bin'), { recursive: true });
    mkdirSync(folder, { recursive: true });
    writeFileSync(path.join(folder, 'package.json'), JSON.stringify({ name: 'opencode-ai' }));
    writeFileSync(path.join(folder, 'opencode'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    symlinkSync('../lib/node_modules/opencode-ai/opencode', path.join(npm, 'bin', 'opencode'));

    expect(await checkAgentCli(OPENCODE_CLI, { home, pathEnv: path.join(npm, 'bin') }, { latest: noRegistry })).toMatchObject({
      state: 'unknown',
      origin: 'npm',
      repair: 'by-hand',
      manualUpdate: 'remove it, then install OpenCode from Moxxy',
    });

    const file = path.join(npm, 'bin', 'opencode');
    expect(await runAgentCliAction(OPENCODE_CLI, 'update', { home, pathEnv: path.dirname(file), latest: noRegistry, cacheFile: path.join(home!, 'latest.json'), versionRetryMs: 1 })).toMatchObject({
      ok: false,
      message: `OpenCode at ${file} still does not start. Remove that copy, then install OpenCode from Moxxy.`,
    });
  });

  it('calls an agent that runs and does not say its version unreadable, not broken', async () => {
    newHome();
    cli(CODEX_CLI, '.local/bin/codex', '');

    const report = await at('0.162.1');

    expect(report).toMatchObject({ state: 'unknown', installed: null });
    expect(report.repair).toBeUndefined();
  });

  it('asks for an update below the oldest version Moxxy works with', async () => {
    cli(CODEX_CLI, '.local/bin/codex', 'codex-cli 0.150.0');
    expect(await at('0.162.1')).toMatchObject({ state: 'update-required', installed: '0.150.0' });
  });

  it('offers an update when the vendor published a newer one', async () => {
    cli(CODEX_CLI, '.local/bin/codex', 'codex-cli 0.155.1');
    expect(await at('0.162.1')).toMatchObject({ state: 'update-available', installed: '0.155.1', latest: '0.162.1' });
  });

  it('is current at the latest, and when the registry cannot be asked', async () => {
    cli(CODEX_CLI, '.local/bin/codex', 'codex-cli 0.162.1');
    expect(await at('0.162.1')).toMatchObject({ state: 'current' });
    expect(await at(null)).toMatchObject({ state: 'current', latest: null });
  });

  it('says who the agent is signed in as, when asked', async () => {
    cli(CODEX_CLI, '.local/bin/codex', 'codex-cli 0.162.1');
    const signedIn = async () => ({ signedIn: true, account: 'ChatGPT' });
    const signedOut = async () => ({ signedIn: false });

    expect(await checkAgentCli(CODEX_CLI, { home, pathEnv: '' }, { latest: async () => null, signIn: signedIn })).toMatchObject({
      state: 'current',
      signedIn: true,
      account: 'ChatGPT',
    });
    expect(await checkAgentCli(CODEX_CLI, { home, pathEnv: '' }, { latest: async () => null, signIn: signedOut })).toMatchObject({
      signedIn: false,
      account: null,
    });
  });

  it('does not ask a missing CLI who it is signed in as', async () => {
    newHome();
    let asked = false;
    const report = await checkAgentCli(CODEX_CLI, { home, pathEnv: '' }, {
      latest: async () => null,
      signIn: async () => {
        asked = true;
        return { signedIn: true };
      },
    });

    expect(asked).toBe(false);
    expect(report).not.toHaveProperty('signedIn');
  });

  it.skipIf(process.platform === 'win32')('says which file it checked and where it came from', async () => {
    const cask = cli(CLAUDE_CLI, 'brew/Caskroom/claude-code/2.1.63/claude', '2.1.63 (Claude Code)');
    const file = linked('brew/bin/claude', cask);

    const report = await checkAgentCli(CLAUDE_CLI, { home, pathEnv: path.dirname(file) }, { latest: noRegistry });

    expect(report).toMatchObject({ state: 'update-required', installed: '2.1.63', path: file, origin: 'homebrew' });
  });

  it('cannot tell when the CLI prints no version', async () => {
    cli(CODEX_CLI, '.local/bin/codex', 'hello');
    expect(await at('0.162.1')).toMatchObject({ state: 'unknown', installed: null });
  });
});

describe("the vendor's latest version", () => {
  it('asks the registry at most once an hour, unless asked to look again', async () => {
    const cacheFile = path.join(newHome(), 'cache', 'agent-cli-latest.json');
    const asked: string[] = [];
    let now = 1_000;
    const opts = (refresh = false) => ({
      cacheFile,
      refresh,
      now: () => now,
      fetchLatest: async (pkg: string) => {
        asked.push(pkg);
        return '0.162.1';
      },
    });

    expect(await latestAgentVersion('@openai/codex', opts())).toBe('0.162.1');
    now += 59 * 60_000;
    expect(await latestAgentVersion('@openai/codex', opts())).toBe('0.162.1');
    expect(asked).toEqual(['@openai/codex']);
    now += 2 * 60_000;
    await latestAgentVersion('@openai/codex', opts());
    await latestAgentVersion('@openai/codex', opts(true));
    expect(asked).toHaveLength(3);
    expect(JSON.parse(readFileSync(cacheFile, 'utf8'))).toMatchObject({ '@openai/codex': { version: '0.162.1' } });
  });

  it('keeps every answer when several agents are asked at once', async () => {
    const cacheFile = path.join(newHome(), 'cache', 'agent-cli-latest.json');
    const slow = (version: string, ms: number) => async () => {
      await new Promise((resolve) => setTimeout(resolve, ms));
      return version;
    };

    await Promise.all([
      latestAgentVersion('@anthropic-ai/claude-code', { cacheFile, refresh: true, fetchLatest: slow('2.1.318', 30) }),
      latestAgentVersion('@openai/codex', { cacheFile, refresh: true, fetchLatest: slow('0.166.0', 10) }),
      latestAgentVersion('@opencode/cli', { cacheFile, refresh: true, fetchLatest: slow('2.2.5', 20) }),
    ]);

    expect(JSON.parse(readFileSync(cacheFile, 'utf8'))).toMatchObject({
      '@anthropic-ai/claude-code': { version: '2.1.318' },
      '@openai/codex': { version: '0.166.0' },
      '@opencode/cli': { version: '2.2.5' },
    });
  });

  it("waits for another process changing the file and keeps that process's answer", async () => {
    const cacheFile = path.join(newHome(), 'cache', 'agent-cli-latest.json');
    mkdirSync(path.dirname(cacheFile), { recursive: true });
    writeFileSync(cacheFile, JSON.stringify({ '@openai/codex': { version: '0.166.0', at: 1 } }));
    // Another runner holds the lock while it reads, changes and writes the file.
    writeFileSync(`${cacheFile}.lock`, '1');

    const asked = latestAgentVersion('@anthropic-ai/claude-code', { cacheFile, refresh: true, fetchLatest: async () => '2.1.318' });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(JSON.parse(readFileSync(cacheFile, 'utf8'))).not.toHaveProperty(['@anthropic-ai/claude-code']);

    writeFileSync(cacheFile, JSON.stringify({ '@openai/codex': { version: '0.166.0', at: 1 }, '@opencode/cli': { version: '2.2.5', at: 1 } }));
    rmSync(`${cacheFile}.lock`);
    await asked;

    expect(JSON.parse(readFileSync(cacheFile, 'utf8'))).toMatchObject({
      '@anthropic-ai/claude-code': { version: '2.1.318' },
      '@openai/codex': { version: '0.166.0' },
      '@opencode/cli': { version: '2.2.5' },
    });
  });

  it('keeps the last answer when the registry cannot be reached', async () => {
    const cacheFile = path.join(newHome(), 'cache', 'agent-cli-latest.json');
    await latestAgentVersion('opencode-ai', { cacheFile, now: () => 0, fetchLatest: async () => '1.19.0' });

    expect(await latestAgentVersion('opencode-ai', { cacheFile, refresh: true, now: () => 0, fetchLatest: noRegistry })).toBe('1.19.0');
    expect(await latestAgentVersion('opencode-ai', { cacheFile: path.join(home ?? '', 'none.json'), fetchLatest: noRegistry })).toBeNull();
  });
});

/** `link` pointing at `target`, both under the home, as installers and Homebrew leave them. */
function linked(link: string, target: string): string {
  const at = path.join(home ?? newHome(), ...link.split('/'));
  mkdirSync(path.dirname(at), { recursive: true });
  symlinkSync(target, at);
  return at;
}


describe('where a copy of a known agent came from', () => {
  it.skipIf(process.platform !== 'darwin')('keeps the native Claude update channel through the version link to claude.app', () => {
    const root = newHome();
    const versions = '.local/share/claude/versions';
    const contents = 'bundles/2.1.347@868551ef31b5.0c25410a/claude.app/Contents';
    const dir = path.join(root, versions, contents);
    mkdirSync(path.join(dir, 'MacOS'), { recursive: true });
    writeFileSync(path.join(dir, 'MacOS/claude'), '');
    writeFileSync(
      path.join(dir, 'Info.plist'),
      '<plist version="1.0"><dict><key>CFBundleIdentifier</key><string>com.anthropic.claude-code</string></dict></plist>',
    );
    const file = linked('.local/bin/claude', linked(`${versions}/2.1.347`, `${contents}/MacOS/claude`));

    const source = agentCliOrigin(CLAUDE_CLI, file, { home: root });

    expect(source.origin).toBe('installer');
    expect(agentVersionSource(CLAUDE_CLI, source, { home: root }).key).toBe('channel:claude');
    expect(agentCliUpdatePlan(CLAUDE_CLI, file, source)).toEqual({ kind: 'own' });
  });

  it.each([
    ['Claude Code', CLAUDE_CLI, ['--trust', '@anthropic-ai/claude-code@latest']],
    ['OpenCode', OPENCODE_CLI, ['--trust', '@opencode/cli@latest']],
    ['Codex', CODEX_CLI, ['@openai/codex@latest']],
  ])('has bun run the install script of %s only when it does not start without it', (_name, desc, args) => {
    expect(agentCliUpdatePlan(desc, '/home/kim/.bun/bin/agent', { origin: 'bun', toolFolders: { env: {} } })).toMatchObject({ kind: 'run', command: 'bun', args: ['add', '--global', ...args] });
  });

  it('reads the newest version of a Homebrew copy from Homebrew', () => {
    newHome();
    const cask = cli(CLAUDE_CLI, 'brew/Caskroom/claude-code/2.1.63/claude', '2.1.63 (Claude Code)');
    mkdirSync(path.join(home!, 'brew/bin'));
    writeFileSync(path.join(home!, 'brew/bin/brew'), '');

    expect(agentVersionSource(CLAUDE_CLI, agentCliOrigin(CLAUDE_CLI, cask, { home })).key).toBe('homebrew:cask:claude-code');
  });

  it('asks npm about OpenCode 2, published as @opencode/cli', () => {
    expect(OPENCODE_CLI.npmPackage).toBe('@opencode/cli');
  });
});

// Windows runs installers through PowerShell, which can take seconds to start on CI.
const INSTALL_TIMEOUT_MS = 30_000;

describe('installing and updating a CLI', () => {
  /** OpenCode whose program is a script: on Windows its own is an `.exe`, which no test can write. */
  const scripted = { entry: 'node_modules/opencode-ai/bin/opencode.cjs', runs: 'node' } as const;
  const fake = (installer: string): AgentCliDescriptor => ({
    ...OPENCODE_CLI,
    windowsShim: scripted,
    install: fakeInstaller(home ?? newHome(), installer),
  });

  /** A Node script line that puts an OpenCode where its installer does, from a copy made beforehand that starts wherever it lies. */
  const placesOpenCode = (): string => {
    const staged = path.join(home ?? newHome(), 'staged');
    writeFakeCli(path.join(staged, 'opencode'), "console.log('1.19.0');", { windowsEntry: scripted.entry });
    const target = path.join(home ?? newHome(), '.opencode', 'bin');
    return `require('fs').cpSync(${JSON.stringify(staged)}, ${JSON.stringify(target)}, { recursive: true });`;
  };

  it("runs the vendor's installer, reporting each line and how far it got", async () => {
    newHome();
    const lines: string[] = [];
    const progress: Array<number | null> = [];
    const script = [
      "process.stdout.write('Installing opencode\\n');",
      "process.stdout.write('\\x1b[0;2m####   40.0%\\r');",
      "process.stdout.write('######## 100.0%\\n');",
      placesOpenCode(),
      "console.log('Installed');",
    ].join('\n');

    const result = await runAgentCliAction(fake(script), 'install', {
      home,
      pathEnv: '',
      onLine: (line) => lines.push(line),
      onProgress: (fraction) => progress.push(fraction),
    });

    expect(result).toEqual({ ok: true, message: 'Installed' });
    expect(lines).toEqual(['Installing opencode', '####   40.0%', '######## 100.0%', 'Installed']);
    expect(progress).toEqual([0.4, 1]);
   }, INSTALL_TIMEOUT_MS);

  it('says so when Moxxy still finds a copy that does not start, and what to do with it', async () => {
    newHome();
    const file = broken(OPENCODE_CLI, 'first/opencode');

    const result = await runAgentCliAction(fake(`${placesOpenCode()} console.log('Installed');`), 'install', { home, pathEnv: path.dirname(file), versionRetryMs: 1 });

    expect(result).toEqual({
      ok: false,
      message: `OpenCode's installer finished, but the OpenCode Moxxy finds first, at ${file}, does not start. Remove that copy, then check again.`,
    });
   }, INSTALL_TIMEOUT_MS);

  it.skipIf(!posixShell)('reports a refused installer download with the curl diagnostic', async () => {
    const dir = newHome();
    writeFileSync(path.join(dir, '.curlrc'), 'unix-socket = "' + path.join(dir, 'offline.sock') + '"\n');
    const result = await runAgentCliAction({
      ...CODEX_CLI,
      installEnv: { ...CODEX_CLI.installEnv, CURL_HOME: dir, no_proxy: '*' },
    }, 'install', { home: dir, pathEnv: '', versionRetryMs: 0 });

    expect(result).toEqual({
      ok: false,
      message: "Couldn't download Codex. Check the internet connection and try again.",
      details: expect.stringMatching(/^curl: \(7\)/),
    });
  });

  it.skipIf(!posixShell)('only runs a complete installer, including on a retry after a truncated download', async () => {
    const dir = newHome();
    const target = path.join(dir, '.local', 'bin', 'codex');
    const script = 'mkdir -p "$HOME/.local/bin"\necho "#!/bin/sh" > "$HOME/.local/bin/codex"\nchmod +x "$HOME/.local/bin/codex"\n';
    let complete = false;
    const server = createServer((_request, response) => {
      response.writeHead(200, { 'Content-Length': Buffer.byteLength(script) + (complete ? 0 : 100), Connection: 'close' });
      response.end(script);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('Expected a local TCP port');
      const url = `http://127.0.0.1:${address.port}/install.sh`;
      const vendorUrl = 'https://chatgpt.com/codex/install.sh';
      expect(CODEX_CLI.install.posix).toContain(vendorUrl);
      const desc = {
        ...CODEX_CLI,
        install: { ...CODEX_CLI.install, posix: CODEX_CLI.install.posix.replace(vendorUrl, url) },
        installEnv: { ...CODEX_CLI.installEnv, HOME: dir, CURL_HOME: dir, no_proxy: '*' },
      };
      const options = { home: dir, pathEnv: '', versionRetryMs: 0 };
      const failed = await runAgentCliAction(desc, 'install', options);
      expect(existsSync(target)).toBe(false);
      expect(failed).toMatchObject({ ok: false, details: expect.stringMatching(/^curl: \(18\)/) });

      complete = true;
      expect((await runAgentCliAction(desc, 'install', options)).ok).toBe(true);
      expect(existsSync(target)).toBe(true);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('says in plain words that an install failed, with what to check for a failure it knows, and keeps the installer’s words apart', async () => {
    newHome();
    const result = await runAgentCliAction(fake("console.log('Downloading'); console.error('curl: (6) Could not resolve host'); process.exit(6);"), 'install', {
      home,
      pathEnv: '',
    });

    expect(result).toEqual({
      ok: false,
      message: "Couldn't download OpenCode. Check the internet connection and try again.",
      details: 'curl: (6) Could not resolve host',
    });
   }, INSTALL_TIMEOUT_MS);

  it("passes on the installer's own words, apart, for a failure it does not know", async () => {
    newHome();
    const result = await runAgentCliAction(fake("console.error('Unexpected token in manifest'); process.exit(3);"), 'install', {
      home,
      pathEnv: '',
    });

    expect(result).toEqual({
      ok: false,
      message: "OpenCode's installer stopped before it finished. Try again in a moment.",
      details: 'Unexpected token in manifest',
    });
   }, INSTALL_TIMEOUT_MS);

  it.each([
    {
      source: 'a missing command in Windows PowerShell',
      lines: [
        "npm : The term 'npm' is not recognized as the name of a cmdlet, function, script file, or operable program. Check the",
        'spelling of the name, or if a path was included, verify that the path is correct and try again.',
        'At line:1 char:1',
        '+ npm install -g @opencode/cli',
        '+ ~~~',
        '+ CategoryInfo          : ObjectNotFound: (npm:String) [], CommandNotFoundException',
        '+ FullyQualifiedErrorId : CommandNotFoundException',
      ],
      details: "The installer could not find the command 'npm'.",
    },
    {
      source: 'a wrapped PowerShell missing-command header',
      lines: [
        "npm : The term 'npm' is not",
        'recognized as the name of a cmdlet, function, script file, or operable program.',
        '+ CategoryInfo          : ObjectNotFound: (npm:String) [], CommandNotFoundException',
        '+ FullyQualifiedErrorId : CommandNotFoundException',
      ],
      details: "The installer could not find the command 'npm'.",
    },
    {
      source: 'an unfamiliar PowerShell error',
      lines: [
        'Expand-Archive : The archive has an invalid header.',
        'At line:2 char:1',
        '+ Expand-Archive agent.zip',
        '+ FullyQualifiedErrorId : InvalidData',
      ],
      details: 'Expand-Archive : The archive has an invalid header.',
    },
    {
      source: 'npm with a log-file footer',
      lines: ['npm error Invalid package manifest', 'npm error A complete log of this run can be found in: npm-debug.log'],
      details: 'npm error Invalid package manifest',
    },
  ])('shows one diagnostic from $source and keeps the transcript in the log', async ({ lines, details }) => {
    const logFile = path.join(newHome(), 'logs', 'agent-opencode.log');
    const script = `console.error(${JSON.stringify(lines.join('\r\n'))}); process.exitCode = 1;`;
    const result = await runAgentCliAction(fake(script), 'install', { home, pathEnv: '', logFile });

    expect(result.details).toBe(details);
    expect(result.ok).toBe(false);
    expect(readFileSync(logFile, 'utf8')).toContain(lines.join('\n'));
  }, INSTALL_TIMEOUT_MS);

  it('says so when the installer ended well but left no CLI on the computer', async () => {
    newHome();
    const result = await runAgentCliAction(fake("console.log('Installation complete!');"), 'install', {
      home,
      pathEnv: '',
      versionRetryMs: 0,
    });

    expect(result).toEqual({ ok: false, message: installLeftNothing(OPENCODE_CLI, process.platform) });
   }, INSTALL_TIMEOUT_MS);

  it('keeps what the installer printed and how it ended in a log file, replacing the last one', async () => {
    const log = path.join(newHome(), 'logs', 'agent-opencode.log');
    await runAgentCliAction(fake("console.log('first run');"), 'install', { home, pathEnv: '', versionRetryMs: 0, logFile: log });
    await runAgentCliAction(fake(`console.log('Downloading'); ${placesOpenCode()} console.log('Installed');`), 'install', {
      home,
      pathEnv: '',
      logFile: log,
    });

    const text = readFileSync(log, 'utf8');
    expect(text).toContain('install OpenCode');
    expect(text).toContain('Downloading\nInstalled\n');
    expect(text).toContain('Result: done — Installed');
    expect(text).not.toContain('first run');
   }, INSTALL_TIMEOUT_MS);

  it('keeps every line of a long install in the log while showing just the diagnostic', async () => {
    const logFile = path.join(newHome(), 'logs', 'agent-opencode.log');
    const script = "for (let i = 0; i < 2100; i++) console.log('step ' + i); console.log('Invalid archive'); process.exitCode = 1;";
    const result = await runAgentCliAction(fake(script), 'install', { home, pathEnv: '', logFile });

    expect(result.details).toBe('Invalid archive');
    const steps = readFileSync(logFile, 'utf8').split('\n').filter((line) => line.startsWith('step '));
    expect(steps).toEqual(Array.from({ length: 2100 }, (_, i) => `step ${i}`));
  }, INSTALL_TIMEOUT_MS);

  it('installs as before when the log file cannot be written', async () => {
    newHome();
    const blocker = path.join(home ?? newHome(), 'a-file');
    writeFileSync(blocker, '');

    const result = await runAgentCliAction(fake(`${placesOpenCode()} console.log('Installed');`), 'install', {
      home,
      pathEnv: '',
      logFile: path.join(blocker, 'logs', 'agent-opencode.log'),
    });

    expect(result).toEqual({ ok: true, message: 'Installed' });
   }, INSTALL_TIMEOUT_MS);

  it("updates through the agent's own command, wherever it was found", async () => {
    const updated = path.join(newHome(), 'updated');
    cli(CODEX_CLI, '.local/bin/codex', 'codex-cli 0.155.1', `if (args[0] === 'update') { console.log('Updated to 0.162.1'); require('fs').writeFileSync(${JSON.stringify(updated)}, ''); }`);

    const result = await runAgentCliAction(CODEX_CLI, 'update', { home, pathEnv: '' });

    expect(result).toEqual({ ok: true, message: 'Updated to 0.162.1' });
    expect(existsSync(updated)).toBe(true);
  });

  describe("the PATH an agent's own update runs with", () => {
    const saved = process.env.PATH;
    afterEach(() => {
      process.env.PATH = saved;
    });

    /** A Codex under the home whose `update` reports the first and last folder of its PATH. */
    function pathReportingCodex(relative: string): string {
      const report = [
        "const entry = Object.entries(process.env).find(([key]) => key.toUpperCase() === 'PATH');",
        "const dirs = (entry ? entry[1] : '').split(require('path').delimiter).filter(Boolean);",
        "console.log(`first=${dirs[0]} last=${dirs[dirs.length - 1]}`);",
      ].join('\n');
      return cli(CODEX_CLI, relative, 'codex-cli 0.163.0', `if (args[0] === 'update') { ${report} }`);
    }

    it("puts the host's own folders last, so the agent's updater finds the npm that installed the agent, not the host's", async () => {
      const hostNode = path.join(newHome(), 'host-node');
      mkdirSync(hostNode, { recursive: true });
      pathReportingCodex('.local/bin/codex');
      process.env.PATH = [hostNode, saved].join(path.delimiter);

      const result = await runAgentCliAction(CODEX_CLI, 'update', { home, pathEnv: '', hostPathDirs: [hostNode] });

      expect(result.ok).toBe(true);
      expect(result.message).not.toContain(`first=${hostNode} `);
      expect(result.message).toContain(`last=${hostNode}`);
    });

    it("keeps them first for an agent installed in one of them, whose npm that is", async () => {
      const hostNode = path.join(newHome(), '.local', 'bin');
      pathReportingCodex('.local/bin/codex');
      process.env.PATH = [hostNode, saved].join(path.delimiter);

      const result = await runAgentCliAction(CODEX_CLI, 'update', { home, pathEnv: hostNode, hostPathDirs: [hostNode] });

      expect(result.ok).toBe(true);
      expect(result.message).toContain(`first=${hostNode} `);
    });
  });

  describe('the PATH it computes on each system', () => {
    it('moves the host folders last on macOS and Linux, and leaves a PATH without them alone', () => {
      const env = { PATH: '/app/node/bin:/opt/homebrew/bin:/usr/bin' };
      expect(updaterEnv('/opt/homebrew/bin/opencode', ['/app/node/bin'], env, 'darwin')).toEqual({ PATH: '/opt/homebrew/bin:/usr/bin:/app/node/bin' });
      expect(updaterEnv('/usr/local/bin/codex', ['/app/node/bin'], { PATH: '/usr/bin' }, 'linux')).toEqual({});
      expect(updaterEnv('/app/node/bin/codex', ['/app/node/bin'], env, 'linux')).toEqual({});
    });

    it("keeps Windows' own name for the variable and compares folders as Windows does", () => {
      const env = { Path: 'C:\\Moxxy\\node;C:\\Users\\me\\AppData\\Roaming\\npm;C:\\Program Files\\nodejs' };
      expect(updaterEnv('C:\\Users\\me\\AppData\\Roaming\\npm\\opencode.cmd', ['c:\\moxxy\\NODE'], env, 'win32')).toEqual({
        Path: 'C:\\Users\\me\\AppData\\Roaming\\npm;C:\\Program Files\\nodejs;C:\\Moxxy\\node',
      });
      expect(updaterEnv('C:\\Moxxy\\node\\codex.cmd', ['C:\\Moxxy\\node'], env, 'win32')).toEqual({});
    });
  });

  describe.skipIf(process.platform === 'win32')('a copy that did not come from the vendor’s installer', () => {
    /** A Homebrew cask of Claude under the home, and the file its `brew` writes its arguments to. */
    function brewClaude(withBrew: boolean): { readonly ran: string; readonly updated: string } {
      const ran = path.join(newHome(), 'brew-ran');
      const updated = path.join(home!, 'claude-updated');
      const cask = cli(CLAUDE_CLI, 'brew/Caskroom/claude-code/2.1.63/claude', '2.1.63 (Claude Code)', `if (args[0] === 'update') { console.log('Updated'); require('fs').writeFileSync(${JSON.stringify(updated)}, ''); }`);
      linked('brew/bin/claude', cask);
      if (withBrew) {
        writeFakeCli(path.join(home!, 'brew', 'bin', 'brew'), `require('fs').writeFileSync(${JSON.stringify(ran)}, args.join(' ')); console.log('Upgraded claude-code');`);
      }
      return { ran, updated };
    }

    it('updates a Homebrew copy with the Homebrew it belongs to', async () => {
      const { ran, updated } = brewClaude(true);

      const result = await runAgentCliAction(CLAUDE_CLI, 'update', { home, pathEnv: path.join(home!, 'brew', 'bin') });

      expect(result).toEqual({ ok: true, message: 'Upgraded claude-code' });
      expect(readFileSync(ran, 'utf8')).toBe('upgrade --cask claude-code');
      expect(existsSync(updated)).toBe(false);
    });

    it("runs a package tool from the copy's folder, so a project the app started in cannot pick its version", async () => {
      newHome();
      const bin = path.join(home!, '.bun', 'bin');
      const ranIn = path.join(home!, 'bun-cwd');
      linked('.bun/bin/codex', cli(CODEX_CLI, '.bun/install/global/node_modules/@openai/codex/bin/codex.js', 'codex-cli 0.160.0'));
      writeFakeCli(path.join(bin, 'bun'), `require('fs').writeFileSync(${JSON.stringify(ranIn)}, process.cwd()); console.log('installed');`);

      const result = await runAgentCliAction(CODEX_CLI, 'update', { home, pathEnv: bin });

      expect(result).toMatchObject({ ok: true });
      expect(realpathSync(readFileSync(ranIn, 'utf8'))).toBe(realpathSync(bin));
    });

    it('runs yarn above the packages it rewrites: Windows keeps the folder a program works in', async () => {
      newHome();
      const packages = path.join(home!, '.config', 'yarn', 'global');
      const ranIn = path.join(home!, 'yarn-cwd');
      const command = linked(
        '.config/yarn/global/node_modules/.bin/codex',
        cli(CODEX_CLI, '.config/yarn/global/node_modules/@openai/codex/bin/codex.js', 'codex-cli 0.160.0'),
      );
      linked(process.platform === 'win32' ? 'AppData/Local/Yarn/bin/codex' : '.yarn/bin/codex', command);
      writeFakeCli(path.join(home!, 'tools', 'yarn'), `require('fs').writeFileSync(${JSON.stringify(ranIn)}, process.cwd()); console.log('installed');`);

      const result = await runAgentCliAction(CODEX_CLI, 'update', { home, pathEnv: [path.dirname(command), path.join(home!, 'tools')].join(path.delimiter) });

      expect(result).toMatchObject({ ok: true });
      expect(realpathSync(readFileSync(ranIn, 'utf8'))).toBe(realpathSync(packages));
    });

    it('checks the version after Homebrew too', async () => {
      brewClaude(true);

      const result = await runAgentCliAction(CLAUDE_CLI, 'update', {
        home,
        pathEnv: path.join(home!, 'brew', 'bin'),
        cacheFile: path.join(home!, 'latest.json'),
      });

      expect(result).toMatchObject({ ok: true, outcome: 'unchanged' });
    });

    it.each([0, 1])('says the copy is gone when Homebrew removed it and ended with %i, whatever other copy stands behind it', async (code) => {
      brewClaude(false);
      const bin = path.join(home!, 'brew', 'bin');
      writeFakeCli(path.join(bin, 'brew'), `require('fs').rmSync(${JSON.stringify(path.join(bin, 'claude'))}); console.log('Removed'); process.exit(${code});`);
      const other = cli(CLAUDE_CLI, 'other/claude', '2.1.400');

      const result = await runAgentCliAction(CLAUDE_CLI, 'update', { home, pathEnv: [bin, path.dirname(other)].join(path.delimiter), cacheFile: path.join(home!, 'latest.json'), versionRetryMs: 1 });

      expect(result).toMatchObject({ ok: false, outcome: 'gone' });
    });

    it('runs nothing when that Homebrew is not there: the own update of the agent would leave a second copy', async () => {
      const { updated } = brewClaude(false);

      const result = await runAgentCliAction(CLAUDE_CLI, 'update', { home, pathEnv: path.join(home!, 'brew', 'bin') });

      expect(result).toMatchObject({ ok: false, message: expect.stringContaining('update it with Homebrew') });
      expect(existsSync(updated)).toBe(false);
    });

    it('runs nothing for a copy inside an app, which updates with that app', async () => {
      const updated = path.join(newHome(), 'updated');
      const inside = cli(CODEX_CLI, 'Apps/ChatGPT.app/Contents/Resources/codex-cli/bin/codex', 'codex-cli 0.150.0', `require('fs').writeFileSync(${JSON.stringify(updated)}, '');`);

      const result = await runAgentCliAction(CODEX_CLI, 'update', { home, platform: 'darwin', pathEnv: path.dirname(inside) });

      expect(result.ok).toBe(false);
      expect(result.message).toContain(`Moxxy cannot update the Codex at ${inside}: it is part of the app ChatGPT, which updates it`);
      expect(existsSync(updated)).toBe(false);
    });
  });

  describe('an OpenCode a major release behind', () => {
    // This external CLI stand-in is a Node script on every OS. Native OpenCode
    // .exe resolution is covered separately in "running a CLI found on Windows".
    const testCli: AgentCliDescriptor = {
      ...OPENCODE_CLI,
      windowsShim: { entry: 'node_modules/opencode-test/cli.cjs', runs: 'node' },
    };
    // OpenCode 1's `upgrade` stays on 1 ("skipped: 1.19.4 is already installed");
    // `upgrade --major` swaps the install for OpenCode 2 the way it was installed.
    const opencode = (version: string) =>
      cli(
        testCli,
        '.opencode/bin/opencode',
        version,
        "if (args.join(' ') === 'upgrade --major') console.log('OpenCode 2 installed'); else console.log(`opencode upgrade skipped: ${args.join(' ')}`);",
      );

    it('moves to the next major release with OpenCode own command for it', async () => {
      newHome();
      opencode('1.19.4');

      const result = await runAgentCliAction(testCli, 'update', { home, pathEnv: '', latest: async () => '2.1.4' });

      expect(result).toEqual({ ok: true, message: 'OpenCode 2 installed' });
    });

    it('updates within its major release as before', async () => {
      newHome();
      opencode('2.0.28');

      const result = await runAgentCliAction(testCli, 'update', { home, pathEnv: '', latest: async () => '2.1.4' });

      expect(result).toEqual({ ok: true, message: 'opencode upgrade skipped: upgrade' });
    });

    it('updates as before when the latest release cannot be read', async () => {
      newHome();
      opencode('1.19.4');

      const result = await runAgentCliAction(testCli, 'update', { home, pathEnv: '', latest: noRegistry });

      expect(result).toEqual({ ok: true, message: 'opencode upgrade skipped: upgrade' });
    });
  });

  it('cannot update what is not installed', async () => {
    newHome();
    expect(await runAgentCliAction(CODEX_CLI, 'update', { home, pathEnv: '' })).toEqual({
      ok: false,
      message: 'Codex is not installed.',
    });
  });

  it('stops when told to', async () => {
    newHome();
    const stop = new AbortController();
    const running = runAgentCliAction(fake("console.log('started'); setTimeout(() => {}, 30_000);"), 'install', {
      home,
      signal: stop.signal,
      onLine: () => stop.abort(),
    });

    expect(await running).toEqual({ ok: false, message: 'Stopped.' });
   }, INSTALL_TIMEOUT_MS);
});

describe('what to check after a failed install', () => {
  it.each([
    ['curl: (6) Could not resolve host: claude.ai', 'Check the internet connection and try again.'],
    ['npm error network request to https://registry.npmjs.org/@opencode%2fcli failed, reason: getaddrinfo ENOTFOUND registry.npmjs.org', 'Check the internet connection and try again.'],
    ["Invoke-RestMethod : The remote name could not be resolved: 'claude.ai'", 'Check the internet connection and try again.'],
    ['npm error code ETIMEDOUT', 'Check the internet connection and try again.'],
    ['The request was aborted: Could not create SSL/TLS secure channel.', "Check the computer's date and time. A school or work network can also block the download."],
    ['npm error code UNABLE_TO_GET_ISSUER_CERT_LOCALLY', "Check the computer's date and time. A school or work network can also block the download."],
    ['npm error request to https://registry.npmjs.org/ failed, reason: unable to get local issuer certificate', "Check the computer's date and time. A school or work network can also block the download."],
    ['npm error code ENOSPC', 'Free some disk space and try again.'],
    ['There is not enough space on the disk.', 'Free some disk space and try again.'],
    ['npm error code EPERM', "This account may not be allowed to install programs here. Ask the computer's administrator."],
    ["Access to the path 'C:\\Users\\pupil\\.local\\bin\\claude.exe' is denied.", "This account may not be allowed to install programs here. Ask the computer's administrator."],
  ])('knows %s', (line, hint) => {
    expect(installFailureHint(['Installing…', line, 'npm error A complete log of this run can be found in: C:\\logs\\x.log'])).toBe(hint);
  });

  it('adds nothing for a failure it does not know', () => {
    expect(installFailureHint(['Unexpected token in manifest', 'It ended with exit code 3.'])).toBeNull();
  });

  it('names the antivirus history where Windows keeps it', () => {
    expect(installLeftNothing(CLAUDE_CLI, 'win32')).toBe(
      "Claude Code's installer finished, but Claude Code is not on this computer afterwards. Antivirus software sometimes removes a program it has just installed: look in Windows Security → Protection history, allow Claude Code, and try again.",
    );
    expect(installLeftNothing(CLAUDE_CLI, 'darwin')).toBe(
      "Claude Code's installer finished, but Claude Code is not on this computer afterwards. Antivirus software sometimes removes a program it has just installed: look in its history, allow Claude Code, and try again.",
    );
  });
});

describe('the source of the newest version an install can get', () => {
  it('keeps stable and latest separate when Claude changes channel before the cache expires', () => {
    const root = newHome();
    const settings = path.join(root, '.claude/settings.json');
    mkdirSync(path.dirname(settings));
    const source = () => agentVersionSource(CLAUDE_CLI, { origin: 'installer' }, { home: root });
    const latest = source();
    writeFileSync(settings, JSON.stringify({ autoUpdatesChannel: 'stable' }));
    expect(source().key).not.toBe(latest.key);
    writeFileSync(settings, JSON.stringify({ autoUpdatesChannel: 'latest' }));
    expect(source().key).toBe(latest.key);
  });

  const answer = (body: string): typeof fetch => (async () => new Response(body)) as typeof fetch;

  it("asks Anthropic's channel for a copy from its installer, not npm", async () => {
    newHome();
    const urls: string[] = [];
    const fetchImpl = (async (url: string) => {
      urls.push(url);
      return new Response('2.1.314\n');
    }) as typeof fetch;

    const source = agentVersionSource(CLAUDE_CLI, { origin: 'installer' }, { home, fetchImpl });

    expect(await source.fetch()).toBe('2.1.314');
    expect(urls).toEqual(['https://downloads.claude.ai/claude-code-releases/latest']);
  });

  it('follows the channel the person set in Claude', async () => {
    newHome();
    mkdirSync(path.join(home!, '.claude'));
    writeFileSync(path.join(home!, '.claude', 'settings.json'), '{"autoUpdatesChannel":"stable"}');
    const urls: string[] = [];
    const fetchImpl = (async (url: string) => {
      urls.push(url);
      return new Response('2.1.308');
    }) as typeof fetch;

    await agentVersionSource(CLAUDE_CLI, { origin: 'installer' }, { home, fetchImpl }).fetch();

    expect(urls).toEqual(['https://downloads.claude.ai/claude-code-releases/stable']);
  });

  it('asks Homebrew for a Homebrew copy', async () => {
    const homebrew = { prefix: '/opt/homebrew', name: 'claude-code', cask: true };

    const source = agentVersionSource(CLAUDE_CLI, { origin: 'homebrew', homebrew }, { fetchImpl: answer('{"version":"2.1.308"}') });

    expect(await source.fetch()).toBe('2.1.308');
  });

  it('asks winget for a winget copy, in any language', async () => {
    const asked: string[] = [];
    const run = async (command: string) => {
      asked.push(command);
      return 'Znaleziono Anthropic Claude Code [Anthropic.ClaudeCode]\nWersja: 2.1.302\nWydawca: Anthropic\n';
    };

    const source = agentVersionSource(CLAUDE_CLI, { origin: 'winget', winget: { id: 'Anthropic.ClaudeCode' } }, { run });

    expect(await source.fetch()).toBe('2.1.302');
    expect(asked).toEqual([expect.stringMatching(/\\Microsoft\\WindowsApps\\winget\.exe$/)]);
  });

  it('keeps npm for an npm copy', () => {
    expect(agentVersionSource(CLAUDE_CLI, { origin: 'npm' }).key).toBe('@anthropic-ai/claude-code');
  });

  // winget's own translations (Localization/Resources); it has none for Polish and prints English there.
  it.each(['Version:', 'Versión:', 'Version :', 'Versione:', 'バージョン:', '버전:', 'Versão:', 'Версия:', '版本:'])(
    'reads the version winget shows after %s',
    async (label) => {
      const run = async () => `Found Claude Code [Anthropic.ClaudeCode]\r\n${label} 2.1.300\r\nPublisher: Anthropic\r\n`;

      const source = agentVersionSource(CLAUDE_CLI, { origin: 'winget', winget: { id: 'Anthropic.ClaudeCode' } }, { run });

      expect(await source.fetch()).toBe('2.1.300');
    },
  );

  it('offers no update the source does not have', async () => {
    newHome();
    cli(CLAUDE_CLI, '.local/bin/claude', '2.1.314');
    const cacheFile = path.join(home!, 'latest.json');
    const fetchImpl = answer('2.1.314');

    const report = await checkAgentCli(CLAUDE_CLI, { home, pathEnv: '', refresh: true, cacheFile, fetchImpl });

    expect(report).toMatchObject({ state: 'current', latest: '2.1.314' });
  });

  it('stops offering a version an update could not bring', async () => {
    newHome();
    const file = cli(CODEX_CLI, '.local/bin/codex', '0.166.0', "console.log('Already up to date')");
    const cacheFile = path.join(home!, 'latest.json');
    const fetchImpl = (async () => Response.json({ version: '0.167.0' })) as typeof fetch;
    const search = { home, pathEnv: path.dirname(file), cacheFile, fetchImpl };
    expect(await checkAgentCli(CODEX_CLI, { ...search, refresh: true })).toMatchObject({ state: 'update-available' });

    await runAgentCliAction(CODEX_CLI, 'update', search);

    expect(await checkAgentCli(CODEX_CLI, { ...search, refresh: true })).toMatchObject({ state: 'current' });
  });

  /** A copy that answers `--version` from `versions`, one a read; the last one repeats, and null is no answer. */
  function answering(versions: ReadonlyArray<string | null>, script = "console.log('Done')"): string {
    const reads = path.join(home ?? newHome(), 'reads');
    return writeFakeCli(
      path.join(home!, '.local', 'bin', 'codex'),
      `const fs = require('fs'), count = ${JSON.stringify(reads)}, versions = ${JSON.stringify(versions)};
if (args[0] === '--version') {
  const read = fs.existsSync(count) ? Number(fs.readFileSync(count, 'utf8')) : 0;
  fs.writeFileSync(count, String(read + 1));
  const version = versions[Math.min(read, versions.length - 1)];
  if (version === null) process.exit(1);
  console.log(version);
  process.exit(0);
}
${script}`,
      { windowsEntry: CODEX_CLI.windowsShim.entry, standalone: true },
    );
  }
  const searchFor = (file: string) => ({ home, pathEnv: path.dirname(file), cacheFile: path.join(home!, 'latest.json'), versionRetryMs: 1 });

  it('names a version that moved as updated', async () => {
    const file = answering(['0.166.0', '0.167.0']);

    expect(await runAgentCliAction(CODEX_CLI, 'update', searchFor(file))).toEqual({ ok: true, outcome: 'updated', message: 'Done' });
  });

  it('calls an update that left the version alone unchanged, not failed: it may show after a restart', async () => {
    const file = answering(['0.166.0']);

    expect(await runAgentCliAction(CODEX_CLI, 'update', searchFor(file))).toEqual({
      ok: true,
      outcome: 'unchanged',
      message: 'Codex is still 0.166.0. A new version may show after a restart.',
    });
  });

  it('gives a fresh copy another try when its first start is slow, as a scanner can make it', async () => {
    const file = answering(['0.166.0', null, '0.167.0']);

    expect(await runAgentCliAction(CODEX_CLI, 'update', searchFor(file))).toMatchObject({ ok: true, outcome: 'updated' });
  });

  it('does not call a copy gone when it runs and only stays silent', async () => {
    const file = answering(['0.166.0', '']);

    expect(await runAgentCliAction(CODEX_CLI, 'update', searchFor(file))).toEqual({
      ok: true,
      outcome: 'unverified',
      message: 'The update ended, but Codex did not say its version. It may need a restart.',
    });
  });

  it('says an update that exited cleanly but left a copy that no longer starts failed', async () => {
    const file = answering(['0.166.0', null]);

    expect(await runAgentCliAction(CODEX_CLI, 'update', searchFor(file))).toEqual({
      ok: false,
      outcome: 'gone',
      message: 'Codex no longer runs after the update; install it again.',
    });
  });

  it('says an update that exited cleanly but took the copy with it failed', async () => {
    newHome();
    const base = path.join(home!, '.local', 'bin', 'codex');
    const shim = process.platform === 'win32' ? `${base}.cmd` : base;
    const file = answering(['0.166.0'], `fs.rmSync(${JSON.stringify(shim)}); fs.rmSync(process.argv[1]); console.log('Done');`);

    expect(await runAgentCliAction(CODEX_CLI, 'update', searchFor(file))).toEqual({
      ok: false,
      outcome: 'gone',
      message: 'Codex no longer runs after the update; install it again.',
    });
  });

  it('does not call an older copy in another place the update of the one it took with it', async () => {
    newHome();
    const base = path.join(home!, '.local', 'bin', 'codex');
    const shim = process.platform === 'win32' ? `${base}.cmd` : base;
    const file = answering(['0.166.0'], `fs.rmSync(${JSON.stringify(shim)}); fs.rmSync(process.argv[1]); console.log('Done');`);
    const other = cli(CODEX_CLI, 'other/codex', '0.160.0');

    expect(await runAgentCliAction(CODEX_CLI, 'update', { ...searchFor(file), pathEnv: [path.dirname(file), path.dirname(other)].join(path.delimiter) })).toEqual({
      ok: false,
      outcome: 'gone',
      message: `Codex at ${shim} is gone after the update, and Moxxy finds only the older 0.160.0 at ${other}. Install it again.`,
    });
  });

  it('says of a failed update that the old version still works', async () => {
    const file = answering(['0.166.0'], "console.log('no space left'); process.exit(1);");

    expect(await runAgentCliAction(CODEX_CLI, 'update', searchFor(file))).toEqual({
      ok: false,
      message: 'Codex 0.166.0 still works. The update ended with: no space left',
    });
  });

  it('gives the reason of a failed update, not the place in the program where it happened', async () => {
    const file = answering(['0.166.0'], "console.error('EACCES: permission denied\\n    at mkdirSync (node:fs:1351:26)\\n    at node:internal/main/run_main_module:36:49'); process.exit(1);");

    expect(await runAgentCliAction(CODEX_CLI, 'update', searchFor(file))).toMatchObject({
      ok: false,
      message: 'Codex 0.166.0 still works. The update ended with: EACCES: permission denied',
    });
  });

  it.each([
    ['pnpm without a connection', ['ERR_PNPM_META_FETCH_FAILED  GET https://registry.example/codex: connect ECONNREFUSED', '', 'This error happened while installing a direct dependency of /pnpm/global/5'], 'ERR_PNPM_META_FETCH_FAILED  GET https://registry.example/codex: connect ECONNREFUSED'],
    ['pnpm without the right to write', ['[ERROR] The CLI has no write access to the global bin directory at /pnpm/bin', 'For help, run: pnpm help add'], '[ERROR] The CLI has no write access to the global bin directory at /pnpm/bin'],
    ['a Node program that crashed', ['node:fs:1351', '    return binding.mkdir(', "Error: EACCES: permission denied, mkdir '/x'", '    at Object.mkdirSync (node:fs:1351:26) {', '  errno: -13,', '}', '', 'Node.js v24.21.0'], "Error: EACCES: permission denied, mkdir '/x'"],
  ])('gives the reason under which %s writes more', async (_what, lines, reason) => {
    const file = answering(['0.166.0'], `console.error(${JSON.stringify(lines.join('\n'))}); process.exit(1);`);

    expect(await runAgentCliAction(CODEX_CLI, 'update', searchFor(file))).toMatchObject({
      ok: false,
      message: `Codex 0.166.0 still works. The update ended with: ${reason}`,
    });
  });

  it('does not take another copy for the one a failed update removed', async () => {
    newHome();
    const base = path.join(home!, '.local', 'bin', 'codex');
    const shim = process.platform === 'win32' ? `${base}.cmd` : base;
    const file = answering(['0.166.0'], `fs.rmSync(${JSON.stringify(shim)}); console.log('could not link'); process.exit(1);`);
    const other = cli(CODEX_CLI, 'other/codex', '0.170.0');

    expect(await runAgentCliAction(CODEX_CLI, 'update', { ...searchFor(file), pathEnv: [path.dirname(file), path.dirname(other)].join(path.delimiter) })).toEqual({
      ok: false,
      outcome: 'gone',
      message: 'Codex no longer runs after the update; install it again.',
      details: 'could not link',
    });
  });

  it.skipIf(process.platform === 'win32')('says the same of a file the system cannot start at all', async () => {
    const file = path.join(newHome(), '.local', 'bin', 'codex');
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, 'not a program', { mode: 0o755 });

    expect(await runAgentCliAction(CODEX_CLI, 'update', searchFor(file))).toMatchObject({
      ok: false,
      outcome: 'gone',
      message: `Codex at ${file} does not start; install it again.`,
    });
  });

  it('says to install an agent again when it does not start and so cannot update itself', async () => {
    const file = answering([null], 'process.exit(1);');

    expect(await runAgentCliAction(CODEX_CLI, 'update', searchFor(file))).toMatchObject({
      ok: false,
      outcome: 'gone',
      message: `Codex at ${findAgentCli(CODEX_CLI, searchFor(file))} does not start; install it again.`,
    });
  });

  it('calls an agent updated when its new version works, also when the updater ended with an error', async () => {
    const file = answering(['0.166.0', '0.167.0'], "console.log('could not clean up'); process.exit(1);");

    expect(await runAgentCliAction(CODEX_CLI, 'update', searchFor(file))).toEqual({
      ok: true,
      outcome: 'updated',
      message: 'Codex is 0.167.0 now, though the update ended with: could not clean up',
    });
  });

  it('says that a failed update left no agent that works, and shows how it ended', async () => {
    const file = answering(['0.166.0', null], "console.log('could not link'); process.exit(1);");

    expect(await runAgentCliAction(CODEX_CLI, 'update', searchFor(file))).toEqual({
      ok: false,
      outcome: 'gone',
      message: 'Codex no longer runs after the update; install it again.',
      details: 'could not link',
    });
  });
});

describe('a Windows shim that keeps the package elsewhere', () => {
  const win = { platform: 'win32' as const, arch: 'x64', electron: false };
  const local = 'C:\\Users\\k\\AppData\\Local';
  const scriptAt = (root: string): string => `${root}\\node_modules\\@openai\\codex\\bin\\codex.js`;
  const runs = (shims: Record<string, string>, script: string) =>
    agentCliTargetAt(CODEX_CLI, Object.keys(shims)[0]!, {
      ...win,
      exists: (file) => file === script,
      read: (file) => {
        const text = shims[file];
        if (text === undefined) throw new Error('no such file');
        return text;
      },
    });

  it('follows a pnpm shim into its store', () => {
    const root = `${local}\\pnpm\\global\\5\\.pnpm\\@openai+codex@0.160.1`;
    const shim = '"%~dp0\\node.exe"  "%~dp0\\global\\5\\.pnpm\\@openai+codex@0.160.1\\node_modules\\@openai\\codex\\bin\\codex.js" %*';
    expect(runs({ [`${local}\\pnpm\\codex.cmd`]: shim }, scriptAt(root))).toMatchObject({ kind: 'node', entry: scriptAt(root) });
  });

  it('follows a yarn shim through the shim it calls', () => {
    const root = `${local}\\Yarn\\Data\\global`;
    expect(
      runs(
        {
          [`${local}\\Yarn\\bin\\codex.cmd`]: '@"%~dp0\\..\\Data\\global\\node_modules\\.bin\\codex.cmd"   %*',
          [`${root}\\node_modules\\.bin\\codex.cmd`]: '"%_prog%"  "%dp0%\\..\\@openai\\codex\\bin\\codex.js" %*',
        },
        scriptAt(root),
      ),
    ).toMatchObject({ kind: 'node', entry: scriptAt(root) });
  });

  it('finds a Volta tool in its image, since the shim names no file', () => {
    const root = `${local}\\Volta\\tools\\image\\packages\\@openai\\codex`;
    expect(runs({ [`${local}\\Volta\\bin\\codex.cmd`]: '@echo off\r\nvolta run %~n0 %*\r\n' }, scriptAt(root))).toMatchObject({
      kind: 'node',
      entry: scriptAt(root),
    });
  });
});

describe('an OpenCode too old for --major', () => {
  it('takes the plain upgrade first', async () => {
    newHome();
    // OpenCode on Windows is a native program; this stand-in is a Node script, so it says so.
    const testCli: AgentCliDescriptor = {
      ...OPENCODE_CLI,
      windowsShim: { entry: 'node_modules/opencode-test/cli.cjs', runs: 'node' },
    };
    cli(testCli, '.opencode/bin/opencode', '1.18.34', "console.log(args.join(' '))");

    const result = await runAgentCliAction(testCli, 'update', { home, pathEnv: '', latest: async () => '2.2.5' });

    expect(result).toEqual({ ok: true, message: 'upgrade' });
  });
});

describe('an update that would wait forever', () => {
  // OpenCode on Windows is a native program; this stand-in is a Node script, so it says so.
  const testCli: AgentCliDescriptor = { ...OPENCODE_CLI, windowsShim: { entry: 'node_modules/opencode-test/cli.cjs', runs: 'node' } };

  it('stops at a question nobody can answer and says so', async () => {
    newHome();
    cli(testCli, '.opencode/bin/opencode', '2.2.5', "process.stdout.write('Install anyways? '); setTimeout(() => {}, 30_000);");

    const result = await runAgentCliAction(testCli, 'update', { home, pathEnv: '', latest: noRegistry });

    expect(result.ok).toBe(false);
    expect(result.message).toContain('Install anyways?');
  });

  it('quotes the question, not the rest of the prompt drawn after it', async () => {
    newHome();
    const prompt = '│\\n◆  Install anyways?\\n│  ○ Yes\\n│  ● No\\n└\\n';
    cli(testCli, '.opencode/bin/opencode', '2.2.5', `process.stdout.write('${prompt}'); setTimeout(() => {}, 30_000);`);

    const result = await runAgentCliAction(testCli, 'update', { home, pathEnv: '', latest: noRegistry });

    expect(result.message).toBe('It asked to confirm, and Moxxy cannot answer: "Install anyways?" Run "opencode upgrade" in a terminal.');
  });

  it('stops one that goes silent', async () => {
    newHome();
    cli(testCli, '.opencode/bin/opencode', '2.2.5', 'setTimeout(() => {}, 30_000);');

    const result = await runAgentCliAction(testCli, 'update', { home, pathEnv: '', latest: noRegistry, silenceLimitMs: 200 });

    expect(result).toMatchObject({ ok: false, message: expect.stringContaining('nothing printed') });
  });
});

describe('the way a copy is updated', () => {
  /**
   * A copy pnpm put in a folder of its own, as pnpm lays it out: a start script in PNPM_HOME that
   * runs the package. `pnpm` there runs `script` (Node, `args` in scope); without it there is none.
   */
  function pnpmCopy(version: string | null, script?: string): string {
    const bin = path.join(newHome(), 'Tools', 'pnpm');
    const entry = 'global/5/node_modules/@anthropic-ai/claude-code/cli.js';
    mkdirSync(path.dirname(path.join(bin, entry)), { recursive: true });
    writeFileSync(path.join(bin, entry), version === null ? 'process.exit(1);' : `console.log(${JSON.stringify(version)});`);
    if (process.platform === 'win32') writeFileSync(path.join(bin, 'claude.cmd'), `@"%~dp0\\${entry.replaceAll('/', '\\')}" %*\r\n`);
    else writeFileSync(path.join(bin, 'claude'), `#!/bin/sh\nbasedir=$(dirname "$0")\nexec node "$basedir/${entry}" "$@"\n`, { mode: 0o755 });
    if (script !== undefined) writeFakeCli(path.join(bin, 'pnpm'), script, { windowsEntry: 'node_modules/pnpm/bin/pnpm.cjs' });
    return bin;
  }
  const pathWithNode = (bin: string) => [bin, path.dirname(process.execPath)].join(path.delimiter);
  /** The same with nothing but Node beside it: this computer may keep a pnpm next to its own. */
  function pathWithOnlyNode(bin: string): string {
    if (process.platform === 'win32') return pathWithNode(bin);
    const folder = path.join(home ?? newHome(), 'only-node');
    mkdirSync(folder);
    symlinkSync(process.execPath, path.join(folder, 'node'));
    return [bin, folder].join(path.delimiter);
  }

  describe('starting a package tool on Windows', () => {
    const win = { platform: 'win32' as const, electron: false };
    const update = { kind: 'run', command: 'pnpm', args: [] } as const;
    const put = (file: string): string => {
      const full = path.join(home ?? newHome(), ...file.split('/'));
      mkdirSync(path.dirname(full), { recursive: true });
      writeFileSync(full, '');
      return full;
    };

    it('runs a native tool directly', () => {
      const bun = put('bin/bun.exe');

      expect(agentCliToolTarget({ ...update, command: 'bun' }, path.join(path.dirname(bun), 'codex.cmd'), { ...win, pathEnv: '' })).toEqual({
        kind: 'direct',
        command: bun,
      });
    });

    it('runs a known Node launcher through its script, with no shell', () => {
      const shim = put('bin/pnpm.cmd');
      const entry = put('bin/node_modules/pnpm/bin/pnpm.cjs');

      expect(agentCliToolTarget(update, path.join(path.dirname(shim), 'codex.cmd'), { ...win, pathEnv: '' })).toMatchObject({ kind: 'node', entry });
    });

    it('starts no launcher it does not know, so the card can give the command', () => {
      const shim = put('bin/vp.cmd');

      expect(agentCliToolTarget({ ...update, command: 'vp' }, path.join(path.dirname(shim), 'codex.cmd'), { ...win, pathEnv: '' })).toBeNull();
    });
  });

  it('runs the tool that owns the copy, in the folder the copy is in', async () => {
    const bin = pnpmCopy('2.1.300', "console.log(process.env.PNPM_HOME, args.join(' '));");

    const result = await runAgentCliAction(CLAUDE_CLI, 'update', { home, pathEnv: pathWithNode(bin) });

    expect(result).toEqual({ ok: true, message: `${bin} add --global --config.global-bin-dir=${bin} --allow-build=@anthropic-ai/claude-code @anthropic-ai/claude-code@latest` });
  });

  it('runs an older tool again without the option it does not know', async () => {
    const bin = pnpmCopy(
      '2.1.300',
      `if (args.some((arg) => arg.startsWith('--allow-build'))) {
  console.log(" ERROR  Unknown option: 'allow-build'");
  console.log('For help, run: pnpm help add');
  process.exit(1);
}
console.log(args.join(' '));`,
    );

    const result = await runAgentCliAction(CLAUDE_CLI, 'update', { home, pathEnv: pathWithNode(bin) });

    expect(result).toEqual({ ok: true, message: `add --global --config.global-bin-dir=${bin} @anthropic-ai/claude-code@latest` });
  });

  it('does not run a tool again that failed for another reason', async () => {
    const bin = pnpmCopy('2.1.300', "require('fs').appendFileSync(require('path').join(process.env.PNPM_HOME, 'runs'), 'x'); console.log(' ERROR  no space left'); process.exit(1);");

    const result = await runAgentCliAction(CLAUDE_CLI, 'update', { home, pathEnv: pathWithNode(bin) });

    expect(result).toMatchObject({ ok: false, message: 'ERROR  no space left' });
    expect(readFileSync(path.join(bin, 'runs'), 'utf8')).toBe('x');
  });

  it('checks the version after a package tool too', async () => {
    const bin = pnpmCopy('2.1.300', "console.log('Done');");

    const result = await runAgentCliAction(CLAUDE_CLI, 'update', { home, pathEnv: pathWithNode(bin), cacheFile: path.join(home!, 'latest.json') });

    expect(result).toMatchObject({ ok: true, outcome: 'unchanged' });
  });

  it('says which older package keeps the command, and that it has to go', async () => {
    const bin = pnpmCopy('1.19.4', "console.log('Done');");
    const renamed = {
      ...CLAUDE_CLI,
      npmPackage: '@anthropic-ai/claude',
      legacyNpmPackages: ['@anthropic-ai/claude-code'],
      windowsShim: { ...CLAUDE_CLI.windowsShim, entry: 'global/5/node_modules/@anthropic-ai/claude-code/cli.js' },
    };

    expect(await runAgentCliAction(renamed, 'update', { home, pathEnv: pathWithNode(bin), cacheFile: path.join(home!, 'latest.json'), versionRetryMs: 1 })).toEqual({
      ok: true,
      outcome: 'unchanged',
      message: 'Claude Code is still 1.19.4, because its older package @anthropic-ai/claude-code keeps the command. Remove @anthropic-ai/claude-code with pnpm, then check again.',
    });
  });

  describe('of a copy that does not start', () => {
    const PACKAGE = "require('path').join(process.env.PNPM_HOME, 'global/5/node_modules/@anthropic-ai/claude-code/cli.js')";
    const options = (bin: string) => ({ home, pathEnv: pathWithNode(bin), cacheFile: path.join(home!, 'latest.json'), versionRetryMs: 1 });

    it('is offered, since the tool that owns the copy brings its files again', async () => {
      const bin = pnpmCopy(null, '');

      expect(await checkAgentCli(CLAUDE_CLI, { home, pathEnv: pathWithNode(bin) }, { latest: noRegistry })).toMatchObject({ state: 'unknown', repair: 'update' });
    });

    it('counts as done once the agent starts', async () => {
      const bin = pnpmCopy(null, `require('fs').writeFileSync(${PACKAGE}, "console.log('2.1.400');"); console.log('Done');`);

      expect(await runAgentCliAction(CLAUDE_CLI, 'update', options(bin))).toEqual({ ok: true, outcome: 'updated', message: 'Done' });
    });

    it('says what is left to do when the agent still does not start', async () => {
      const bin = pnpmCopy(null, "console.log('Already up to date');");
      const file = path.join(bin, process.platform === 'win32' ? 'claude.cmd' : 'claude');

      expect(await runAgentCliAction(CLAUDE_CLI, 'update', options(bin))).toEqual({
        ok: false,
        message: `Claude Code at ${file} still does not start. Remove that copy, then install Claude Code from Moxxy.`,
      });
    });

    it('is the way back when the update itself left it so', async () => {
      const bin = pnpmCopy('2.1.300', `require('fs').writeFileSync(${PACKAGE}, 'process.exit(1);'); console.log('could not link'); process.exit(1);`);

      expect(await runAgentCliAction(CLAUDE_CLI, 'update', options(bin))).toEqual({
        ok: false,
        message: 'Claude Code does not start after the update; update it again.',
        details: 'could not link',
      });
    });
  });

  it('checks the copy it set out to update, also when the tool put a new one in front of it', async () => {
    const bin = pnpmCopy('2.1.300', "const at = require('path').dirname(process.env.PNPM_HOME); require('fs').symlinkSync(at + '/newer', at + '/front', 'junction');");
    const front = path.join(path.dirname(bin), 'front');
    cli(CLAUDE_CLI, 'Tools/newer/claude', '2.1.400');

    const result = await runAgentCliAction(CLAUDE_CLI, 'update', { home, pathEnv: [front, pathWithNode(bin)].join(path.delimiter), cacheFile: path.join(home!, 'latest.json') });

    expect(existsSync(front)).toBe(true);
    expect(result).toMatchObject({ ok: true, outcome: 'unchanged', message: expect.stringContaining('still 2.1.300') });
  });

  it('says the copy is gone when the tool removed it, whatever other copy stands behind it', async () => {
    const bin = pnpmCopy('2.1.300', "const fs = require('fs'); for (const name of ['claude', 'claude.cmd']) fs.rmSync(require('path').join(process.env.PNPM_HOME, name), { force: true });");
    const other = cli(CLAUDE_CLI, 'other/claude', '2.1.400');

    const result = await runAgentCliAction(CLAUDE_CLI, 'update', {
      home,
      pathEnv: [pathWithNode(bin), path.dirname(other)].join(path.delimiter),
      cacheFile: path.join(home!, 'latest.json'),
      versionRetryMs: 1,
    });

    expect(result).toMatchObject({ ok: false, outcome: 'gone' });
  });

  it('starts pnpm in PNPM_HOME, as it can remove its folder of commands and then finds no way on', async () => {
    const bin = path.join(pnpmCopy('2.1.300', "console.log(process.cwd());"), 'bin');
    mkdirSync(bin);
    for (const name of readdirSync(path.dirname(bin)).filter((name) => name.startsWith('claude'))) {
      const script = readFileSync(path.join(path.dirname(bin), name), 'utf8').replace('/global/', '/../global/').replace('\\global\\', '\\..\\global\\');
      writeFileSync(path.join(bin, name), script, { mode: 0o755 });
      rmSync(path.join(path.dirname(bin), name));
    }

    const result = await runAgentCliAction(CLAUDE_CLI, 'update', { home, pathEnv: [bin, pathWithNode(path.dirname(bin))].join(path.delimiter) });

    expect(realpathSync(result.message)).toBe(realpathSync(path.dirname(bin)));
  });

  it('leaves the answer of an update that was stopped, or never began, as it is', async () => {
    const stop = new AbortController();
    const slow = pnpmCopy('2.1.300', "console.log('started'); setTimeout(() => {}, 30_000);");
    const search = (bin: string) => ({ home, pathEnv: pathWithOnlyNode(bin), cacheFile: path.join(home!, 'latest.json'), versionRetryMs: 1 });

    expect(await runAgentCliAction(CLAUDE_CLI, 'update', { ...search(slow), signal: stop.signal, onLine: () => stop.abort() })).toEqual({ ok: false, message: 'Stopped.' });

    removeDirSync(home!);
    const without = pnpmCopy('2.1.300');
    expect(await runAgentCliAction(CLAUDE_CLI, 'update', search(without))).toEqual({ ok: false, message: expect.stringMatching(/^Moxxy cannot update the Claude Code at .+: run /) });
  });

  it('gives the command to type, with the folder it is for, when the tool cannot be started', async () => {
    const bin = pnpmCopy('2.1.300');
    const name = '@anthropic-ai/claude-code@latest';
    const commands = `--config.global-bin-dir=${bin}`;
    const allowed = '--allow-build=@anthropic-ai/claude-code';

    const report = await checkAgentCli(CLAUDE_CLI, { home, pathEnv: pathWithOnlyNode(bin), latest: noRegistry });

    // A word that begins with "@" means something else to PowerShell, so it is in quotes there.
    expect(report.manualUpdate).toBe(
      process.platform === 'win32'
        ? `run $env:PNPM_HOME='${bin}'; pnpm add --global '${commands}' ${allowed} '${name}'`
        : `run PNPM_HOME=${bin} pnpm add --global ${commands} ${allowed} ${name}`,
    );
  });

  it('starts nothing for a copy someone put there by hand, and says that this is why', async () => {
    newHome();
    const file = cli(CODEX_CLI, 'tools/codex', '0.166.0', "require('fs').writeFileSync(process.argv[1] + '.ran', '');");
    const search = { home, pathEnv: path.dirname(file) };

    const report = await checkAgentCli(CODEX_CLI, { ...search, latest: noRegistry });
    const result = await runAgentCliAction(CODEX_CLI, 'update', search);

    expect(report.manualUpdate).toContain('installed by hand');
    expect(result).toEqual({ ok: false, message: `Moxxy cannot update the Codex at ${file}: ${report.manualUpdate}.` });
    expect([`${file}.ran`, path.join(path.dirname(file), `${CODEX_CLI.windowsShim.entry}.ran`)].some((ran) => existsSync(ran))).toBe(false);
  });
});

describe('a version Moxxy knows breaks', () => {
  const reason = 'Does not answer in Moxxy';
  const list = { codex: [{ version: '0.170.0', reason }] };
  const at = (latest: string | null) =>
    checkAgentCli(CODEX_CLI, { home, pathEnv: '' }, { latest: async () => latest, blocked: async () => list, now: () => 42 });

  it('is not offered as an update, and the check says why', async () => {
    cli(CODEX_CLI, '.local/bin/codex', 'codex-cli 0.162.1');

    expect(await at('0.170.0')).toMatchObject({
      state: 'current',
      installed: '0.162.1',
      latest: '0.162.1',
      knownIssue: { version: '0.170.0', reason },
    });
  });

  it('leaves a required update required, though there is nothing to update to yet', async () => {
    cli(CODEX_CLI, '.local/bin/codex', 'codex-cli 0.150.0');

    expect(await at('0.170.0')).toMatchObject({ state: 'update-required', knownIssue: { version: '0.170.0' } });
  });

  it('is named when it is the one installed', async () => {
    cli(CODEX_CLI, '.local/bin/codex', 'codex-cli 0.170.0');

    expect(await at('0.170.0')).toMatchObject({ state: 'current', knownIssue: { version: '0.170.0', reason } });
  });

  it('still offers the fixed version over a broken one installed', async () => {
    cli(CODEX_CLI, '.local/bin/codex', 'codex-cli 0.170.0');

    expect(await at('0.171.0')).toMatchObject({ state: 'update-available', latest: '0.171.0', knownIssue: { version: '0.170.0' } });
  });

  it('says nothing when no version involved is known to break', async () => {
    cli(CODEX_CLI, '.local/bin/codex', 'codex-cli 0.162.1');

    expect(await at('0.163.0')).not.toHaveProperty('knownIssue');
  });

  it('reads the list from the repository beside the registry, and keeps it with the versions', async () => {
    newHome();
    const file = cli(CODEX_CLI, '.local/bin/codex', '0.162.1');
    const cacheFile = path.join(home!, 'latest.json');
    const urls: string[] = [];
    const fetchImpl = (async (url: string) => {
      urls.push(String(url));
      return String(url) === BLOCKED_AGENT_VERSIONS_URL ? Response.json(list) : Response.json({ version: '0.170.0' });
    }) as typeof fetch;

    const report = await checkAgentCli(CODEX_CLI, { home, pathEnv: path.dirname(file), cacheFile, fetchImpl, refresh: true });

    expect(report).toMatchObject({ state: 'current', knownIssue: { version: '0.170.0', reason } });
    expect(urls).toContain(BLOCKED_AGENT_VERSIONS_URL);
    expect(JSON.parse(readFileSync(path.join(home!, 'agent-cli-blocked.json'), 'utf8'))).toMatchObject({ list });
  });

  it('is not updated to, from any surface, while the last check held it back', async () => {
    newHome();
    const ran = path.join(home!, 'ran');
    const file = cli(CODEX_CLI, '.local/bin/codex', '0.162.1', `require('fs').writeFileSync(${JSON.stringify(ran)}, 'yes'); console.log('Done');`);
    const cacheFile = path.join(home!, 'latest.json');
    const fetchImpl = (async (url: string) =>
      String(url) === BLOCKED_AGENT_VERSIONS_URL ? Response.json(list) : Response.json({ version: '0.170.0' })) as typeof fetch;
    const search = { home, pathEnv: path.dirname(file), cacheFile, fetchImpl };
    await checkAgentCli(CODEX_CLI, { ...search, refresh: true });

    expect(await runAgentCliAction(CODEX_CLI, 'update', search)).toEqual({
      ok: false,
      message: `Codex 0.170.0, the newest, has a known problem with Moxxy: ${reason}. Moxxy holds the update back until a fixed version is out.`,
    });
    expect(existsSync(ran)).toBe(false);
  });
});

describe('Google Antigravity', () => {
  it('uses the native Google CLI on each platform without an npm install or update', () => {
    const cli = AGENT_CLIS.antigravity;
    expect(cli).toMatchObject({ command: 'agy', updateArgs: ['update'], executableEnv: 'AGY_EXECUTABLE' });
    if (!cli) throw new Error('Missing Google connection');
    for (const os of ['linux', 'darwin', 'win32'] as const) {
      expect(installInvocation(cli, os).args.join(' ')).toContain('https://antigravity.google/cli/install.' + (os === 'win32' ? 'ps1' : 'sh'));
    }
    const installed = 'C:\\Users\\A\\AppData\\Local\\agy\\bin\\agy.exe';
    const source = agentCliOrigin(cli, installed, { home: 'C:\\Users\\A', platform: 'win32' });
    expect(source.origin).toBe('installer');
    expect(agentCliUpdatePlan(cli, installed, source)).toEqual({ kind: 'own' });
    expect(agentVersionSource(cli, source).key).toBe('native:agy');
    expect(agentCliUpdatePlan(cli, '/tools/agy', { origin: 'unknown' }).kind).toBe('manual');
  });
});
