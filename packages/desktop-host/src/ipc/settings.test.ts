import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { assertDefined } from '@moxxy/sdk';
import { setActiveBus } from './shared';
import { registerSettingsHandlers } from './settings';
import { checkAgentCli } from '@moxxy/agent-connection-kit';
import { agentConnectionsWithoutRunner } from '../agent-cli';
import { removeDir } from '@moxxy/vitest-preset/fs';

type Handler = (...args: unknown[]) => Promise<unknown>;

function captureHandlers(): Map<string, Handler> {
  const handlers = new Map<string, Handler>();
  setActiveBus({
    handle: (channel: string, fn: Handler) => {
      handlers.set(channel, fn);
    },
  } as never);
  registerSettingsHandlers({} as never);
  return handlers;
}

describe('settings.providerCatalog', () => {
  const previousHome = process.env.MOXXY_HOME;
  let home: string;

  beforeEach(async () => {
    home = await mkdtemp(path.join(tmpdir(), 'moxxy-settings-'));
    process.env.MOXXY_HOME = home;
  });

  afterEach(async () => {
    if (previousHome === undefined) delete process.env.MOXXY_HOME;
    else process.env.MOXXY_HOME = previousHome;
    await removeDir(home);
  });

  it('offers every provider the desktop ships, including the Claude Pro/Max sign-in and the Codex and OpenCode agents', async () => {
    const catalog = captureHandlers().get('settings.providerCatalog');
    assertDefined(catalog, 'settings.providerCatalog handler');

    expect(await catalog()).toEqual([
      { name: 'anthropic', kind: 'api' },
      { name: 'openai', kind: 'api' },
      { name: 'claude-code', kind: 'agent' },
      { name: 'codex-agent', kind: 'agent' },
      { name: 'opencode', kind: 'agent' },
      { name: 'antigravity', kind: 'agent' },
    ]);
  });
});

describe('settings.modelDefaults', () => {
  const previousHome = process.env.MOXXY_HOME;
  let home: string;

  beforeEach(async () => {
    home = await mkdtemp(path.join(tmpdir(), 'moxxy-settings-'));
    process.env.MOXXY_HOME = home;
  });

  afterEach(async () => {
    if (previousHome === undefined) delete process.env.MOXXY_HOME;
    else process.env.MOXXY_HOME = previousHome;
    await removeDir(home);
  });

  it('reads nothing set on a new install', async () => {
    const read = captureHandlers().get('settings.modelDefaults');
    assertDefined(read, 'settings.modelDefaults handler');

    expect(await read()).toEqual({ provider: null, model: null, effort: 'off', fast: false });
  });

  it('saves the choice into the config every surface starts from, and reads it back', async () => {
    const handlers = captureHandlers();
    const read = handlers.get('settings.modelDefaults');
    const save = handlers.get('settings.setModelDefaults');
    assertDefined(read, 'settings.modelDefaults handler');
    assertDefined(save, 'settings.setModelDefaults handler');

    await save({ model: { provider: 'codex-agent', model: 'gpt-6-luna' }, effort: 'medium', fast: true });

    expect(await read()).toEqual({ provider: 'codex-agent', model: 'gpt-6-luna', effort: 'medium', fast: true });
    const config = await readFile(path.join(home, 'config.yaml'), 'utf8');
    expect(config).toContain('default: codex-agent');
    expect(config).toContain('model: gpt-6-luna');
    expect(config).toContain('effort: medium');
    expect(config).toContain('fast: true');
  });
});

describe('settings.providers', () => {
  const previousHome = process.env.MOXXY_HOME;
  let home: string;

  beforeEach(async () => {
    home = await mkdtemp(path.join(tmpdir(), 'moxxy-settings-'));
    process.env.MOXXY_HOME = home;
  });

  afterEach(async () => {
    if (previousHome === undefined) delete process.env.MOXXY_HOME;
    else process.env.MOXXY_HOME = previousHome;
    await removeDir(home);
  });

  it("carries an agent connection's name and the last check of its CLI", async () => {
    const agentCli = {
      state: 'update-available',
      command: 'codex',
      installed: '0.155.1',
      latest: '0.162.1',
      minimum: '0.155.1',
      checkedAt: 1,
      signedIn: true,
      account: 'ChatGPT',
    };
    const info = {
      activeProvider: 'codex-agent',
      readyProviders: ['codex-agent'],
      providers: [{ name: 'codex-agent', models: [], authKind: 'oauth', agentName: 'Codex', agentCli }],
    };
    const pool = { activeWorkspaceId: () => 'w1', get: () => ({ remote: () => ({ getInfo: () => info }) }) };
    const handlers = new Map<string, Handler>();
    setActiveBus({ handle: (channel: string, fn: Handler) => void handlers.set(channel, fn) } as never);
    registerSettingsHandlers(pool as never);
    const providers = handlers.get('settings.providers');
    assertDefined(providers, 'settings.providers handler');

    expect(await providers({}, undefined)).toEqual([
      expect.objectContaining({ name: 'codex-agent', agentName: 'Codex', agentCli }),
    ]);
  });

  it('lists the agent connections from this computer while no runner is up, so one can be installed', async () => {
    const pool = { activeWorkspaceId: () => 'w1', get: () => ({ remote: () => null }) };
    const handlers = new Map<string, Handler>();
    setActiveBus({ handle: (channel: string, fn: Handler) => void handlers.set(channel, fn) } as never);
    registerSettingsHandlers(pool as never, {
      agentConnectionsWithoutRunner: () =>
        agentConnectionsWithoutRunner((desc) => checkAgentCli(desc, { home, pathEnv: '' }, { latest: async () => null })),
    });
    const providers = handlers.get('settings.providers');
    assertDefined(providers, 'settings.providers handler');

    expect(await providers({}, undefined)).toEqual([
      expect.objectContaining({ name: 'claude-code', agentCli: expect.objectContaining({ state: 'missing' }) }),
      expect.objectContaining({ name: 'codex-agent', agentCli: expect.objectContaining({ state: 'missing' }) }),
      expect.objectContaining({ name: 'opencode', agentCli: expect.objectContaining({ state: 'missing' }) }),
      expect.objectContaining({ name: 'antigravity', agentCli: expect.objectContaining({ state: 'missing' }) }),
    ]);
  });
});

describe('settings.skillHomeFolders', () => {
  const previous = { home: process.env.HOME, userProfile: process.env.USERPROFILE, moxxyHome: process.env.MOXXY_HOME };
  let home: string;

  beforeEach(async () => {
    home = await mkdtemp(path.join(tmpdir(), 'moxxy-settings-'));
    // os.homedir() reads HOME on macOS and Linux, USERPROFILE on Windows.
    process.env.HOME = process.env.USERPROFILE = home;
    process.env.MOXXY_HOME = path.join(home, '.moxxy');
    await mkdir(path.join(home, '.claude', 'skills', 'from-claude'), { recursive: true });
    await writeFile(path.join(home, '.claude', 'skills', 'from-claude', 'SKILL.md'), '---\nname: from-claude\ndescription: d\n---\n');
  });

  afterEach(async () => {
    for (const [key, value] of [['HOME', previous.home], ['USERPROFILE', previous.userProfile]] as const) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    if (previous.moxxyHome === undefined) delete process.env.MOXXY_HOME;
    else process.env.MOXXY_HOME = previous.moxxyHome;
    await removeDir(home);
  });

  it('is off on a new install, so the Skills view leaves ~/.claude/skills out', async () => {
    const handlers = captureHandlers();
    expect(await handlers.get('settings.skillHomeFolders')?.()).toBe(false);
    expect(await handlers.get('settings.skills')?.()).toEqual([]);
  });

  it('turning it on saves the config, restarts the runners so they load the skills, and lists them', async () => {
    let restarts = 0;
    const handlers = new Map<string, Handler>();
    setActiveBus({ handle: (channel: string, fn: Handler) => void handlers.set(channel, fn) } as never);
    registerSettingsHandlers({} as never, { restartRunners: async () => void restarts++ });

    await handlers.get('settings.setSkillHomeFolders')?.({ enabled: true });

    expect(restarts).toBe(1);
    expect(await handlers.get('settings.skillHomeFolders')?.()).toBe(true);
    expect(await readFile(path.join(home, '.moxxy', 'config.yaml'), 'utf8')).toContain('includeHomeFolders: true');
    expect(await handlers.get('settings.skills')?.()).toEqual([
      expect.objectContaining({ name: 'from-claude/SKILL.md', source: 'claude' }),
    ]);
  });
});

describe('settings.skills for a chosen workspace', () => {
  const previous = { home: process.env.HOME, userProfile: process.env.USERPROFILE, moxxyHome: process.env.MOXXY_HOME };
  let home: string;

  beforeEach(async () => {
    home = await mkdtemp(path.join(tmpdir(), 'moxxy-settings-'));
    // os.homedir() reads HOME on macOS and Linux, USERPROFILE on Windows.
    process.env.HOME = process.env.USERPROFILE = home;
    process.env.MOXXY_HOME = path.join(home, '.moxxy');
    for (const ws of ['one', 'two']) {
      await mkdir(path.join(home, ws, '.agents', 'skills', `skill-${ws}`), { recursive: true });
      await writeFile(path.join(home, ws, '.agents', 'skills', `skill-${ws}`, 'SKILL.md'), `---\nname: skill-${ws}\ndescription: in ${ws}\n---\nbody ${ws}`);
    }
  });

  afterEach(async () => {
    for (const [key, value] of [['HOME', previous.home], ['USERPROFILE', previous.userProfile]] as const) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    if (previous.moxxyHome === undefined) delete process.env.MOXXY_HOME;
    else process.env.MOXXY_HOME = previous.moxxyHome;
    await removeDir(home);
  });

  it("lists and reads the skills of the workspace picked in the Skills view, the active one when none is picked", async () => {
    const handlers = new Map<string, Handler>();
    setActiveBus({ handle: (channel: string, fn: Handler) => void handlers.set(channel, fn) } as never);
    const cwds: Record<string, string> = { w1: path.join(home, 'one'), w2: path.join(home, 'two') };
    registerSettingsHandlers({} as never, { workspaceCwd: async (id) => cwds[id ?? 'w1'] });

    expect(await handlers.get('settings.skills')?.({ workspaceId: 'w2' })).toEqual([
      expect.objectContaining({ name: 'skill-two/SKILL.md', scope: 'workspace' }),
    ]);
    expect(await handlers.get('settings.skills')?.()).toEqual([
      expect.objectContaining({ name: 'skill-one/SKILL.md', scope: 'workspace' }),
    ]);
    expect(
      await handlers.get('settings.readSkill')?.({ name: 'skill-two/SKILL.md', source: 'agents', scope: 'workspace', workspaceId: 'w2' }),
    ).toContain('body two');
    await expect(handlers.get('settings.skills')?.({ workspaceId: 'gone' })).resolves.toEqual([]);
  });
});
