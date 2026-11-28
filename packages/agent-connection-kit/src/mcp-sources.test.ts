import { removeDir } from '@moxxy/vitest-preset/fs';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { agentMcpSources, loadMcpSourceChoices, mcpSourceChoices, routeMcpServers, setMcpSourceChoice, type AgentMcpServer } from './mcp-sources.js';

afterEach(() => vi.unstubAllEnvs());

const working = (name: string): AgentMcpServer => ({ name, status: 'working' });
const tools = [{ name: 'mcp__godot-ai__session_manage' }, { name: 'mcp__notes__list' }, { name: 'web_fetch' }];

describe('routeMcpServers', () => {
  it('leaves a server the agent has to the agent, and hides only what the person moved to Moxxy', () => {
    const own = [working('Godot-AI'), working('notes'), working('agent-only')];
    const route = routeMcpServers(own, tools, ['godot-ai', 'agent-only']);
    expect(route.native).toEqual(['notes', 'agent-only']);
    expect(route.hidden).toEqual(['Godot-AI']);
    expect(route.overlapping).toEqual(['Godot-AI', 'notes']);
    expect(route.fallback).toEqual([]);
  });

  it('lends Moxxy’s copy when the agent’s own server does not work, without hiding it', () => {
    const route = routeMcpServers([{ name: 'Godot-AI', status: 'broken' }, working('notes')], tools, []);
    expect(route.native).toEqual(['notes']);
    expect(route.hidden).toEqual([]);
    expect(route.fallback).toEqual(['Godot-AI']);
  });

  it('counts a server whose state is unknown as working, as before', () => {
    const route = routeMcpServers([{ name: 'notes', status: 'unknown' }], tools, []);
    expect(route.native).toEqual(['notes']);
    expect(route.fallback).toEqual([]);
  });

  it('keeps a broken server the agent alone has: Moxxy has nothing to lend for it', () => {
    const route = routeMcpServers([{ name: 'agent-only', status: 'broken' }], tools, []);
    expect(route.native).toEqual(['agent-only']);
    expect(route.fallback).toEqual([]);
  });
});

describe('mcpSourceChoices', () => {
  it('lists the agent’s servers Moxxy also has, with the source each new chat uses', () => {
    const own = [working('Godot-AI'), { name: 'notes', status: 'broken' as const }, working('agent-only')];
    expect(mcpSourceChoices(['godot-ai', 'notes', 'moxxy-only'], own, tools, ['godot-ai'])).toEqual([
      { name: 'godot-ai', source: 'moxxy', selectable: true },
      { name: 'notes', source: 'moxxy', selectable: true, ownBroken: true },
    ]);
  });

  it('marks an entry Moxxy offers no tools for as not selectable', () => {
    expect(mcpSourceChoices(['agent-only'], [working('agent-only')], tools, [])).toEqual([
      { name: 'agent-only', source: 'agent', selectable: false },
    ]);
  });
});

describe('the person’s choices', () => {
  it('are remembered across writes, and moving back to the agent forgets them', async () => {
    const home = await mkdtemp(path.join(tmpdir(), 'mcp-source-'));
    vi.stubEnv('MOXXY_HOME', home);
    try {
      expect(await loadMcpSourceChoices()).toEqual([]);
      await Promise.all([setMcpSourceChoice('Godot-AI', 'moxxy'), setMcpSourceChoice('notes', 'moxxy')]);
      await setMcpSourceChoice('notes', 'agent');
      expect(await loadMcpSourceChoices()).toEqual(['godot-ai']);
    } finally {
      await removeDir(home);
    }
  });
});

describe('agentMcpSources', () => {
  const chat = (own: AgentMcpServer[] | undefined) => ({ ownMcp: () => own, mcpSourceFor: (name: string) => (name === 'notes' ? ('agent' as const) : undefined) });

  it('reads the open chat’s view of the agent’s servers, with the copy that chat uses', async () => {
    const readOwn = vi.fn(async () => null);
    const sources = agentMcpSources({ agent: 'Agent', chat: () => chat([working('notes')]), readOwn });

    expect(await sources.list({ cwd: '/w', names: ['notes'], tools, sessionId: 's1' })).toEqual([{ name: 'notes', source: 'agent', selectable: true, currentSource: 'agent' }]);
    expect(readOwn).not.toHaveBeenCalled();
  });

  it('asks the agent when no chat looked yet, and cannot say when the agent cannot', async () => {
    const readOwn = vi.fn(async (_cwd: string) => [working('notes')]);
    const sources = agentMcpSources({ agent: 'Agent', chat: () => chat(undefined), readOwn });
    expect(await sources.list({ cwd: '/w', names: ['notes'], tools, sessionId: 's1' })).toEqual([{ name: 'notes', source: 'agent', selectable: true, currentSource: 'agent' }]);
    expect(readOwn).toHaveBeenCalledWith('/w');

    const silent = agentMcpSources({ agent: 'Agent', chat: () => undefined, readOwn: async () => null });
    expect(await silent.list({ cwd: '/w', names: ['notes'], tools })).toBeNull();
    expect(await silent.list({ cwd: '/w', names: [], tools })).toEqual([]);
  });
});
