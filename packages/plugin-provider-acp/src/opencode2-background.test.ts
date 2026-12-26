/**
 * What OpenCode 2 runs in the background of a conversation, end to end: a real
 * Moxxy session and loop, the real plugin and the connection it reports on.
 * OpenCode itself is the stand-in, shaped as OpenCode 2.6.7 reports.
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AGENT_CONNECTION_PLUGIN_ID } from '@moxxy/sdk';
import { collectTurn, type Session } from '@moxxy/core';
import { createFakeSession } from '@moxxy/testing';
import { defaultModePlugin } from '@moxxy/mode-default';
import { AgentSessionPool } from '@moxxy/agent-connection-kit';
import { removeDirSync } from '@moxxy/vitest-preset/fs';
import { AcpAgentProvider } from './agent-provider.js';
import type { AcpAgentSession } from './acp-session.js';
import { FakeOpenCode, type FakeOpenCodeServer, type FakeTurn, type OpenCodeScene } from './fake-opencode.testkit.js';

const PARENT = 'ses_1';
const CHILD = 'ses_child';
const LABEL = 'inspect folder';

const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

function folder(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'moxxy-opencode2-'));
  cleanups.push(() => removeDirSync(dir));
  return dir;
}

function connect(scene: OpenCodeScene) {
  const opencode = new FakeOpenCode(scene, { pluginHome: folder() });
  const pool = new AgentSessionPool<AcpAgentSession>({ limit: 4 });
  const provider = new AcpAgentProvider({
    startAgent: opencode.start,
    readRules: opencode.readRules,
    readMcpServers: opencode.readMcpServers,
    readSkillNames: async () => [],
    sessions: pool,
    model: 'opencode/big-pickle',
  });
  const session = createFakeSession({ provider, cwd: '/work/app' });
  session.pluginHost.registerStatic(defaultModePlugin);
  session.setPermissionResolver({ name: 'allow-all', check: async () => ({ mode: 'allow' }) });
  cleanups.push(() => session.close(), () => pool.closeAll());
  return { opencode, session, agent: () => pool.inUse(String(session.id)) };
}

/** OpenCode answers a call of its own while what it started works on: on ACP the call, to its plugins what does it. */
function leaves(turn: FakeTurn, tool: string, input: Record<string, unknown>, answer: string, metadata: Record<string, unknown>, between: () => void): void {
  const call = { toolCallId: 'call_1', title: tool, kind: tool === 'shell' ? 'execute' : 'other' };
  const { plugins } = turn.server;
  turn.server.update(turn.session, { sessionUpdate: 'tool_call', ...call, name: tool, status: 'pending', rawInput: {} });
  plugins.emit('session.tool.input.started', { sessionID: PARENT, id: 'call_1', name: tool });
  plugins.emit('session.tool.called', { sessionID: PARENT, id: 'call_1', input });
  turn.server.update(turn.session, { sessionUpdate: 'tool_call_update', ...call, status: 'in_progress', rawInput: input });
  between();
  plugins.emit('session.tool.success', { sessionID: PARENT, id: 'call_1', metadata: { ...metadata, status: 'running' }, content: [{ type: 'text', text: answer }] });
  turn.server.update(turn.session, { sessionUpdate: 'tool_call_update', ...call, status: 'completed', content: [{ type: 'content', content: { type: 'text', text: answer } }] });
}

const startsHelper: OpenCodeScene = async (turn) => {
  leaves(turn, 'subagent', { description: LABEL, prompt: 'List the files.', agent: 'general' }, `The subagent is working in the background (sessionID: ${CHILD}).`, { sessionID: CHILD }, () => {
    turn.server.plugins.emit('session.created', { sessionID: CHILD, parentID: PARENT, title: LABEL, agent: 'general' });
    turn.server.plugins.emit('session.tool.progress', { sessionID: PARENT, id: 'call_1', metadata: { sessionID: CHILD } });
  });
  turn.server.plugins.working.add(CHILD);
  turn.server.plugins.emit('session.execution.started', { sessionID: CHILD });
  turn.say('STARTED');
};

const startsCommand = (file: string): OpenCodeScene => async (turn) => {
  leaves(turn, 'shell', { command: 'npm run dev', background: true }, 'Command moved to the background (shell ID: sh_1).', { shellID: 'sh_1' }, () =>
    turn.server.plugins.emit('shell.created', { info: { id: 'sh_1', command: 'npm run dev', file, pid: 0, metadata: { sessionID: PARENT } } }),
  );
  turn.say('STARTED');
};

const HELPER_RESULT = { source: 'subagent', childID: CHILD, state: 'completed' };
/** OpenCode gives the conversation the result of background work. */
const hands = (server: FakeOpenCodeServer, metadata: Record<string, unknown>) =>
  server.plugins.emit('session.inbox.enqueued', { sessionID: PARENT, item: { type: 'synthetic', payload: { text: 'the result', metadata } } });

/** OpenCode gives the conversation a result and goes on with it by itself; the model takes a moment to answer. */
async function goesOnWith(server: FakeOpenCodeServer, result: Record<string, unknown>, answer: string): Promise<void> {
  hands(server, result);
  server.plugins.emit('session.execution.started', { sessionID: PARENT });
  await new Promise((resolve) => setTimeout(resolve, 30));
  server.update(server.session, { sessionUpdate: 'agent_message_chunk', messageId: 'own', content: { type: 'text', text: answer } });
  server.plugins.emit('session.execution.succeeded', { sessionID: PARENT });
}

const recorded = (session: Session, subtype: string) =>
  session.log.ofType('plugin_event').filter((e) => e.subtype === subtype).map((e) => e.payload as Record<string, unknown>);
const workEnds = (session: Session) =>
  session.log.ofType('plugin_event').filter((e) => e.pluginId === AGENT_CONNECTION_PLUGIN_ID && e.subtype === 'background_work_ended').map((e) => e.payload);
const ownTurns = (session: Session) => session.log.ofType('user_prompt').filter((e) => e.origin?.kind === 'agent');
const saidIn = (session: Session, turnId: string | undefined) =>
  session.log.slice().flatMap((e) => (e.type === 'assistant_message' && e.source === 'model' && e.turnId === turnId ? [e.content] : []));
const work = (session: Session) => session.getInfo().backgroundWork;

describe('a subagent OpenCode 2 runs', () => {
  it('is listed while it works, with its steps as they happen, and the turn OpenCode starts with its result is shown', async () => {
    const { opencode, session, agent } = connect(startsHelper);
    const first = await collectTurn(session, 'Start a helper');
    const { plugins } = opencode.last;

    expect(first.filter((e) => e.type === 'plugin_event' && e.subtype === 'subagent_completed')).toEqual([]);
    await vi.waitFor(() => expect(work(session)).toEqual([{ id: 'call_1', kind: 'agent', label: LABEL }]));
    expect(agent()).toBe('its agent works in the background');

    plugins.emit('session.tool.input.started', { sessionID: CHILD, id: 'call_c', name: 'read' });
    plugins.emit('session.tool.called', { sessionID: CHILD, id: 'call_c', input: { path: 'a.txt' } });
    plugins.emit('session.text.ended', { sessionID: CHILD, text: 'Two files.' });
    await vi.waitFor(() => expect(recorded(session, 'subagent_message')).toEqual([expect.objectContaining({ childSessionId: 'call_1', text: 'Two files.' })]));
    expect(recorded(session, 'subagent_tool_call')).toEqual([expect.objectContaining({ childSessionId: 'call_1', name: 'Read', input: { file_path: 'a.txt' } })]);

    plugins.emit('session.execution.succeeded', { sessionID: CHILD });
    await goesOnWith(opencode.last, HELPER_RESULT, 'There are two files.');

    await vi.waitFor(() => expect(saidIn(session, ownTurns(session)[0]?.turnId)).toEqual(['There are two files.']));
    expect(ownTurns(session)).toEqual([expect.objectContaining({ origin: { kind: 'agent', name: `${LABEL} finished in the background`, workId: 'call_1' } })]);
    expect(recorded(session, 'subagent_completed')).toEqual([expect.objectContaining({ childSessionId: 'call_1', text: 'Two files.' })]);
    expect(work(session)).toEqual([]);
    expect(opencode.last.sent('session/prompt')).toHaveLength(1);
    await vi.waitFor(() => expect(agent()).toBeUndefined());
  });

  it('names the turn OpenCode starts after the current one with a result that came during it', async () => {
    const { opencode, session } = connect(async (turn) => {
      await startsHelper(turn);
      turn.server.plugins.emit('session.execution.succeeded', { sessionID: CHILD });
      hands(turn.server, HELPER_RESULT);
      await vi.waitFor(() => expect(recorded(session, 'subagent_completed')).toHaveLength(1));
    });
    await collectTurn(session, 'Start a helper');
    expect(ownTurns(session)).toEqual([]);

    opencode.last.update(opencode.last.session, { sessionUpdate: 'agent_message_chunk', messageId: 'own', content: { type: 'text', text: 'It is done.' } });
    await vi.waitFor(() => expect(saidIn(session, ownTurns(session)[0]?.turnId)).toEqual(['It is done.']));
    expect(ownTurns(session)[0]).toMatchObject({ origin: { name: `${LABEL} finished in the background`, workId: 'call_1' } });
  });

  it('is stopped by the person', async () => {
    const { opencode, session } = connect(startsHelper);
    await collectTurn(session, 'Start a helper');
    const { plugins } = opencode.last;
    await vi.waitFor(() => expect(work(session)).toHaveLength(1));

    expect(await session.stopBackgroundWork('call_9')).toBe(false);
    expect(await session.stopBackgroundWork('call_1')).toBe(true);
    expect(plugins.interrupted).toEqual([CHILD]);
    plugins.emit('session.execution.interrupted', { sessionID: CHILD });

    await vi.waitFor(() => expect(work(session)).toEqual([]));
    expect(recorded(session, 'subagent_completed')).toEqual([expect.objectContaining({ childSessionId: 'call_1', stopReason: 'stopped' })]);
  });
});

describe('a command OpenCode 2 leaves running', () => {
  it('is listed with what it prints while it runs, and its end with it', async () => {
    const file = path.join(folder(), 'sh_1.out');
    writeFileSync(file, 'compiling\n');
    const { opencode, session } = connect(startsCommand(file));
    const turn = await collectTurn(session, 'Start the server');
    expect(turn.find((e) => e.type === 'tool_call_requested')).toMatchObject({ name: 'Bash', input: { command: 'npm run dev', background: true } });
    await vi.waitFor(() => expect(work(session)).toEqual([{ id: 'sh_1', kind: 'command', label: 'npm run dev' }]));

    expect(await session.readBackgroundOutput('sh_1')).toBe('compiling\n');
    writeFileSync(file, 'compiling\nready on 5173\n');
    expect(await session.readBackgroundOutput('sh_1')).toBe('compiling\nready on 5173\n');
    expect(await session.readBackgroundOutput('call_1')).toBeNull();

    opencode.last.plugins.emit('shell.exited', { id: 'sh_1', status: 'exited', exit: 1 });
    await vi.waitFor(() => expect(work(session)).toEqual([]));
    expect(workEnds(session)).toEqual([expect.objectContaining({ id: 'sh_1', kind: 'command', label: 'npm run dev', status: 'failed', output: 'compiling\nready on 5173\n' })]);

    await goesOnWith(opencode.last, { source: 'shell', shellID: 'sh_1', state: 'completed' }, 'The server stopped.');
    await vi.waitFor(() => expect(saidIn(session, ownTurns(session)[0]?.turnId)).toEqual(['The server stopped.']));
    expect(ownTurns(session)[0]).toMatchObject({ origin: { name: 'npm run dev failed in the background', workId: 'sh_1' } });
  });
});

describe('an OpenCode 2 whose plugin is gone', () => {
  it('lists nothing it no longer hears of, still counts as in use, and opens no turn it could not end', async () => {
    const { opencode, session, agent } = connect(startsCommand(path.join(folder(), 'none.out')));
    await collectTurn(session, 'Start the server');
    await vi.waitFor(() => expect(work(session)).toHaveLength(1));

    opencode.last.plugins.unload();
    await vi.waitFor(() => expect(work(session)).toEqual([]));

    expect(agent()).toBe('its agent may still work in the background');
    opencode.last.update(opencode.last.session, { sessionUpdate: 'agent_message_chunk', messageId: 'own', content: { type: 'text', text: 'late' } });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(ownTurns(session)).toEqual([]);
  });
});
