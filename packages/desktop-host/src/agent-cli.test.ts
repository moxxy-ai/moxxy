/**
 * Installing and updating an agent connection's CLI from the desktop: the
 * vendor's installer or the agent's own update runs here, its lines reach the
 * window, and every runner checks again afterwards. The installers and CLIs
 * are real scripts in a temporary home; the runners are stood in for at their
 * process boundary.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { fakeInstaller, writeFakeCli } from '@moxxy/vitest-preset/fake-cli';
import { removeDirSync } from '@moxxy/vitest-preset/fs';
import { CODEX_CLI, OPENCODE_CLI, checkAgentCli, type AgentCliDescriptor } from '@moxxy/agent-connection-kit';
import type { AgentCliProgress } from '@moxxy/desktop-ipc-contract';
import { agentCliLogFile, agentConnectionsWithoutRunner, checkAgentClis, runAgentCli, signOutAgent, type AgentCliRunner } from './agent-cli';
import { prepareBundledRuntimes } from './seed-runtimes';

let home: string | undefined;
afterEach(() => {
  if (home) removeDirSync(home);
  home = undefined;
});

function newHome(): string {
  home = mkdtempSync(path.join(tmpdir(), 'moxxy-desktop-agent-cli-'));
  return home;
}

function runner(runningTurns: string[] = []): AgentCliRunner & { checks: number } {
  const view = {
    checks: 0,
    getInfo: () => ({ runningTurns }),
    providerAdmin: {
      checkAgents: async () => {
        view.checks += 1;
      },
    },
  };
  return view;
}

// npm's OpenCode on Windows is a native opencode.exe behind its shim; the
// stand-in is a Node script, so it says so.
const OPENCODE: AgentCliDescriptor = {
  ...OPENCODE_CLI,
  windowsShim: { entry: 'node_modules/opencode-ai/bin/opencode.cjs', runs: 'node' },
};

/** OpenCode installed by `script`, a Node script body the installer line runs. */
const installer = (script: string): Record<string, AgentCliDescriptor> => ({
  opencode: { ...OPENCODE, install: fakeInstaller(home ?? newHome(), script) },
});

/** A Node script line that puts OpenCode where its installer does, from a copy made beforehand. */
function placesOpenCode(): string {
  const staged = path.join(home ?? newHome(), 'staged');
  writeFakeCli(path.join(staged, 'opencode'), "if (args[0] === '--version') console.log('1.19.0');", { windowsEntry: OPENCODE.windowsShim.entry });
  return `require('fs').cpSync(${JSON.stringify(staged)}, ${JSON.stringify(path.join(home ?? newHome(), '.opencode', 'bin'))}, { recursive: true });`;
}

// Windows runs installers through PowerShell, which can take seconds to start on CI.
const INSTALL_TIMEOUT_MS = 30_000;

describe('installing an agent CLI from the desktop', () => {
  it('starts an early install only after startup has put the runtimes on PATH', async () => {
    const dir = newHome();
    const runtimeDir = path.join(dir, 'runtime-bin');
    mkdirSync(runtimeDir);
    const previousPath = process.env.PATH;
    const previousHome = process.env.MOXXY_HOME;
    process.env.MOXXY_HOME = dir;
    const terminalPath = Promise.withResolvers<string>();
    const preparation = prepareBundledRuntimes({
      resourcesPath: dir,
      moxxyHome: dir,
      loginShellPath: () => terminalPath.promise,
    });
    try {
      const install = runAgentCli('opencode', 'install', {
        runners: () => [],
        emit: () => undefined,
        agents: installer(`
          if (!process.env.PATH.split(require('node:path').delimiter).includes(${JSON.stringify(runtimeDir)})) {
            console.error('Runtime is missing from PATH');
            process.exit(1);
          }
          ${placesOpenCode()}
          console.log('Installed');
        `),
        search: { home: dir, pathEnv: '' },
      });

      terminalPath.resolve([runtimeDir, previousPath].filter(Boolean).join(path.delimiter));
      expect(await install).toEqual({ ok: true, message: 'Installed' });
    } finally {
      terminalPath.resolve(runtimeDir);
      await preparation;
      if (previousPath === undefined) delete process.env.PATH;
      else process.env.PATH = previousPath;
      if (previousHome === undefined) delete process.env.MOXXY_HOME;
      else process.env.MOXXY_HOME = previousHome;
    }
  }, INSTALL_TIMEOUT_MS);

  it('sends each line and how far it got to the window, then has every runner check again', async () => {
    const search = { home: newHome(), pathEnv: '' };
    const runners = [runner(), runner()];
    const progress: AgentCliProgress[] = [];

    const result = await runAgentCli('opencode', 'install', {
      runners: () => runners,
      emit: (p) => progress.push(p),
      agents: installer(`console.log('Installing opencode'); console.log('#### 50.0%'); ${placesOpenCode()} console.log('Installed');`),
      search,
    });

    expect(result).toEqual({ ok: true, message: 'Installed' });
    expect(progress).toEqual([
      { provider: 'opencode', action: 'install' },
      { provider: 'opencode', action: 'install', line: 'Installing opencode' },
      { provider: 'opencode', action: 'install', line: '#### 50.0%', fraction: 0.5 },
      { provider: 'opencode', action: 'install', line: 'Installed' },
    ]);
    expect(runners.map((r) => r.checks)).toEqual([1, 1]);
   }, INSTALL_TIMEOUT_MS);

  it('says why it failed, and still has the runners look again', async () => {
    const runners = [runner()];

    const result = await runAgentCli('opencode', 'install', {
      runners: () => runners,
      emit: () => undefined,
      agents: installer("console.error('curl: (6) Could not resolve host'); process.exit(6);"),
      search: { home: newHome(), pathEnv: '' },
    });

    expect(result).toEqual({
      ok: false,
      message: "Couldn't download OpenCode. Check the internet connection and try again.",
      details: 'curl: (6) Could not resolve host',
    });
    expect(runners[0]?.checks).toBe(1);
   }, INSTALL_TIMEOUT_MS);

  it('says the install did not stay when the installer ended well but left no CLI, and keeps its output in the log', async () => {
    const runners = [runner()];

    const result = await runAgentCli('opencode', 'install', {
      runners: () => runners,
      emit: () => undefined,
      agents: installer("console.log('Installation complete!');"),
      search: { home: newHome(), pathEnv: '' },
    });

    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/^OpenCode's installer finished, but OpenCode is not on this computer afterwards\./);
    expect(runners[0]?.checks).toBe(1);
    const log = readFileSync(agentCliLogFile(OPENCODE), 'utf8');
    expect(log).toContain('Installation complete!');
    expect(log).toContain(`Result: failed — ${result.message}`);
   }, INSTALL_TIMEOUT_MS);

  it('runs one install of a CLI at a time', async () => {
    const search = { home: newHome(), pathEnv: '' };
    const deps = {
      runners: () => [],
      emit: () => undefined,
      agents: installer(`setTimeout(() => { ${placesOpenCode()} console.log('done'); }, 1000);`),
      search,
    };

    const first = runAgentCli('opencode', 'install', deps);
    const second = await runAgentCli('opencode', 'install', deps);

    expect(second).toEqual({ ok: false, message: 'OpenCode is already being installed or updated.' });
    expect(await first).toEqual({ ok: true, message: 'done' });
   }, INSTALL_TIMEOUT_MS);

  it('knows only the agent connections', async () => {
    expect(await runAgentCli('anthropic', 'install', { runners: () => [], emit: () => undefined })).toEqual({
      ok: false,
      message: 'anthropic has no agent CLI to install or update.',
    });
  });
});

describe('updating an agent CLI from the desktop', () => {
  /** OpenCode under the home; returns the file its `upgrade` leaves behind. */
  function installedOpenCode(): string {
    const upgraded = path.join(newHome(), 'upgraded');
    writeFakeCli(
      path.join(home ?? newHome(), '.opencode', 'bin', 'opencode'),
      `if (args[0] === 'upgrade') { console.log('Upgraded'); require('fs').writeFileSync(${JSON.stringify(upgraded)}, ''); }`,
      { windowsEntry: OPENCODE.windowsShim.entry },
    );
    return upgraded;
  }

  it("waits until no turn runs: the update replaces the CLI a turn runs on", async () => {
    const upgraded = installedOpenCode();

    const result = await runAgentCli('opencode', 'update', {
      runners: () => [runner(), runner(['turn-1'])],
      emit: () => undefined,
      agents: { opencode: OPENCODE },
      search: { home, pathEnv: '' },
    });

    expect(result).toEqual({ ok: false, message: 'Wait until the running turns end: the update replaces the OpenCode they run on.' });
    expect(existsSync(upgraded)).toBe(false);
  });

  it("updates with the agent's own command when nothing runs", async () => {
    const upgraded = installedOpenCode();

    const result = await runAgentCli('opencode', 'update', {
      runners: () => [runner()],
      emit: () => undefined,
      agents: { opencode: OPENCODE },
      search: { home, pathEnv: '' },
    });

    expect(result).toEqual({ ok: true, message: 'Upgraded' });
    expect(existsSync(upgraded)).toBe(true);
  });

  describe('when the update ends well and the version stays', () => {
    const saved = process.env.MOXXY_HOME;
    afterEach(() => {
      if (saved === undefined) delete process.env.MOXXY_HOME;
      else process.env.MOXXY_HOME = saved;
    });

    it('notes the version in the shared cache, so it is not offered again', async () => {
      process.env.MOXXY_HOME = path.join(newHome(), 'moxxy');
      const cacheFile = path.join(process.env.MOXXY_HOME, 'cache', 'agent-cli-latest.json');
      mkdirSync(path.dirname(cacheFile), { recursive: true });
      writeFileSync(cacheFile, JSON.stringify({ [OPENCODE.npmPackage]: { version: '9.9.9', at: Date.now() } }));
      writeFakeCli(
        path.join(home!, '.opencode', 'bin', 'opencode'),
        "if (args[0] === '--version') console.log('1.20.0'); else console.log('Already up to date');",
        { windowsEntry: OPENCODE.windowsShim.entry },
      );

      await runAgentCli('opencode', 'update', {
        runners: () => [runner()],
        emit: () => undefined,
        agents: { opencode: OPENCODE },
        search: { home, pathEnv: '' },
      });

      expect(JSON.parse(readFileSync(cacheFile, 'utf8'))).toMatchObject({ [OPENCODE.npmPackage]: { notBrought: '9.9.9' } });
    });
  });

  describe("with the desktop's own Node first on its PATH", () => {
    const saved = process.env.PATH;
    afterEach(() => {
      process.env.PATH = saved;
    });

    it('updates with that Node last, so the update reaches the npm that installed the agent', async () => {
      const desktopNode = path.join(newHome(), 'desktop-node');
      mkdirSync(desktopNode, { recursive: true });
      writeFakeCli(
        path.join(home ?? newHome(), '.opencode', 'bin', 'opencode'),
        [
          "if (args[0] === 'upgrade') {",
          "  const entry = Object.entries(process.env).find(([key]) => key.toUpperCase() === 'PATH');",
          "  const dirs = (entry ? entry[1] : '').split(require('path').delimiter).filter(Boolean);",
          '  console.log(`last=${dirs[dirs.length - 1]}`);',
          '}',
        ].join('\n'),
        { windowsEntry: OPENCODE.windowsShim.entry },
      );
      process.env.PATH = [desktopNode, saved].join(path.delimiter);

      const result = await runAgentCli('opencode', 'update', {
        runners: () => [runner()],
        emit: () => undefined,
        agents: { opencode: OPENCODE },
        search: { home, pathEnv: '' },
        hostPathDirs: [desktopNode],
      });

      expect(result).toEqual({ ok: true, message: `last=${desktopNode}` });
    });
  });

  describe('when it is told nothing of where to look', () => {
    const saved = { PATH: process.env.PATH, HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, NVM_DIR: process.env.NVM_DIR };
    afterEach(() => {
      for (const [name, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    });

    /** OpenCode as npm leaves it in one Node version of nvm; `script` is what the command does. */
    function openCodeOfNode(version: string, script: string): void {
      const node = path.join(home ?? newHome(), '.nvm', 'versions', 'node', version);
      const command = path.join(node, 'bin', 'opencode');
      if (process.platform === 'win32') {
        writeFakeCli(command, script, { windowsEntry: OPENCODE.windowsShim.entry });
        return;
      }
      const installed = writeFakeCli(path.join(node, 'lib', 'node_modules', 'opencode-ai', 'bin', 'opencode'), script);
      mkdirSync(path.dirname(command), { recursive: true });
      symlinkSync(path.relative(path.dirname(command), installed), command);
    }

    it('updates the copy a runner finds, also one only in a folder a runner gets as a fallback', async () => {
      const upgraded = path.join(newHome(), 'upgraded');
      process.env.HOME = process.env.USERPROFILE = home;
      process.env.PATH = path.join(home!, 'empty');
      openCodeOfNode('v24.0.0', `if (args[0] === 'upgrade') { console.log('Upgraded'); require('fs').writeFileSync(${JSON.stringify(upgraded)}, ''); }`);

      const result = await runAgentCli('opencode', 'update', {
        runners: () => [runner()],
        emit: () => undefined,
        agents: { opencode: OPENCODE },
      });

      expect(result).toEqual({ ok: true, message: 'Upgraded' });
      expect(existsSync(upgraded)).toBe(true);
    });

    it("updates the copy of the node version nvm uses by default, not an older one's", async () => {
      const upgraded = path.join(newHome(), 'upgraded');
      process.env.HOME = process.env.USERPROFILE = home;
      process.env.PATH = path.join(home!, 'empty');
      delete process.env.NVM_DIR;
      openCodeOfNode('v20.0.0', `if (args[0] === 'upgrade') console.log('Upgraded the old one');`);
      openCodeOfNode('v22.0.0', `if (args[0] === 'upgrade') { console.log('Upgraded'); require('fs').writeFileSync(${JSON.stringify(upgraded)}, ''); }`);
      mkdirSync(path.join(home!, '.nvm', 'alias'), { recursive: true });
      writeFileSync(path.join(home!, '.nvm', 'alias', 'default'), '22\n');

      const result = await runAgentCli('opencode', 'update', {
        runners: () => [runner()],
        emit: () => undefined,
        agents: { opencode: OPENCODE },
      });

      expect(result).toEqual({ ok: true, message: 'Upgraded' });
      expect(existsSync(upgraded)).toBe(true);
    });
  });
});

describe('checking every agent CLI', () => {
  it('asks every runner, and one that cannot answer does not stop the others', async () => {
    const ok = runner();
    const broken: AgentCliRunner = {
      getInfo: () => ({}),
      providerAdmin: {
        checkAgents: async () => {
          throw new Error('runner too old');
        },
      },
    };

    await checkAgentClis([broken, ok]);

    expect(ok.checks).toBe(1);
  });
});

describe('signing out of an agent from the desktop', () => {
  function sessionRunner(runningTurns: string[] = []): AgentCliRunner & { checks: number; order: string[] } {
    const order: string[] = [];
    const view = {
      checks: 0,
      order,
      getInfo: () => ({ runningTurns }),
      providerAdmin: {
        checkAgents: async () => {
          view.checks += 1;
          order.push('check');
        },
        closeAgentSessions: async (name: string) => {
          order.push(`close ${name}`);
        },
      },
    };
    return view;
  }

  it('ends the agent\'s live sessions on every runner first, then signs out, then checks again', async () => {
    const runners = [sessionRunner(), sessionRunner()];
    const log: string[] = [];
    const result = await signOutAgent('codex-agent', {
      runners: () => runners,
      logout: async (provider) => {
        log.push(`logout ${provider} after ${runners.map((r) => r.order.join('+')).join(' / ')}`);
        return { ok: true, message: 'logged out' };
      },
    });

    expect(result).toEqual({ ok: true, message: 'logged out' });
    expect(log).toEqual(['logout codex-agent after close codex-agent / close codex-agent']);
    expect(runners.map((r) => r.order)).toEqual([['close codex-agent', 'check'], ['close codex-agent', 'check']]);
  });

  it('waits for running turns: signing out ends the agent they run on', async () => {
    let loggedOut = false;
    const result = await signOutAgent('codex-agent', {
      runners: () => [sessionRunner(['t1'])],
      logout: async () => {
        loggedOut = true;
        return { ok: true, message: '' };
      },
    });

    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/running turns/);
    expect(loggedOut).toBe(false);
  });

  it('still signs out when a runner is too old to end its sessions', async () => {
    const old: AgentCliRunner = { getInfo: () => ({}), providerAdmin: { checkAgents: async () => undefined } };
    const result = await signOutAgent('opencode', {
      runners: () => [old],
      logout: async () => ({ ok: true, message: 'done' }),
    });
    expect(result.ok).toBe(true);
  });
});

describe('agent connections before any runner is up', () => {
  // The vendors' registry is the one thing stood in for: it is the network.
  const checkIn = (dir: string) => (desc: AgentCliDescriptor) =>
    checkAgentCli(desc, { home: dir, pathEnv: '' }, { latest: async () => null });

  it('lists every agent connection with where its CLI stands on this computer', async () => {
    const dir = newHome();
    const codex = writeFakeCli(path.join(dir, '.local', 'bin', 'codex'), "console.log('codex-cli 0.166.0')", {
      windowsEntry: CODEX_CLI.windowsShim.entry,
    });

    const entries = await agentConnectionsWithoutRunner(checkIn(dir));

    expect(entries.map((entry) => [entry.name, entry.agentName, entry.agentCli?.state])).toEqual([
      ['claude-code', 'Claude Code', 'missing'],
      ['codex-agent', 'Codex', 'current'],
      ['opencode', 'OpenCode', 'missing'],
      ['antigravity', 'Google Antigravity', 'missing'],
    ]);
    expect(entries[1]).toMatchObject({
      ready: false,
      enabled: true,
      active: false,
      authKind: 'oauth',
      kind: 'builtin',
      keyName: 'CODEX_AGENT_API_KEY',
      agentCli: { installed: '0.166.0', path: codex },
    });
  });

  it('still lists a connection whose CLI could not be checked, without its state', async () => {
    const entries = await agentConnectionsWithoutRunner(async () => {
      throw new Error('cannot read');
    });

    expect(entries.map((entry) => entry.name)).toEqual(['claude-code', 'codex-agent', 'opencode', 'antigravity']);
    expect(entries.every((entry) => entry.agentCli === undefined)).toBe(true);
  });
});
