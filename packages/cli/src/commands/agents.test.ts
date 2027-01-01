/**
 * `moxxy agents`: where the Claude, Codex and OpenCode CLIs stand, and
 * installing or updating one. The CLIs are real executables in a temporary
 * home; only the npm registry is stood in for.
 */
import { existsSync, mkdirSync, mkdtempSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { fakeInstaller, writeFakeCli } from '@moxxy/vitest-preset/fake-cli';
import { removeDirSync } from '@moxxy/vitest-preset/fs';
import { AGENT_CLIS, OPENCODE_CLI, type AgentCliDescriptor } from '@moxxy/agent-connection-kit';
import { parseArgv } from '../argv.js';
import { runAgentsCommand, type AgentsDeps } from './agents.js';

let home: string | undefined;
afterEach(() => {
  if (home) removeDirSync(home);
  home = undefined;
});

function newHome(): string {
  home = mkdtempSync(path.join(tmpdir(), 'moxxy-agents-cmd-'));
  return home;
}

// npm's OpenCode on Windows is a native opencode.exe behind its shim; the
// stand-in is a Node script, so it says so.
const OPENCODE: AgentCliDescriptor = {
  ...OPENCODE_CLI,
  windowsShim: { entry: 'node_modules/opencode-ai/bin/opencode.cjs', runs: 'node' },
};

/** A CLI at `relative` under the home that prints `version` for `--version` and runs `script` (Node, `args` in scope) otherwise. */
function cli(command: 'claude' | 'codex' | 'opencode', relative: string, version: string, script = ''): string {
  const desc = command === 'opencode' ? OPENCODE : Object.values(AGENT_CLIS).find((agent) => agent.command === command);
  if (!desc) throw new Error(`no agent CLI ${command}`);
  const file = path.join(home ?? newHome(), ...relative.split('/'));
  return writeFakeCli(file, `if (args[0] === '--version') { console.log(${JSON.stringify(version)}); process.exit(0); }\n${script}`, {
    windowsEntry: desc.windowsShim.entry,
    standalone: true,
  });
}

const LATEST: Record<string, string> = {
  '@anthropic-ai/claude-code': '2.1.300',
  '@openai/codex': '0.162.1',
  '@opencode/cli': '1.19.2',
};

function run(args: string[], over: Partial<AgentsDeps> = {}) {
  let out = '';
  let err = '';
  const deps: AgentsDeps = {
    home: home ?? newHome(),
    pathEnv: '',
    agents: { opencode: OPENCODE },
    latest: async (pkg) => LATEST[pkg] ?? null,
    out: (s) => {
      out += s;
    },
    err: (s) => {
      err += s;
    },
    ...over,
  };
  return runAgentsCommand(parseArgv(['agents', ...args]), deps).then((code) => ({ code, out, err }));
}

describe('moxxy agents status', () => {
  it.skipIf(process.platform === 'win32')('gives the manual update instructions for a mise shim', async () => {
    const bin = path.join(newHome(), 'mise', 'shims');
    mkdirSync(bin, { recursive: true });
    symlinkSync(process.execPath, path.join(bin, 'opencode'));
    const { out } = await run(['status'], { pathEnv: bin, agents: { opencode: { ...OPENCODE, minimumVersion: '99.0.0' } } });

    expect(out).toContain('update it with mise');
    expect(out).not.toContain('moxxy agents update opencode');
  });

  it('lists each agent with its version and what to do next', async () => {
    cli('claude', '.local/bin/claude', '2.1.300 (Claude Code)');
    cli('codex', '.local/bin/codex', 'codex-cli 0.150.0');

    const { code, out } = await run(['status']);

    expect(code).toBe(0);
    expect(out).toMatch(/Claude Code\s+2\.1\.300\s+up to date/);
    expect(out).toMatch(/Codex\s+0\.150\.0\s+update required — Moxxy works with 0\.155\.1 or newer · moxxy agents update codex/);
    expect(out).toMatch(/OpenCode\s+—\s+not installed · moxxy agents install opencode/);
  });

  it('says of an agent that does not start how to bring it back', async () => {
    writeFakeCli(path.join(newHome(), '.local', 'bin', 'codex'), 'process.exit(1);', { windowsEntry: AGENT_CLIS['codex-agent']!.windowsShim.entry, standalone: true });

    const { out } = await run(['status']);

    expect(out).toMatch(/Codex\s+—\s+does not start · moxxy agents install codex/);
  });

  it.skipIf(process.platform === 'win32')('names the file of each one found and where it came from', async () => {
    const cask = cli('claude', 'brew/Caskroom/claude-code/2.1.63/claude', '2.1.63 (Claude Code)');
    const bin = path.join(home!, 'brew', 'bin');
    mkdirSync(bin, { recursive: true });
    symlinkSync(cask, path.join(bin, 'claude'));

    const { out } = await run(['status'], { pathEnv: bin });

    expect(out).toContain(`${path.join(bin, 'claude')} (Homebrew)`);
  });

  it('is what `moxxy agents` shows on its own', async () => {
    cli('opencode', '.opencode/bin/opencode', '1.19.0');

    const { out } = await run([]);

    expect(out).toMatch(/OpenCode\s+1\.19\.0\s+1\.19\.2 is out · moxxy agents update opencode/);
  });

  it('names an installed version Moxxy knows breaks, and keeps quiet about a held-back newest one', async () => {
    cli('codex', '.local/bin/codex', 'codex-cli 0.162.1');
    cli('opencode', '.opencode/bin/opencode', '1.19.0');
    const blocked = async () => ({
      codex: [{ version: '0.162.1', reason: 'Loses the reply' }],
      opencode: [{ version: '1.19.2', reason: 'Does not start' }],
    });

    const { out } = await run(['status'], { blocked });

    expect(out).toMatch(/Codex\s+0\.162\.1\s+0\.162\.1 may not work well with Moxxy: Loses the reply\. A fixed version is on the way/);
    expect(out).toMatch(/OpenCode\s+1\.19\.0\s+up to date/);
  });

  it('offers the fixed version over a broken one installed as a plain update', async () => {
    cli('codex', '.local/bin/codex', 'codex-cli 0.160.0');
    const blocked = async () => ({ codex: [{ version: '0.160.0', reason: 'Loses the reply' }] });

    const { out } = await run(['status'], { blocked });

    expect(out).toMatch(/Codex\s+0\.160\.0\s+0\.162\.1 is out · moxxy agents update codex\n/);
  });

  it('answers in JSON for scripts', async () => {
    cli('opencode', '.opencode/bin/opencode', '1.19.2');

    const { out } = await run(['status', '--json']);

    expect(JSON.parse(out)).toMatchObject({
      'claude-code': { state: 'missing', installed: null },
      'codex-agent': { state: 'missing' },
      opencode: { state: 'current', installed: '1.19.2', latest: '1.19.2', minimum: '1.19.0' },
    });
  });
});

describe('moxxy agents install / update', () => {
  it("installs with the vendor's installer, showing what it prints", async () => {
    newHome();
    const staged = cli('opencode', 'staged/opencode', '1.19.2');
    const places = `require('fs').cpSync(${JSON.stringify(path.dirname(staged))}, ${JSON.stringify(path.join(home ?? newHome(), '.opencode', 'bin'))}, { recursive: true });`;
    const fake = { ...OPENCODE, install: fakeInstaller(home ?? newHome(), `console.log('Installing opencode'); ${places} console.log('Installed opencode 1.19.2');`) };

    const { code, out } = await run(['install', 'opencode'], { agents: { opencode: fake } });

    expect(code).toBe(0);
    expect(out).toContain('Installing opencode');
    expect(out).toContain('OpenCode: Installed opencode 1.19.2');
  }, 30_000);

  it('fails, saying so, when the installer ended well but left no OpenCode', async () => {
    const fake = { ...OPENCODE, install: fakeInstaller(newHome(), "console.log('Installed opencode 1.19.2');") };

    const { code, err } = await run(['install', 'opencode'], { agents: { opencode: fake } });

    expect(code).toBe(1);
    expect(err).toContain("OpenCode: OpenCode's installer finished, but OpenCode is not on this computer afterwards.");
  }, 30_000);

  it("fails in plain words, with the installer's own words on the next line", async () => {
    const fake = { ...OPENCODE, install: fakeInstaller(newHome(), "console.error('curl: (6) Could not resolve host'); process.exit(6);") };

    const { code, err } = await run(['install', 'opencode'], { agents: { opencode: fake } });

    expect(code).toBe(1);
    expect(err).toContain("OpenCode: Couldn't download OpenCode. Check the internet connection and try again.\n");
    expect(err).toContain('curl: (6) Could not resolve host');
  }, 30_000);

  it('updates by the command name or the connection name', async () => {
    const upgraded = path.join(newHome(), 'upgraded');
    cli(
      'opencode',
      '.opencode/bin/opencode',
      '1.18.0',
      `if (args[0] === 'upgrade') { const fs = require('fs'), self = process.argv[1]; fs.writeFileSync(self, fs.readFileSync(self, 'utf8').replace('"1.18.0"', '"1.19.0"')); console.log('Upgraded'); fs.writeFileSync(${JSON.stringify(upgraded)}, 'yes'); }`,
    );

    const { code } = await run(['update', 'opencode']);

    expect(code).toBe(0);
    expect(existsSync(upgraded)).toBe(true);
  });

  it('says so when an update that exited cleanly changed nothing', async () => {
    newHome();
    cli('opencode', '.opencode/bin/opencode', '1.18.0', `if (args[0] === 'upgrade') console.log('Upgraded');`);

    const { code, out } = await run(['update', 'opencode']);

    expect(code).toBe(0);
    expect(out).toContain('is still 1.18.0');
  });

  it('fails with the reason when it does not work', async () => {
    newHome();

    const { code, err } = await run(['update', 'codex-agent']);

    expect(code).toBe(1);
    expect(err).toContain('Codex is not installed.');
  });

  it('names the agents it knows when given another', async () => {
    const { code, err } = await run(['install', 'gemini']);

    expect(code).toBe(2);
    expect(err).toContain('claude, codex, opencode');
  });
});

describe('moxxy agents --help', () => {
  it('prints the commands without checking anything', async () => {
    const { code, out } = await run(['--help'], {
      latest: async () => {
        throw new Error('checked');
      },
    });

    expect(code).toBe(0);
    expect(out).toContain('moxxy agents');
    expect(out).toContain('install <agent>');
  });
});
