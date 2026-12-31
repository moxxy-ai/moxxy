/**
 * The Codex agent connection, end to end: a real Moxxy session and loop drive
 * `agentStep`, and Codex itself is the stand-in at the `codex app-server`
 * boundary (fake-codex.testkit.ts). Nothing between them is replaced.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod/v3';
import {
  AGENT_CONNECTION_PLUGIN_ID,
  AGENT_GOAL_SUBTYPE,
  QUESTION_ASKED,
  QUESTION_CLOSED_AGENT_WENT_ON,
  QUESTION_CLOSED_NEW_MESSAGE,
  QUESTION_RESOLVED,
  agentSessionReplacedNotice,
  autoApproveFromEvents,
  definePlugin,
  defineProvider,
  defineTool,
  type MoxxyEvent,
  type PermissionResolver,
  type QuestionItem,
  type Skill,
  type ToolDef,
} from '@moxxy/sdk';
import { buildSynthesizeSkillPlugin, collectTurn, type Session } from '@moxxy/core';
import { FakeProvider, addFakeProvider, createFakeSession, hurryPauses, textReply } from '@moxxy/testing';
import { defaultModePlugin } from '@moxxy/mode-default';
import { planModePlugin } from '@moxxy/mode-plan';
import { goalModePlugin } from '@moxxy/mode-goal';
import { AgentSessionPool } from '@moxxy/agent-connection-kit';
import { CODEX_AGENT_STARTER_MODEL, CodexAgentProvider, codexAgentModels } from './agent-provider.js';
import { toolsLentToCodex, type CodexAgentSession } from './codex-session.js';
import { FakeCodex, type CodexScene, type FakeCodexDefaults, type FakeCodexTurn, type FakeSubagent } from './fake-codex.testkit.js';

const sessions: Session[] = [];
const pools: AgentSessionPool<CodexAgentSession>[] = [];
let normalPauses = (): void => undefined;
afterEach(async () => {
  normalPauses();
  await Promise.all(pools.splice(0).map((pool) => pool.closeAll()));
  await Promise.all(sessions.splice(0).map((session) => session.close()));
});

function connect(scene: CodexScene, defaults: FakeCodexDefaults = {}) {
  const codex = new FakeCodex(scene, defaults);
  const pool = new AgentSessionPool<CodexAgentSession>({ limit: 4 });
  pools.push(pool);
  const provider = new CodexAgentProvider({ startAppServer: codex.start, sessions: pool });
  const session = createFakeSession({ provider, cwd: '/work/app' });
  sessions.push(session);
  session.pluginHost.registerStatic(defaultModePlugin);
  return { codex, session, provider, pool };
}

const said = (events: ReadonlyArray<MoxxyEvent>) =>
  events.flatMap((e) => (e.type === 'assistant_message' && e.source === 'model' ? [e.content] : []));
const replacedNotices = (events: ReadonlyArray<MoxxyEvent>) => events.flatMap((event) => agentSessionReplacedNotice(event) ?? []);
const autoApproveOf = (session: Session) => autoApproveFromEvents(session.log.ofType('plugin_event'));
const denyAll: PermissionResolver = { name: 'deny-all', check: async () => ({ mode: 'deny', reason: 'the person said no' }) };
const allowAll: PermissionResolver = { name: 'allow-all', check: async () => ({ mode: 'allow' }) };
const ASKING = { approvalPolicy: 'on-request', sandbox: { type: 'readOnly', networkAccess: false } } as const;
/**
 * Moxxy's asking on a Codex set up never to ask: Codex holds each command and edit for the person,
 * whatever the model decides. The sandbox lets the workspace be edited, so the model, told only
 * what it may read, does not decline a change before Codex can ask.
 */
const MOXXY_ASKING = {
  approvalPolicy: 'untrusted',
  sandbox: { type: 'workspaceWrite', writableRoots: [], networkAccess: false, excludeTmpdirEnvVar: false, excludeSlashTmp: false },
} as const;

describe('a turn on the Codex agent connection', () => {
  it("starts Codex in the conversation folder with only Moxxy's MCP server and Codex's checklist added, and shows what Codex did", async () => {
    const { codex, session } = connect(async (turn) => {
      await turn.run('echo spike-ok', 'spike-ok\n');
      turn.usage(1200, 40, 1000);
      turn.say(`You said: ${turn.text}`);
    });

    const events = await collectTurn(session, 'Run echo spike-ok');

    const server = codex.last;
    expect(server.sent('initialize')[0]).toMatchObject({ clientInfo: { name: 'moxxy' }, capabilities: { experimentalApi: true } });
    expect(server.notifications).toContain('thread/started');
    const [start] = server.sent('thread/start');
    // Codex runs as the person set it up: no instructions, policy or sandbox of Moxxy's, on the
    // model the person picked in Moxxy. Its checklist tool, off by default since Codex 0.152, is on
    // so the step list shows.
    expect(Object.keys(start ?? {}).sort()).toEqual(['config', 'cwd', 'model']);
    expect(start).toMatchObject({ cwd: '/work/app', model: CODEX_AGENT_STARTER_MODEL, config: { mcp_servers: { moxxy: { url: expect.stringMatching(/^http:\/\/127\.0\.0\.1:\d+\/mcp$/) } }, 'tools.update_plan.enabled': true } });
    expect(server.sent('turn/start')[0]).toMatchObject({ threadId: 'thread-1', input: [{ type: 'text', text: 'Run echo spike-ok', text_elements: [] }] });
    expect(events).toContainEqual(expect.objectContaining({ type: 'tool_call_requested', name: 'Bash', input: { command: 'echo spike-ok', cwd: '/work/app' }, executedBy: 'provider' }));
    expect(events).toContainEqual(expect.objectContaining({ type: 'tool_result', ok: true, output: 'spike-ok\n' }));
    expect(said(events)).toEqual(['You said: Run echo spike-ok']);
    expect(events).toContainEqual(expect.objectContaining({ type: 'provider_response', inputTokens: 200, outputTokens: 40, cacheReadTokens: 1000 }));
    expect(events).toContainEqual(expect.objectContaining({ type: 'plugin_event', subtype: 'agent_session', payload: expect.objectContaining({ sessionId: 'thread-1' }) }));
  });

  it("leaves Codex's checklist as the person set it in their Codex config", async () => {
    const { codex, session } = connect(async (turn) => turn.say('ok'), { planTool: false });

    await collectTurn(session, 'hi');

    const [start] = codex.last.sent('thread/start');
    expect(start).toMatchObject({ config: { mcp_servers: { moxxy: expect.anything() } } });
    expect(start ? Object.keys(start.config as object) : []).toEqual(['mcp_servers']);
  });

  it("records Codex's checklist as a step list each time Codex changes it", async () => {
    const { session } = connect(async (turn) => {
      turn.server.notify('turn/plan/updated', { threadId: turn.threadId, turnId: turn.id, explanation: null, plan: [{ step: 'Create a.txt', status: 'inProgress' }] });
      turn.server.notify('turn/plan/updated', { threadId: turn.threadId, turnId: turn.id, explanation: null, plan: [{ step: 'Create a.txt', status: 'completed' }] });
      turn.say('done');
    });

    const events = await collectTurn(session, 'make a.txt');

    const lists = events.flatMap((e) => (e.type === 'tool_result' && e.ok ? [(e.output as { display?: { steps?: unknown } }).display?.steps] : []));
    expect(lists).toEqual([[{ text: 'Create a.txt', status: 'in_progress' }], [{ text: 'Create a.txt', status: 'completed' }]]);
    expect(events.filter((e) => e.type === 'tool_call_requested').map((e) => e.type === 'tool_call_requested' && e.name)).toEqual(['update_plan', 'update_plan']);
  });

  it("keeps the turn going while a subagent's own thread starts and finishes a turn", async () => {
    const { session } = connect(async (turn) => {
      const child = { threadId: 'thread-child', turn: { id: 'turn-child', items: [], status: 'inProgress', error: null } };
      turn.server.notify('turn/started', child);
      turn.server.notify('turn/completed', { ...child, turn: { ...child.turn, status: 'completed' } });
      await turn.run('echo after', 'after\n');
      turn.say('The subagent found two files.');
    });

    const events = await collectTurn(session, 'ask a subagent');

    expect(said(events)).toEqual(['The subagent found two files.']);
  });

  it("shows a subagent Codex starts as a subagent, with the tools it runs in its own thread and its answer", async () => {
    const { session } = connect(async (turn) => {
      const activity = (kind: string) => ({ threadId: turn.threadId, turnId: turn.id, item: { type: 'subAgentActivity', id: `act-${kind}`, kind, agentThreadId: 'thread-child', agentPath: '/root/inspect_folder' } });
      const child = { threadId: 'thread-child', turnId: 'turn-child' };
      turn.server.notify('item/started', activity('started'));
      turn.server.notify('item/completed', { ...child, item: { type: 'commandExecution', id: 'exec-c', command: 'ls', cwd: '/work/app', status: 'completed', aggregatedOutput: 'a.txt', exitCode: 0 } });
      turn.server.notify('item/completed', { ...child, item: { type: 'agentMessage', id: 'msg-c', text: 'One file: a.txt.', phase: 'final_answer' } });
      turn.server.notify('item/started', activity('completed'));
      turn.say('The subagent found a.txt.');
    });

    const events = await collectTurn(session, 'ask a subagent');

    const subagents = events.flatMap((e) => (e.type === 'plugin_event' && e.pluginId === '@moxxy/subagents' ? [[e.subtype, e.payload]] : []));
    expect(subagents).toEqual([
      ['subagent_started', expect.objectContaining({ childSessionId: 'thread-child', label: 'inspect folder' })],
      ['subagent_tool_call', expect.objectContaining({ childSessionId: 'thread-child', name: 'Bash', input: { command: 'ls', cwd: '/work/app' } })],
      ['subagent_completed', expect.objectContaining({ childSessionId: 'thread-child', text: 'One file: a.txt.' })],
    ]);
    expect(events.filter((e) => e.type === 'tool_call_requested')).toEqual([]);
    expect(said(events)).toEqual(['The subagent found a.txt.']);
  });

  it('opens the thread on the model the person picked, so Codex never switches models before the first turn', async () => {
    // A thread opened on the config's model and switched before the turn carries Codex's
    // model-switch instructions in every later request.
    const { codex, session } = connect(async (turn) => turn.say(turn.thread.model), { model: 'gpt-6.1-sol' });

    const events = await collectTurn(session, 'which model?');

    expect(codex.last.sent('thread/start')[0]).toMatchObject({ model: CODEX_AGENT_STARTER_MODEL });
    expect(codex.last.sent('thread/settings/update').some((update) => 'model' in update)).toBe(false);
    expect(said(events)).toEqual([CODEX_AGENT_STARTER_MODEL]);
  });

  it('switches the thread to another model the person picks later in the conversation', async () => {
    const { codex, session } = connect(async (turn) => turn.say(turn.thread.model));
    const other = codexAgentModels[1]?.id;

    await collectTurn(session, 'first');
    const events = await collectTurn(session, 'second', { model: other });

    expect(codex.last.sent('thread/settings/update').filter((update) => 'model' in update)).toEqual([expect.objectContaining({ model: other })]);
    expect(said(events)).toEqual([other]);
  });

  it('runs Codex on its fast tier while fast mode is on, and on its own tier again when it is off', async () => {
    // Codex names its standard tier `default`.
    const { codex, session } = connect(async (turn) => turn.say(turn.thread.serviceTier ?? 'default'), { serviceTier: 'default' });

    session.fast = true;
    const fast = await collectTurn(session, 'quick');
    session.fast = false;
    const normal = await collectTurn(session, 'slow');

    const updates = codex.last.sent('thread/settings/update');
    expect(updates[0]).toMatchObject({ serviceTier: 'priority' });
    expect(updates[1]).toMatchObject({ serviceTier: null });
    expect(updates).toHaveLength(2);
    expect([...said(fast), ...said(normal)]).toEqual(['priority', 'default']);
  });

  it('leaves a Codex set up for its fast tier on it', async () => {
    const { codex, session } = connect(async (turn) => turn.say(turn.thread.serviceTier ?? 'standard'), { serviceTier: 'priority' });

    const events = await collectTurn(session, 'quick');

    expect(codex.last.sent('thread/settings/update')[0]).not.toHaveProperty('serviceTier');
    expect(said(events)).toEqual(['priority']);
  });

  it('keeps the same thread for the next message of the conversation', async () => {
    const { codex, session } = connect(async (turn) => turn.say(turn.text === 'first' ? 'one' : 'two'));

    await collectTurn(session, 'first');
    const second = await collectTurn(session, 'second');

    expect(codex.servers).toHaveLength(1);
    expect(codex.last.sent('thread/start')).toHaveLength(1);
    expect(codex.last.sent('turn/start')).toHaveLength(2);
    expect(said(second)).toEqual(['two']);
  });

  it('resumes the thread in a new Codex when the old one was closed and the conversation goes on', async () => {
    const { codex, session, pool } = connect(async (turn) => turn.say('ok'));
    await collectTurn(session, 'remember MARMOT-55');
    await pool.close(String(session.id));

    await collectTurn(session, 'which word?');

    expect(codex.servers).toHaveLength(2);
    expect(codex.servers[0]?.closed).toBe(true);
    expect(codex.last.sent('thread/resume')[0]).toMatchObject({ threadId: 'thread-1', cwd: '/work/app', model: CODEX_AGENT_STARTER_MODEL });
    expect(codex.last.sent('thread/start')).toHaveLength(0);
  });

  // Codex keeps the whole thread itself; sent back, a long thread's history was one message of
  // hundreds of megabytes that the runner read whole and ran out of memory on.
  it('resumes a long thread without Codex sending its history back, and Codex still knows the conversation', async () => {
    const screenshotSized = 'x'.repeat(32 * 1024);
    const { codex, session, pool } = connect(async (turn) =>
      turn.say(turn.text === 'which word?' ? `You said ${turn.thread.history[0]?.slice(0, 9)}` : `${turn.text.slice(-9)} ${screenshotSized}`),
    );
    await collectTurn(session, 'remember MARMOT-55');
    for (let n = 0; n < 3; n += 1) await collectTurn(session, `step ${n}`);
    await pool.close(String(session.id));

    const next = await collectTurn(session, 'which word?');

    const [answer] = codex.last.answered('thread/resume');
    expect(JSON.parse(answer ?? '{}').result.thread).toEqual({ id: 'thread-1' });
    expect(answer?.length).toBeLessThan(4 * 1024);
    expect(said(next)).toEqual(['You said MARMOT-55']);
  });

  // U+2028 is valid raw inside a JSON string and Codex sends it so (a web search title in a
  // thread's history); a reader that ends lines there lost the whole message and the turn waited forever.
  it("shows Codex's answer whole when its text holds a line separator", async () => {
    const answer = `one${String.fromCharCode(0x2028)}two`;
    const { session } = connect(async (turn) => turn.say(answer));

    expect(said(await collectTurn(session, 'hello'))).toEqual([answer]);
  });

  it('goes on in a thread whose earlier answers hold a line separator', async () => {
    const { codex, session, pool } = connect(async (turn) => turn.say(turn.text === 'first' ? `found: E-Commerce Search:${String.fromCharCode(0x2028)}The` : 'ok'));
    await collectTurn(session, 'first');
    await pool.close(String(session.id));

    const next = await collectTurn(session, 'second');

    expect(codex.last.sent('thread/resume')).toHaveLength(1);
    expect(said(next)).toEqual(['ok']);
  });

  it('starts a new thread when Codex no longer has the old one', async () => {
    const { codex, session, pool } = connect(async (turn) => turn.say('ok'));
    await collectTurn(session, 'hello');
    await pool.close(String(session.id));
    codex.saved.clear();

    const events = await collectTurn(session, 'hello again');

    expect(codex.last.sent('thread/start')).toHaveLength(1);
    expect(events).toContainEqual(expect.objectContaining({ subtype: 'agent_session', payload: expect.objectContaining({ sessionId: 'thread-2' }) }));
  });

  it('hears, when the person comes back to it, what the conversation did on another connection meanwhile', async () => {
    const { codex, session, provider } = connect(async (turn) => turn.say('ok'));
    addFakeProvider(session, new FakeProvider({ name: 'stand-in', script: [textReply('Renamed it to orders.')] }));

    await collectTurn(session, 'use port 5433');
    session.providers.setActive('stand-in');
    await collectTurn(session, 'rename the table to orders');
    session.providers.setActive(provider.name);
    await collectTurn(session, 'what did you rename?');
    await collectTurn(session, 'thanks');

    expect(codex.last.sent('thread/start')).toHaveLength(1);
    const [, back, after] = codex.last.sent('turn/start');
    const [note, prompt] = (back?.input ?? []) as Array<{ text: string }>;
    expect(note?.text).toMatch(/another connection/);
    expect(note?.text).toContain('### Turn 2\nPerson: rename the table to orders\nAgent: Renamed it to orders.');
    expect(note?.text).not.toContain('use port 5433');
    expect(prompt?.text).toBe('what did you rename?');
    expect(after?.input).toEqual([{ type: 'text', text: 'thanks', text_elements: [] }]);
  });

  it('hands a new thread the conversation so far when the earlier one is gone, once', async () => {
    const { codex, session, pool } = connect(async (turn) => turn.say('port 5433 it is'));
    await collectTurn(session, 'use port 5433');
    await pool.close(String(session.id));
    codex.saved.clear();

    const events = await collectTurn(session, 'which port?');
    const later = await collectTurn(session, 'thanks');

    expect(replacedNotices(events)).toEqual([expect.stringMatching(/^Codex goes on in a new session because its earlier one no longer exists/)]);
    expect(replacedNotices(later)).toEqual([]);
    const [first, second] = codex.last.sent('turn/start');
    const [note, prompt] = (first?.input ?? []) as Array<{ text: string }>;
    expect(note?.text).toMatch(/^Your earlier session for this conversation is not in use any more/);
    expect(note?.text).toContain('### Turn 1\nPerson: use port 5433\nAgent: port 5433 it is');
    expect(note?.text).not.toContain('which port?');
    expect(prompt?.text).toBe('which port?');
    expect(second?.input).toEqual([{ type: 'text', text: 'thanks', text_elements: [] }]);
  });

  it('hands the conversation over again when Codex did not take the message it came with', async () => {
    const { codex, session, provider } = connect(async (turn) => turn.say('ok'));
    codex.failTurnStarts = 1;
    addFakeProvider(session, new FakeProvider({ name: 'stand-in', script: [textReply('port 5433 it is')] }));
    session.providers.setActive('stand-in');
    await collectTurn(session, 'use port 5433');
    session.providers.setActive(provider.name);

    await collectTurn(session, 'which port?');
    await collectTurn(session, 'and now?');
    await collectTurn(session, 'thanks');

    const [, taken, after] = codex.last.sent('turn/start');
    const [note, prompt] = (taken?.input ?? []) as Array<{ text: string }>;
    expect(note?.text).toContain('### Turn 1\nPerson: use port 5433\nAgent: port 5433 it is');
    expect(prompt?.text).toBe('and now?');
    expect(after?.input).toEqual([{ type: 'text', text: 'thanks', text_elements: [] }]);
  });

  it('hears what it missed in the next message when it did not take the one that told it', async () => {
    const { codex, session, provider } = connect(async (turn) => turn.say('ok'));
    addFakeProvider(session, new FakeProvider({ name: 'stand-in', script: [textReply('Renamed it to orders.')] }));
    await collectTurn(session, 'use port 5433');
    session.providers.setActive('stand-in');
    await collectTurn(session, 'rename the table to orders');
    session.providers.setActive(provider.name);
    codex.failTurnStarts = 1;

    await collectTurn(session, 'add an index');
    await collectTurn(session, 'what was renamed?');
    await collectTurn(session, 'thanks');

    const [, , back, after] = codex.last.sent('turn/start');
    expect((back?.input as Array<{ text: string }>)[0]?.text).toContain('### Turn 2\nPerson: rename the table to orders');
    expect(after?.input).toEqual([{ type: 'text', text: 'thanks', text_elements: [] }]);
  });

  it('hears of a message with the next one when Stop came before Codex had put it into its conversation, and of what went with it', async () => {
    const { codex, session, provider } = connect(async (turn) => turn.say('ok'));
    addFakeProvider(session, new FakeProvider({ name: 'stand-in', script: [textReply('Renamed it to orders.')] }));
    await collectTurn(session, 'hello');
    session.providers.setActive('stand-in');
    await collectTurn(session, 'rename the table to orders');
    session.providers.setActive(provider.name);
    codex.stillGettingReady = 1;
    const stop = new AbortController();
    const stopped = collectTurn(session, 'use port 5433', { signal: stop.signal });
    await expect.poll(() => codex.last.sent('turn/start').length).toBe(2);
    stop.abort();
    await stopped;

    await collectTurn(session, 'which port?');
    await collectTurn(session, 'thanks');

    const [, , next, after] = codex.last.sent('turn/start');
    const [note, prompt] = (next?.input ?? []) as Array<{ text: string }>;
    expect(note?.text).toContain('### Turn 2\nPerson: rename the table to orders\nAgent: Renamed it to orders.');
    expect(note?.text).toContain('### Turn 3\nPerson: use port 5433\nAgent: (this one was for you, and the turn ended before you answered)');
    expect(prompt?.text).toBe('which port?');
    expect(after?.input).toEqual([{ type: 'text', text: 'thanks', text_elements: [] }]);
    // The note goes in front of the message, and not into its turn once more.
    expect(codex.last.sent('turn/steer')).toEqual([]);
  });

  it('is not told again of a message that a hook of the person refused, which would have the hook refuse every later one', async () => {
    const { codex, session } = connect(async (turn) => turn.say('ok'), { refusedByHook: 'SECRET-1' });
    await collectTurn(session, 'hello');

    expect(said(await collectTurn(session, 'the password is SECRET-1'))).toEqual([]);

    expect(said(await collectTurn(session, 'how are you?'))).toEqual(['ok']);
    expect(codex.last.sent('turn/start').at(-1)?.input).toEqual([{ type: 'text', text: 'how are you?', text_elements: [] }]);
  });

  it('counts the tokens Codex used to shorten its context before it had the message', async () => {
    const { session } = connect(
      async (turn) => {
        turn.usage(1200, 40);
        turn.say('ok');
      },
      { shortensFirst: true },
    );

    const events = await collectTurn(session, 'hello');

    expect(events.flatMap((event) => (event.type === 'provider_response' ? [event.outputTokens] : []))).toEqual([740]);
  });

  it('is not told again of a message it had put into its conversation when Stop came', async () => {
    const stop = new AbortController();
    const { codex, session } = connect(async (turn) => {
      if (turn.text === 'use port 5433') {
        stop.abort();
        await new Promise(() => undefined);
      }
      turn.say('ok');
    });
    await collectTurn(session, 'hello');
    await collectTurn(session, 'use port 5433', { signal: stop.signal });

    await collectTurn(session, 'which port?');

    expect(codex.last.sent('turn/start').at(-1)?.input).toEqual([{ type: 'text', text: 'which port?', text_elements: [] }]);
  });

  it('hears each message sent while it works once, as a message of its own', async () => {
    let finish: () => void = () => undefined;
    const working = new Promise<void>((resolve) => (finish = resolve));
    const { codex, session } = connect(async (turn) => {
      turn.say('ok');
      if (turn.text === 'use port 5433') await working;
    });

    const first = collectTurn(session, 'use port 5433');
    await expect.poll(() => said(session.log.slice())).toEqual(['ok']);
    const waiting = ['add an index', 'rename the table'].map((prompt) => collectTurn(session, prompt));
    await expect.poll(() => session.log.ofType('user_prompt')).toHaveLength(3);
    finish();
    await Promise.all([first, ...waiting]);

    const inputs = codex.last.sent('turn/start').map(({ input }) => (input as Array<{ text: string }>).map(({ text }) => text));
    expect(inputs).toEqual([['use port 5433'], ['add an index'], ['rename the table']]);
  });

  it('hears the messages that wait in order and once when Moxxy has a new tool, so that Codex starts again between them', async () => {
    let finish: () => void = () => undefined;
    const working = new Promise<void>((resolve) => (finish = resolve));
    const { codex, session } = connect(async (turn) => {
      turn.say('ok');
      if (turn.text === 'use port 5433') await working;
    });

    const first = collectTurn(session, 'use port 5433');
    await expect.poll(() => said(session.log.slice())).toEqual(['ok']);
    session.pluginHost.registerStatic(definePlugin({ name: 'test-notes', tools: [defineTool({ name: 'note', description: 'Notes a line.', inputSchema: z.object({}), handler: () => 'noted' })] }));
    const waiting = ['add an index', 'rename the table'].map((prompt) => collectTurn(session, prompt));
    await expect.poll(() => session.log.ofType('provider_request')).toHaveLength(3);
    finish();
    await Promise.all([first, ...waiting]);

    const inputs = codex.servers.map((server) => server.sent('turn/start').map(({ input }) => (input as Array<{ text: string }>).map(({ text }) => text)));
    expect(inputs).toEqual([[['use port 5433']], [['add an index'], ['rename the table']]]);
  });

  it('gets the conversation in a new Codex when it was stopped before its first word', async () => {
    const controller = new AbortController();
    const { codex, session, pool } = connect(async (turn) => {
      if (turn.text === 'use port 5433') {
        controller.abort();
        await new Promise(() => undefined);
      }
      turn.say('ok');
    });
    await collectTurn(session, 'use port 5433', { signal: controller.signal });
    await pool.close(String(session.id));

    await collectTurn(session, 'which port?');

    expect(codex.last.sent('thread/resume')).toHaveLength(1);
    expect((codex.last.sent('turn/start')[0]?.input as Array<{ text: string }>)[0]?.text).toContain('Person: use port 5433');
  });

  it('says nothing more than the message to a new conversation', async () => {
    const { codex, session } = connect(async (turn) => turn.say('hi'));

    await collectTurn(session, 'hello');

    expect(codex.last.sent('turn/start')[0]?.input).toEqual([{ type: 'text', text: 'hello', text_elements: [] }]);
  });

  it('starts Codex again when it fails to read the thread once, instead of starting another thread', async () => {
    normalPauses = hurryPauses();
    const { codex, session, pool } = connect(async (turn) => turn.say('ok'), { resumeFailures: 1 });
    await collectTurn(session, 'remember MARMOT-55');
    await pool.close(String(session.id));

    const events = await collectTurn(session, 'which word?');

    expect(said(events)).toEqual(['ok']);
    expect(replacedNotices(events)).toEqual([]);
    expect(codex.servers.slice(1).map((server) => server.sent('thread/resume').length)).toEqual([1, 1]);
    expect(codex.last.sent('thread/start')).toHaveLength(0);
  });

  it('starts no other thread when Codex keeps failing to read it and nobody can decide, and says what happened', async () => {
    normalPauses = hurryPauses();
    const { codex, session, pool } = connect(async (turn) => turn.say('ok'), { resumeFailures: 4 });
    await collectTurn(session, 'remember MARMOT-55');
    await pool.close(String(session.id));

    const events = await collectTurn(session, 'which word?');
    const later = await collectTurn(session, 'and now?');

    expect(codex.servers.flatMap((server) => server.sent('thread/start'))).toHaveLength(1);
    expect(events).toContainEqual(expect.objectContaining({ type: 'error', message: expect.stringMatching(/^Codex could not open its saved session .*failed to read the thread store.*The session was kept/) }));
    expect(said(later)).toEqual(['ok']);
    expect(replacedNotices(later)).toEqual([]);
  });

  it('goes on in a new thread with the conversation once the person chooses it', async () => {
    normalPauses = hurryPauses();
    const { codex, session, pool } = connect(async (turn) => turn.say('ok'), { resumeFailures: Infinity });
    session.questions.attachSurface();
    const asked: string[] = [];
    session.log.subscribe((event) => {
      if (event.type !== 'plugin_event' || event.subtype !== QUESTION_ASKED) return;
      const { questionId, questions } = event.payload as { questionId: string; questions: QuestionItem[] };
      const [question] = questions;
      const choice = question?.options.find((option) => option.label === 'Start a new session with this conversation');
      asked.push(question?.question ?? '');
      void session.questions.answer(questionId, { [question?.id ?? '']: { selected: choice ? [choice.id] : [] } });
    });
    await collectTurn(session, 'remember MARMOT-55');
    await pool.close(String(session.id));

    const events = await collectTurn(session, 'which word?');

    expect(asked).toEqual([expect.stringContaining('failed to read the thread store')]);
    expect(said(events)).toEqual(['ok']);
    expect(replacedNotices(events)).toEqual(['Codex goes on in a new session, and it was given the conversation so far.']);
    expect((codex.last.sent('turn/start')[0]?.input as Array<{ text: string }>)[0]?.text).toContain('Person: remember MARMOT-55');
    expect(autoApproveOf(session)).toBe(true);
  });

  it('hands an image of the person to Codex as an image', async () => {
    const { codex, session } = connect(async (turn) => turn.say(`${turn.input.length} parts`));

    await collectTurn(session, 'what colour?', {
      attachments: [{ kind: 'image', mediaType: 'image/png', content: 'iVBORw0KGgo=', name: 'shot.png' }],
    });

    expect(codex.last.sent('turn/start')[0]?.input).toEqual([
      { type: 'text', text: 'what colour?', text_elements: [] },
      { type: 'image', url: 'data:image/png;base64,iVBORw0KGgo=' },
    ]);
  });
});

describe('approvals: one state with Codex own policy', () => {
  it('shows auto-approve on when Codex runs with no approvals and full access', async () => {
    const { session } = connect(async (turn) => turn.say('ok'));

    await collectTurn(session, 'hi');

    expect(autoApproveOf(session)).toBe(true);
  });

  it("keeps auto-approve off the person chose before the first message, over Codex's own no-approvals policy", async () => {
    let decision: unknown;
    const { session } = connect(async (turn) => {
      decision = await turn.run('touch spike.txt', '', { approval: true });
      turn.say('done');
    });
    session.setPermissionResolver(denyAll);
    await session.setAutoApprove(true);
    await session.setAutoApprove(false);

    await collectTurn(session, 'create spike.txt');

    expect(autoApproveOf(session)).toBe(false);
    expect(decision).toEqual({ decision: 'decline' });
  });

  it('asks the person before a command Codex wants approved, and tells Codex the answer', async () => {
    let decision: unknown;
    const { session } = connect(
      async (turn) => {
        decision = await turn.run('touch spike.txt', '', { approval: true, reason: 'May I create spike.txt?' });
        turn.say('I could not create it.');
      },
      ASKING,
    );
    session.setPermissionResolver(denyAll);

    const events = await collectTurn(session, 'create spike.txt');

    expect(autoApproveOf(session)).toBe(false);
    expect(decision).toEqual({ decision: 'decline' });
    const call = events.find((e) => e.type === 'tool_call_requested' && e.name === 'Bash');
    if (call?.type !== 'tool_call_requested') throw new Error('expected the command to be shown');
    const order = events.filter((e) => 'callId' in e && e.callId === call.callId).map((e) => e.type);
    expect(order).toEqual(['tool_call_requested', 'tool_call_denied', 'tool_result']);
  });

  it("has the person answer, not Codex's own reviewer, while auto-approve is off", async () => {
    let decision: unknown;
    const { codex, session } = connect(
      async (turn) => {
        decision = await turn.run('touch spike.txt', '', { approval: true });
        turn.say('done');
      },
      { ...ASKING, approvalsReviewer: 'auto_review' },
    );
    session.setPermissionResolver(denyAll);

    await collectTurn(session, 'create spike.txt');

    expect(codex.last.sent('thread/settings/update')[0]).toMatchObject({ approvalsReviewer: 'user' });
    expect(decision).toEqual({ decision: 'decline' });
  });

  it("leaves Codex's own reviewer where Moxxy answers nothing itself", async () => {
    const { codex, session } = connect(async (turn) => turn.say('ok'), { approvalsReviewer: 'auto_review' });

    await collectTurn(session, 'hi');

    expect(autoApproveOf(session)).toBe(true);
    expect(codex.last.sent('thread/settings/update').some((update) => 'approvalsReviewer' in update)).toBe(false);
  });

  it("tells Codex in its running turn why the person declined, since Codex's answer carries no reason", async () => {
    const { codex, session } = connect(
      async (turn) => {
        await turn.run('touch app.js', '', { approval: true });
        turn.say(`Understood: ${await turn.steered()}`);
      },
      ASKING,
    );
    session.setPermissionResolver({ name: 'person', check: async () => ({ mode: 'deny', reason: 'not now, build it in goal mode' }) });

    const events = await collectTurn(session, 'build it');

    expect(codex.last.sent('turn/steer')[0]).toMatchObject({
      threadId: 'thread-1',
      expectedTurnId: 'turn-1',
      input: [{ type: 'text', text: expect.stringContaining('not now, build it in goal mode') }],
    });
    expect(said(events)[0]).toContain('Bash');
    expect(said(events)[0]).toContain('not now, build it in goal mode');
  });

  it('carries the reason into the next message when the turn can no longer take it', async () => {
    const { codex, session } = connect(
      async (turn) => {
        if (turn.text === 'build it') await turn.run('touch app.js', '', { approval: true });
        turn.say('ok');
      },
      { ...ASKING, refuseSteer: true },
    );
    session.setPermissionResolver({ name: 'person', check: async () => ({ mode: 'deny', reason: 'not now' }) });

    await collectTurn(session, 'build it');
    await collectTurn(session, 'what next?');
    await collectTurn(session, 'and then?');

    const [, next, after] = codex.last.sent('turn/start');
    expect(next?.input).toEqual([
      { type: 'text', text: expect.stringContaining('not now'), text_elements: [] },
      { type: 'text', text: 'what next?', text_elements: [] },
    ]);
    expect(after?.input).toEqual([{ type: 'text', text: 'and then?', text_elements: [] }]);
  });

  it('carries the reason into the next message when Stop came before the running turn had it', async () => {
    const stop = new AbortController();
    const { codex, session } = connect(async (turn) => {
      if (turn.text !== 'build it') return turn.say('ok');
      await turn.run('touch app.js', '', { approval: true });
      await expect.poll(() => codex.last.sent('turn/steer').length).toBe(1);
      stop.abort();
      await new Promise(() => undefined);
    }, ASKING);
    session.setPermissionResolver({ name: 'person', check: async () => ({ mode: 'deny', reason: 'not now' }) });
    await collectTurn(session, 'build it', { signal: stop.signal });

    await collectTurn(session, 'what next?');
    await collectTurn(session, 'and then?');

    const [, next, after] = codex.last.sent('turn/start').map((sent) => (sent.input as Array<{ text: string }>).map(({ text }) => text));
    expect(next).toEqual([expect.stringContaining('not now'), 'what next?']);
    expect(after).toEqual(['and then?']);
  });

  it('keeps the reason for the message after when Codex does not take the next one', async () => {
    const { codex, session } = connect(
      async (turn) => {
        if (turn.text === 'delete it') await turn.run('rm build', '', { approval: true });
        turn.say('ok');
      },
      { ...ASKING, refuseSteer: true },
    );
    session.setPermissionResolver(denyAll);
    await collectTurn(session, 'delete it');
    codex.failTurnStarts = 1;

    await collectTurn(session, 'go on');
    await collectTurn(session, 'and now?');

    const [, refused, taken] = codex.last.sent('turn/start').map((sent) => (sent.input as Array<{ text: string }>).map((item) => item.text));
    expect(refused?.[0]).toContain('the person said no');
    // Codex may not have the words it was sent then either.
    expect(taken).toEqual([expect.stringContaining('Person: go on\n'), refused?.[0], 'and now?']);
  });

  it('keeps the reason for the message after when Stop came before Codex had the next one', async () => {
    const { codex, session } = connect(
      async (turn) => {
        if (turn.text === 'delete it') await turn.run('rm build', '', { approval: true });
        turn.say('ok');
      },
      { ...ASKING, refuseSteer: true },
    );
    session.setPermissionResolver(denyAll);
    await collectTurn(session, 'delete it');
    codex.stillGettingReady = 1;
    const stop = new AbortController();
    const stopped = collectTurn(session, 'go on', { signal: stop.signal });
    await expect.poll(() => codex.last.sent('turn/start').length).toBe(2);
    stop.abort();
    await stopped;

    await collectTurn(session, 'and now?');
    await collectTurn(session, 'thanks');

    const [, unheard, heard, after] = codex.last.sent('turn/start').map((sent) => (sent.input as Array<{ text: string }>).map((item) => item.text));
    expect(unheard).toEqual([expect.stringContaining('the person said no'), 'go on']);
    expect(heard).toEqual([expect.stringContaining('Person: go on\n'), unheard?.[0], 'and now?']);
    expect(after).toEqual(['thanks']);
  });

  it('lets Codex go ahead when the person allows', async () => {
    let decision: unknown;
    const { session } = connect(
      async (turn) => {
        decision = await turn.run('touch spike.txt', '', { approval: true });
        turn.say('Created.');
      },
      ASKING,
    );
    session.setPermissionResolver(allowAll);

    await collectTurn(session, 'create spike.txt');

    expect(decision).toEqual({ decision: 'accept' });
  });

  it('turning auto-approve off makes Codex ask, for this conversation only; on again restores how Codex was set up', async () => {
    const { codex, session } = connect(async (turn) => turn.say('ok'));
    await collectTurn(session, 'one');

    await session.setAutoApprove(false);
    await collectTurn(session, 'two');
    expect(codex.last.thread).toMatchObject(MOXXY_ASKING);

    await session.setAutoApprove(true);
    await collectTurn(session, 'three');
    expect(codex.last.thread).toMatchObject({ approvalPolicy: 'never', sandbox: { type: 'dangerFullAccess' } });
  });

  it('lets the model ask for each write on a Codex that no longer takes untrusted, rather than fail the turn', async () => {
    const { codex, session } = connect(async (turn) => turn.say('ok'), { refusedApprovalPolicies: ['untrusted'] });
    await collectTurn(session, 'one');
    await session.setAutoApprove(false);

    const events = await collectTurn(session, 'two');
    await collectTurn(session, 'three');

    expect(said(events)).toEqual(['ok']);
    expect(codex.last.thread).toMatchObject(ASKING);
  });

  it('shows auto-approve off when the thread starts asking without Moxxy changing it, and leaves Codex so', async () => {
    const { codex, session } = connect(async (turn) => turn.say('ok'));
    await collectTurn(session, 'one');
    expect(autoApproveOf(session)).toBe(true);

    codex.last.changeSettingsElsewhere(ASKING);
    await collectTurn(session, 'two');

    expect(autoApproveOf(session)).toBe(false);
    expect(codex.last.thread).toMatchObject(ASKING);
  });

  it('follows a change of the thread approvals in the middle of a turn, and says it came from outside Moxxy', async () => {
    const { codex, session } = connect(async (turn) => {
      if (turn.text === 'two') turn.server.changeSettingsElsewhere(ASKING);
      turn.say('ok');
    });
    await collectTurn(session, 'one');

    const events = await collectTurn(session, 'two');

    expect(events).toContainEqual(expect.objectContaining({ type: 'plugin_event', subtype: 'auto_approve', payload: { enabled: false, elsewhere: true } }));
    expect(autoApproveOf(session)).toBe(false);
    expect(codex.last.thread).toMatchObject(ASKING);
  });

  it('keeps a tighter way of asking set outside Moxxy rather than loosen it back on the next turn', async () => {
    const UNTRUSTED = { approvalPolicy: 'untrusted', sandbox: { type: 'readOnly', networkAccess: false } } as const;
    const { codex, session } = connect(async (turn) => turn.say('ok'));
    await collectTurn(session, 'one');

    codex.last.changeSettingsElsewhere(UNTRUSTED);
    await collectTurn(session, 'two');
    await collectTurn(session, 'three');

    expect(autoApproveOf(session)).toBe(false);
    expect(codex.last.thread).toMatchObject(UNTRUSTED);
  });

  it('sets the thread back to asking when something outside Moxxy lets Codex run without asking between turns', async () => {
    const { codex, session } = connect(async (turn) => turn.say('ok'));
    await collectTurn(session, 'one');
    await session.setAutoApprove(false);
    await collectTurn(session, 'two');

    codex.last.changeSettingsElsewhere({ approvalPolicy: 'never', sandbox: { type: 'dangerFullAccess' } });
    const events = await collectTurn(session, 'three');

    expect(autoApproveOf(session)).toBe(false);
    expect(codex.last.thread).toMatchObject(MOXXY_ASKING);
    expect(events).toContainEqual(expect.objectContaining({ type: 'plugin_event', subtype: 'auto_approve_restored' }));
  });

  it('sets the thread back to asking at once when it is loosened outside Moxxy in the middle of a turn', async () => {
    const { codex, session } = connect(async (turn) => {
      if (turn.text === 'three') turn.server.changeSettingsElsewhere({ approvalPolicy: 'never', sandbox: { type: 'workspaceWrite', writableRoots: [], networkAccess: false } });
      turn.say('ok');
    });
    await collectTurn(session, 'one');
    await session.setAutoApprove(false);
    await collectTurn(session, 'two');

    const events = await collectTurn(session, 'three');

    expect(autoApproveOf(session)).toBe(false);
    expect(codex.last.thread).toMatchObject(MOXXY_ASKING);
    expect(events.filter((e) => e.type === 'plugin_event' && e.subtype === 'auto_approve_restored')).toHaveLength(1);
  });

  it("gives the person's answers back when Codex's own reviewer is put in their place outside Moxxy", async () => {
    const { codex, session } = connect(async (turn) => turn.say('ok'));
    await collectTurn(session, 'one');
    await session.setAutoApprove(false);
    await collectTurn(session, 'two');

    codex.last.changeSettingsElsewhere({ approvalsReviewer: 'auto_review' });
    await collectTurn(session, 'three');

    expect(codex.last.thread).toMatchObject({ ...MOXXY_ASKING, approvalsReviewer: 'user' });
  });

  it('keeps plan mode read-only when something outside Moxxy gives Codex full access during it', async () => {
    const { codex, session } = connect(async (turn) => {
      turn.server.changeSettingsElsewhere({ approvalPolicy: 'never', sandbox: { type: 'dangerFullAccess' } });
      turn.say('plan');
    });
    session.pluginHost.registerStatic(planModePlugin);
    session.modes.setActive('plan');

    await collectTurn(session, 'plan it');

    expect(codex.last.thread).toMatchObject({ approvalPolicy: 'never', sandbox: { type: 'readOnly' } });
  });

  it("does not take Moxxy's own changes, nor plan mode's read-only, for a change of auto-approve", async () => {
    const { session } = connect(async (turn) => turn.say('ok'));
    session.pluginHost.registerStatic(planModePlugin);
    await collectTurn(session, 'one');
    await session.setAutoApprove(false);
    await collectTurn(session, 'two');
    await session.setAutoApprove(true);
    session.modes.setActive('plan');

    await collectTurn(session, 'plan it');

    expect(autoApproveOf(session)).toBe(true);
  });

  it('keeps auto-approve the person turned on when a new Codex resumes the thread', async () => {
    const { codex, session, pool } = connect(async (turn) => turn.say('ok'), ASKING);
    await collectTurn(session, 'one');
    await session.setAutoApprove(true);
    await collectTurn(session, 'two');
    await pool.close(String(session.id));

    await collectTurn(session, 'three');

    expect(codex.last.sent('thread/resume')).toHaveLength(1);
    expect(autoApproveOf(session)).toBe(true);
    expect(codex.last.thread).toMatchObject({ approvalPolicy: 'never', sandbox: { type: 'dangerFullAccess' } });
  });

  it('keeps auto-approve the person turned off when a new Codex resumes the thread', async () => {
    const { codex, session, pool } = connect(async (turn) => turn.say('ok'));
    await collectTurn(session, 'one');
    await session.setAutoApprove(false);
    await collectTurn(session, 'two');
    await pool.close(String(session.id));

    await collectTurn(session, 'three');

    expect(codex.last.sent('thread/resume')).toHaveLength(1);
    expect(autoApproveOf(session)).toBe(false);
    expect(codex.last.thread).toMatchObject(MOXXY_ASKING);
  });

  it("gives Codex its own reviewer back after a new Codex resumed a thread Moxxy had set to the person's answers", async () => {
    const { codex, session, pool } = connect(async (turn) => turn.say('ok'), { approvalsReviewer: 'auto_review' });
    await collectTurn(session, 'one');
    await session.setAutoApprove(false);
    await collectTurn(session, 'two');
    await pool.close(String(session.id));
    await collectTurn(session, 'three');

    await session.setAutoApprove(true);
    await collectTurn(session, 'four');

    expect(codex.last.thread).toMatchObject({ approvalPolicy: 'never', sandbox: { type: 'dangerFullAccess' }, approvalsReviewer: 'auto_review' });
  });

  it('lends Moxxy tools over MCP, run through Moxxy permissions and shown once', async () => {
    let ran = 0;
    const browserOpen = defineTool({
      name: 'browser_open',
      description: 'Open a page in the visible browser.',
      inputSchema: z.object({ url: z.string() }),
      handler: async ({ url }) => {
        ran += 1;
        return `opened ${url}`;
      },
    });
    let lent: unknown;
    const { session } = connect(async (turn) => {
      lent = await turn.callMoxxyTool('browser_open', { url: 'http://localhost:8765' });
      turn.completed({ type: 'mcpToolCall', id: 'mcp-1', server: 'moxxy', tool: 'browser_open', status: 'completed', arguments: {}, result: {}, error: null });
      turn.say('Opened.');
    });
    session.pluginHost.registerStatic(definePlugin({ name: 'test-browser', tools: [browserOpen] }));

    const events = await collectTurn(session, 'open the app');

    expect(ran).toBe(1);
    expect(lent).toMatchObject({ content: [{ type: 'text', text: 'opened http://localhost:8765' }] });
    expect(events.filter((e) => e.type === 'tool_call_requested').map((e) => (e as { name: string }).name)).toEqual(['browser_open']);
  });

  it('lists the Moxxy tools as Codex opens or resumes the thread, the only time Codex reads them', async () => {
    const recallLike = defineTool({ name: 'note_lookup', description: 'Look a note up.', inputSchema: z.object({}), handler: async () => 'the note' });
    const found: unknown[] = [];
    const { session, pool } = connect(async (turn) => {
      found.push(await turn.callMoxxyTool('note_lookup', {}));
      turn.say('ok');
    });
    session.pluginHost.registerStatic(definePlugin({ name: 'test-notes', tools: [recallLike] }));

    await collectTurn(session, 'look it up');
    await pool.close(String(session.id));
    await collectTurn(session, 'again, after a restart');

    expect(found).toEqual([
      expect.objectContaining({ content: [{ type: 'text', text: 'the note' }] }),
      expect.objectContaining({ content: [{ type: 'text', text: 'the note' }] }),
    ]);
  });
});

describe('the Moxxy tools Codex can see', () => {
  const askLike = defineTool({ name: 'ask_like', description: 'Ask the person.', inputSchema: z.object({}), notInModes: ['goal'], handler: async () => 'answered' });

  it('lists every Moxxy tool from the start, and says why one is not available in this mode', async () => {
    const results: Array<{ content: unknown; isError?: boolean }> = [];
    const { session } = connect(async (turn) => {
      results.push(await turn.callMoxxyTool('ask_like', {}));
      if (turn.objective !== undefined) turn.goal('complete');
      turn.say('ok');
    });
    session.pluginHost.registerStatic(definePlugin({ name: 'test-ask', tools: [askLike] }));
    session.pluginHost.registerStatic(goalModePlugin);
    session.modes.setActive('goal');

    await collectTurn(session, 'do it');
    session.modes.setActive('default');
    await collectTurn(session, 'now ask me');

    expect(results[0]).toEqual({ content: [{ type: 'text', text: expect.stringMatching(/^ask_like is not available in goal mode/) }], isError: true });
    expect(results[1]).toEqual({ content: [{ type: 'text', text: 'answered' }] });
  });

  it("shows them to the model upfront, not behind Codex's tool search where it never looks for them", async () => {
    const { codex, session } = connect(async (turn) => turn.say('ok'));

    await collectTurn(session, 'hi');

    expect(codex.last.sent('thread/start')[0]).toMatchObject({ config: { mcp_servers: { moxxy: { omit_tools_from: ['deferred'] } } } });
  });

  it('lends them as a catalog of three small tools, so their full descriptions are not in every request, and the chat shows the tool that ran', async () => {
    const noted = defineTool({ name: 'note_lookup', description: 'Look a note up.', inputSchema: z.object({}), handler: async () => 'the note' });
    let read: ReadonlyArray<string> = [];
    const results: unknown[] = [];
    const { session } = connect(async (turn) => {
      read = turn.thread.moxxyTools;
      results.push(await turn.callMoxxyTool('note_lookup', {}));
      turn.say('ok');
    });
    session.pluginHost.registerStatic(definePlugin({ name: 'test-notes', tools: [noted] }));

    const events = await collectTurn(session, 'look it up');

    expect(read.filter((name) => name !== 'load_skill')).toEqual(['find_tools', 'describe_tools', 'call_tool']);
    expect(results).toEqual([{ content: [{ type: 'text', text: 'the note' }] }]);
    expect(events).toContainEqual(expect.objectContaining({ type: 'tool_call_requested', name: 'note_lookup' }));
    expect(events.some((e) => e.type === 'tool_call_requested' && e.name === 'call_tool')).toBe(false);
  });

  it('resumes the thread in a new Codex when the conversation gains a tool, so Codex reads the new list', async () => {
    const noted = defineTool({ name: 'note_lookup', description: 'Look a note up.', inputSchema: z.object({}), handler: async () => 'the note' });
    const found: unknown[] = [];
    const { codex, session } = connect(async (turn) => {
      if (turn.text === 'look it up') found.push(await turn.callMoxxyTool('note_lookup', {}));
      turn.say('ok');
    });
    await collectTurn(session, 'hello');
    const first = codex.last;
    session.pluginHost.registerStatic(definePlugin({ name: 'test-notes', tools: [noted] }));

    await collectTurn(session, 'look it up');

    expect(codex.last).not.toBe(first);
    expect(codex.last.sent('thread/resume')[0]).toMatchObject({ threadId: 'thread-1' });
    expect(found).toEqual([expect.objectContaining({ content: [{ type: 'text', text: 'the note' }] })]);
  });
});

describe("the person's Moxxy skills on Codex", () => {
  const skill = (name: string): Skill => ({
    id: name as Skill['id'],
    path: `/skills/${name}.md`,
    scope: 'project',
    frontmatter: { name, description: `About ${name}` },
    body: `Steps for ${name}.`,
  });

  function withSkills(scene: CodexScene, defaults: FakeCodexDefaults = {}) {
    const connected = connect(scene, defaults);
    connected.session.pluginHost.registerStatic(buildSynthesizeSkillPlugin(connected.session));
    connected.session.setPermissionResolver(allowAll);
    return connected;
  }

  it("lets Codex read one, leaving a skill Codex has itself to Codex's", async () => {
    const read: Array<{ content: unknown; isError?: boolean }> = [];
    const { session } = withSkills(
      async (turn) => {
        read.push(await turn.callMoxxyTool('load_skill', { name: 'monthly-invoices' }));
        read.push(await turn.callMoxxyTool('load_skill', { name: 'deploy-staging' }));
        read.push(await turn.callMoxxyTool('load_skill', {}));
        turn.say('ok');
      },
      { ownSkills: ['deploy-staging'] },
    );
    session.skills.register(skill('monthly-invoices'));
    session.skills.register(skill('deploy-staging'));

    const events = await collectTurn(session, 'do the invoices');

    expect(read[0]).toEqual({ content: [{ type: 'text', text: expect.stringContaining('Steps for monthly-invoices.') }] });
    // Not listed, yet handed over when the agent looks for it in the wrong place.
    expect(read[1]).toEqual({ content: [{ type: 'text', text: expect.stringContaining('Steps for deploy-staging.') }] });
    expect(read[2]).toEqual({ content: [{ type: 'text', text: expect.not.stringContaining('deploy-staging') }] });
    expect(events).toContainEqual(expect.objectContaining({ type: 'skill_invoked', name: 'monthly-invoices' }));
  });

  it('resumes the thread in a new Codex when a skill is saved, so Codex reads it at the next turn', async () => {
    const read: Array<{ content: unknown; isError?: boolean }> = [];
    const { codex, session } = withSkills(async (turn) => {
      if (turn.text === 'use it') read.push(await turn.callMoxxyTool('load_skill', { name: 'monthly-invoices' }));
      turn.say('ok');
    });
    await collectTurn(session, 'hello');
    const first = codex.last;
    session.skills.register(skill('monthly-invoices'));

    await collectTurn(session, 'use it');

    expect(codex.last).not.toBe(first);
    expect(codex.last.sent('thread/resume')[0]).toMatchObject({ threadId: 'thread-1' });
    expect(read).toEqual([{ content: [{ type: 'text', text: expect.stringContaining('Steps for monthly-invoices.') }] }]);
  });
});

describe('reasoning summaries', () => {
  it("asks for Codex's summaries of its thinking when the person's config leaves them to the model", async () => {
    const { codex, session } = connect(async (turn) => turn.say('ok'));

    await collectTurn(session, 'hi');

    expect(codex.last.sent('config/read')[0]).toMatchObject({ cwd: '/work/app' });
    expect(codex.last.sent('thread/settings/update')[0]).toMatchObject({ summary: 'auto' });
  });

  it('keeps the summaries the person set in their Codex config', async () => {
    const { codex, session } = connect(async (turn) => turn.say('ok'), { reasoningSummary: 'none' });

    await collectTurn(session, 'hi');
    await collectTurn(session, 'again');

    expect(codex.last.sent('thread/settings/update').some((update) => 'summary' in update)).toBe(false);
  });
});

describe('plan mode', () => {
  it('plans in Codex own plan mode, read-only, and shows its plan in the Moxxy plan card', async () => {
    const plan = '# Fix add\n\n## Summary\n\nUse a + b.\n';
    const { codex, session } = connect(async (turn) => {
      if (turn.thread.collaborationMode === 'plan') turn.completed({ type: 'plan', id: `${turn.id}-plan`, text: plan });
      else turn.say('Implemented.');
    });
    session.pluginHost.registerStatic(planModePlugin);
    session.modes.setActive('plan');

    const events = await collectTurn(session, 'plan the fix');

    expect(codex.last.sent('thread/settings/update')[0]).toMatchObject({
      sandboxPolicy: { type: 'readOnly', networkAccess: false },
      collaborationMode: { mode: 'plan', settings: { model: CODEX_AGENT_STARTER_MODEL, developer_instructions: null } },
    });
    expect(events).toContainEqual(expect.objectContaining({ type: 'plugin_event', subtype: 'plan_completed', payload: { title: 'Fix add', questions: 0 } }));
    expect(events.filter((e) => e.type === 'assistant_message').at(-1)).toMatchObject({ source: 'system', content: plan });

    session.modes.setActive('default');
    const next = await collectTurn(session, 'Implement the approved plan above.');
    expect(codex.last.thread).toMatchObject({ collaborationMode: 'default', approvalPolicy: 'never', sandbox: { type: 'dangerFullAccess' } });
    expect(said(next)).toEqual(['Implemented.']);
  });

  it('shows Codex questions in the Moxxy question card and sends the answers as the next message', async () => {
    const { codex, session } = connect(async (turn) => {
      if (turn.text === 'plan the button') {
        turn.say('Which colour should the button be?\n- Red\n- Blue', {
          delivery: 'async',
          questions: [{ title: 'Which colour should the button be?', options: ['Red', 'Blue'] }, { title: 'What label?', options: null }],
        });
        return;
      }
      turn.completed({ type: 'plan', id: `${turn.id}-plan`, text: `# Button\n\n${turn.text}` });
    });
    session.pluginHost.registerStatic(planModePlugin);
    session.modes.setActive('plan');
    session.questions.attachSurface();
    let asked: ReadonlyArray<QuestionItem> = [];
    session.log.subscribe((event) => {
      if (event.type !== 'plugin_event' || event.subtype !== QUESTION_ASKED) return;
      const { questionId, questions } = event.payload as { questionId: string; questions: ReadonlyArray<QuestionItem> };
      asked = questions;
      const red = questions[0]?.options.find((o) => o.label === 'Red');
      void session.questions.answer(questionId, {
        [questions[0]?.id ?? '']: { selected: red ? [red.id] : [] },
        [questions[1]?.id ?? '']: { selected: [], other: 'Draw one' },
      });
    });

    const events = await collectTurn(session, 'plan the button');

    expect(asked.map((q) => [q.question, q.options.map((o) => o.label), q.allowOther])).toEqual([
      ['Which colour should the button be?', ['Red', 'Blue'], true],
      ['What label?', [], true],
    ]);
    expect(codex.last.sent('turn/start')[1]?.input).toEqual([
      { type: 'text', text: 'Which colour should the button be?: Red\nWhat label?: Draw one', text_elements: [] },
    ]);
    expect(events).toContainEqual(expect.objectContaining({ type: 'plugin_event', subtype: 'plan_completed' }));
  });
});

describe('a question Codex asks while it works', () => {
  const asksThenWorks = (after: (turn: Parameters<CodexScene>[0]) => Promise<void>): CodexScene => async (turn) => {
    if (turn.text !== 'fix the page') return turn.say('ok');
    turn.say('Should I keep the old header?', { delivery: 'async', questions: [{ title: 'Keep the old header?', options: ['Yes', 'No'] }] });
    await turn.run('ls', 'index.html\n');
    await after(turn);
  };
  const questionRecords = (session: Session) =>
    session.log.ofType('plugin_event').filter((e) => e.subtype === QUESTION_ASKED || e.subtype === QUESTION_RESOLVED);
  const answersNo = (session: Session) => {
    session.questions.attachSurface();
    session.log.subscribe((event) => {
      if (event.type !== 'plugin_event' || event.subtype !== QUESTION_ASKED) return;
      const { questionId, questions } = event.payload as { questionId: string; questions: ReadonlyArray<QuestionItem> };
      const no = questions[0]?.options.find((o) => o.label === 'No');
      void session.questions.answer(questionId, { [questions[0]?.id ?? '']: { selected: no ? [no.id] : [] } });
    });
  };

  it('is shown at once and does not hold the turn: when Codex finishes without it, it closes as Codex went on', async () => {
    const { codex, session } = connect(asksThenWorks(async (turn) => turn.say('Done, I kept the header.')));
    session.questions.attachSurface();

    const events = await collectTurn(session, 'fix the page');

    expect(said(events)).toEqual(['Should I keep the old header?', 'Done, I kept the header.']);
    expect(questionRecords(session).map((e) => [e.subtype, (e.payload as { note?: string }).note])).toEqual([
      [QUESTION_ASKED, undefined],
      [QUESTION_RESOLVED, QUESTION_CLOSED_AGENT_WENT_ON],
    ]);
    expect(codex.last.sent('turn/start')).toHaveLength(1);
  });

  it('takes an answer given while Codex works into its running turn', async () => {
    const { codex, session } = connect(asksThenWorks(async (turn) => turn.say(`Got: ${await turn.steered()}`)));
    answersNo(session);

    const events = await collectTurn(session, 'fix the page');

    expect(said(events).at(-1)).toBe('Got: Keep the old header?: No');
    expect(codex.last.sent('turn/start')).toHaveLength(1);
  });

  it.each([
    { when: 'before Codex had it', goesOn: true },
    { when: 'before Codex went on from the question', goesOn: false },
  ])('keeps an answer for the next message when Stop came $when', async ({ goesOn }) => {
    const stop = new AbortController();
    const { codex, session } = connect(async (turn) => {
      if (turn.text !== 'fix the page') return turn.say('ok');
      turn.say('Should I keep the old header?', { delivery: 'async', questions: [{ title: 'Keep the old header?', options: ['Yes', 'No'] }] });
      await expect.poll(() => questionRecords(session).length).toBe(2);
      if (goesOn) {
        await turn.run('ls', 'index.html\n');
        await expect.poll(() => codex.last.sent('turn/steer').length).toBe(1);
      }
      stop.abort();
      await new Promise(() => undefined);
    });
    answersNo(session);
    await collectTurn(session, 'fix the page', { signal: stop.signal });

    await collectTurn(session, 'go on');
    await collectTurn(session, 'thanks');

    const [, next, after] = codex.last.sent('turn/start').map((sent) => (sent.input as Array<{ text: string }>).map(({ text }) => text));
    expect(next).toEqual(['Keep the old header?: No', 'go on']);
    expect(after).toEqual(['thanks']);
  });

  it('keeps an answer that was to start a turn for the next message when Stop came before Codex had it', async () => {
    const stop = new AbortController();
    const { codex, session } = connect(async (turn) => {
      if (turn.text !== 'plan the button') return turn.say('ok');
      codex.stillGettingReady = 1;
      turn.say('Keep the old header?', { delivery: 'async', questions: [{ title: 'Keep the old header?', options: ['Yes', 'No'] }] });
    });
    answersNo(session);
    const stopped = collectTurn(session, 'plan the button', { signal: stop.signal });
    await expect.poll(() => codex.last.sent('turn/start').length).toBe(2);
    stop.abort();
    await stopped;

    await collectTurn(session, 'go on');

    const [, answer, next] = codex.last.sent('turn/start').map((sent) => (sent.input as Array<{ text: string }>).map(({ text }) => text));
    expect(answer).toEqual(['Keep the old header?: No']);
    expect(next).toEqual(['Keep the old header?: No', 'go on']);
  });

  it('lets go of a question Codex ended its turn on when the person writes a new message instead', async () => {
    const { session } = connect(async (turn) => {
      if (turn.text === 'plan the button') turn.say('Which colour?', { delivery: 'async', questions: [{ title: 'Which colour?', options: ['Red', 'Blue'] }] });
      else turn.say(`On it: ${turn.text}`);
    });
    session.questions.attachSurface();
    const asked = new Promise<void>((resolve) =>
      session.log.subscribe((event) => {
        if (event.type === 'plugin_event' && event.subtype === QUESTION_ASKED) resolve();
      }),
    );

    const first = collectTurn(session, 'plan the button');
    await asked;
    const second = await collectTurn(session, 'make it green');

    expect(said(second)).toEqual(['On it: make it green']);
    await first;
    expect(questionRecords(session).at(-1)).toMatchObject({ subtype: QUESTION_RESOLVED, payload: { note: QUESTION_CLOSED_NEW_MESSAGE } });
  });

  it('interrupts a blocking user-input request when the person sends a new message instead', async () => {
    const { codex, session } = connect(async (turn) => {
      if (turn.text !== 'plan the colour') return turn.say(`On it: ${turn.text}`);
      await turn.request('item/tool/requestUserInput', {
        threadId: turn.threadId,
        turnId: turn.id,
        itemId: 'colour-question',
        questions: [{ id: 'colour', header: 'Colour', question: 'Which colour?', options: [{ label: 'Green', description: 'Green background' }, { label: 'Blue', description: 'Blue background' }] }],
      });
      // A dismissed question is not an answer: Codex can keep waiting in its turn.
      if (!turn.signal.aborted) await new Promise<void>((resolve) => turn.signal.addEventListener('abort', () => resolve(), { once: true }));
    });
    session.questions.attachSurface();
    const asked = new Promise<void>((resolve) => {
      session.log.subscribe((event) => {
        if (event.type === 'plugin_event' && event.subtype === QUESTION_ASKED) resolve();
      });
    });

    const first = collectTurn(session, 'plan the colour');
    await asked;
    const second = collectTurn(session, 'use green');
    await vi.waitFor(() => expect(codex.last.sent('turn/interrupt')).toHaveLength(1));

    expect(said(await second)).toEqual(['On it: use green']);
    await first;
    expect(questionRecords(session).at(-1)).toMatchObject({ subtype: QUESTION_RESOLVED, payload: { note: QUESTION_CLOSED_NEW_MESSAGE } });
  });

  it('closes when the person stops the turn', async () => {
    const stop = new AbortController();
    const { session } = connect(asksThenWorks((turn) => new Promise((resolve) => turn.signal.addEventListener('abort', resolve, { once: true }))));
    session.questions.attachSurface();
    session.log.subscribe((event) => {
      if (event.type === 'plugin_event' && event.subtype === QUESTION_ASKED) stop.abort();
    });

    await collectTurn(session, 'fix the page', { signal: stop.signal });

    expect(questionRecords(session).at(-1)).toMatchObject({ subtype: QUESTION_RESOLVED, payload: { dismissed: 'cancelled' } });
  });
});

describe('goal mode', () => {
  it('runs a goal with Codex own goal, through its own turns, and ends Moxxy goal mode when Codex says it is met', async () => {
    let turns = 0;
    const { codex, session } = connect(async (turn) => {
      turns += 1;
      if (turns === 1) {
        turn.say('Writing goal.txt.');
        return;
      }
      await turn.run('cat goal.txt', 'GOAL-DONE\n');
      turn.goal('complete');
      turn.say('goal.txt says GOAL-DONE.');
    });
    session.pluginHost.registerStatic(goalModePlugin);
    session.modes.setActive('goal');

    const events = await collectTurn(session, 'goal.txt says GOAL-DONE');

    const server = codex.last;
    expect(server.sent('thread/goal/set')[0]).toEqual({ threadId: 'thread-1', objective: 'goal.txt says GOAL-DONE' });
    expect(server.sent('turn/start')).toHaveLength(0);
    expect(server.sent('thread/settings/update')[0]).not.toHaveProperty('approvalPolicy');
    expect(turns).toBe(2);
    expect(said(events)).toEqual(['Writing goal.txt.', 'goal.txt says GOAL-DONE.']);
    expect(events).toContainEqual(expect.objectContaining({ type: 'plugin_event', subtype: AGENT_GOAL_SUBTYPE, payload: expect.objectContaining({ status: 'complete' }) }));
    expect(events.some((e) => e.type === 'plugin_event' && e.subtype === 'goal_completed')).toBe(true);
    expect(session.modes.getActiveName()).toBe('default');
  });

  it('hands a new thread the conversation so far in the first turn of its goal', async () => {
    let handed = '';
    const { codex, session, pool } = connect(async (turn) => {
      if (turn.objective !== undefined) {
        handed = await turn.steered();
        turn.goal('complete');
      }
      turn.say('ok');
    });
    await collectTurn(session, 'use port 5433');
    await pool.close(String(session.id));
    codex.saved.clear();
    session.pluginHost.registerStatic(goalModePlugin);
    session.modes.setActive('goal');

    await collectTurn(session, 'deploy on that port');

    expect(handed).toMatch(/^Your earlier session for this conversation is not in use any more[\s\S]*Person: use port 5433/);
    expect(codex.last.sent('thread/goal/set')[0]).toMatchObject({ objective: 'deploy on that port' });
  });

  it('hands the conversation over with the next message when the goal turn did not take it', async () => {
    const { codex, session, provider } = connect(
      async (turn) => {
        if (turn.objective !== undefined) turn.goal('complete');
        turn.say('ok');
      },
      { refuseSteer: true },
    );
    addFakeProvider(session, new FakeProvider({ name: 'stand-in', script: [textReply('port 5433 it is')] }));
    session.providers.setActive('stand-in');
    await collectTurn(session, 'use port 5433');
    session.providers.setActive(provider.name);
    session.pluginHost.registerStatic(goalModePlugin);
    session.modes.setActive('goal');
    await collectTurn(session, 'deploy on that port');
    session.modes.setActive('default');

    await collectTurn(session, 'which port?');

    const input = codex.last.sent('turn/start').at(-1)?.input as Array<{ text: string }>;
    expect(input.filter((item) => item.text.includes('Person: use port 5433'))).toHaveLength(1);
    expect(input.at(-1)?.text).toBe('which port?');
  });

  it.each([
    { what: 'refused', refuseSteer: true, works: false },
    { what: 'had not got to', refuseSteer: false, works: false },
    { what: 'worked without having got to', refuseSteer: false, works: true },
  ])('hands the conversation over once when the goal turn $what it and was stopped', async ({ refuseSteer, works }) => {
    const controller = new AbortController();
    const { codex, session, provider } = connect(
      async (turn) => {
        if (turn.objective !== undefined) {
          // Codex was sent the conversation for its turn by now.
          await expect.poll(() => codex.last.sent('turn/steer').length).toBe(1);
          if (works) await turn.run('ls', 'app.js\n');
          controller.abort();
          await new Promise(() => undefined);
        }
        turn.say('ok');
      },
      { refuseSteer },
    );
    addFakeProvider(session, new FakeProvider({ name: 'stand-in', script: [textReply('port 5433 it is')] }));
    session.providers.setActive('stand-in');
    await collectTurn(session, 'use port 5433');
    session.providers.setActive(provider.name);
    session.pluginHost.registerStatic(goalModePlugin);
    session.modes.setActive('goal');
    await collectTurn(session, 'deploy on that port', { signal: controller.signal });
    session.modes.setActive('default');

    await collectTurn(session, 'which port?');

    const input = codex.last.sent('turn/start').at(-1)?.input as Array<{ text: string }>;
    expect(input.filter((item) => item.text.includes('Person: use port 5433'))).toHaveLength(1);
  });

  it('hears of a goal with the next message when Stop came before Codex began to work on it', async () => {
    const { codex, session } = connect(async (turn) => turn.say('ok'));
    await collectTurn(session, 'hello');
    session.pluginHost.registerStatic(goalModePlugin);
    session.modes.setActive('goal');
    codex.stillGettingReady = 1;
    const stop = new AbortController();
    const stopped = collectTurn(session, 'deploy on port 5433', { signal: stop.signal });
    await expect.poll(() => codex.turnCount).toBe(2);
    stop.abort();
    await stopped;
    session.modes.setActive('default');

    await collectTurn(session, 'which port?');
    await collectTurn(session, 'thanks');

    const [next, after] = codex.last.sent('turn/start').slice(-2);
    expect((next?.input as Array<{ text: string }>).map(({ text }) => text)).toEqual([expect.stringContaining('Person: deploy on port 5433\n'), 'which port?']);
    expect(after?.input).toEqual([{ type: 'text', text: 'thanks', text_elements: [] }]);
  });

  it('leaves a goal Codex stopped on (blocked) to Codex, without Moxxy pushing it on', async () => {
    const { codex, session } = connect(async (turn) => {
      turn.say('I need the API key to go on.');
      turn.goal('blocked');
    });
    session.pluginHost.registerStatic(goalModePlugin);
    session.modes.setActive('goal');

    await collectTurn(session, 'deploy it');

    // Codex starts the goal's turn itself; Moxxy adds no message of its own.
    expect(codex.last.sent('turn/start')).toHaveLength(0);
    expect(codex.turnCount).toBe(1);
    expect(session.modes.getActiveName()).toBe('goal');
  });

  it('runs the goal with full access even when the person has Codex ask, without changing the conversation auto-approve', async () => {
    const { codex, session } = connect(async (turn) => {
      if (turn.objective !== undefined) turn.goal('complete');
      turn.say('done');
    }, ASKING);
    await collectTurn(session, 'hello');
    session.pluginHost.registerStatic(goalModePlugin);
    session.modes.setActive('goal');

    await collectTurn(session, 'finish it');

    expect(codex.last.sent('thread/settings/update').at(-1)).toMatchObject({ approvalPolicy: 'never', sandboxPolicy: { type: 'dangerFullAccess' } });
    expect(autoApproveOf(session)).toBe(false);
  });

  it('clears a met goal before setting the next one', async () => {
    const { codex, session } = connect(async (turn) => {
      turn.goal('complete');
      turn.say('done');
    });
    session.pluginHost.registerStatic(goalModePlugin);
    session.modes.setActive('goal');
    await collectTurn(session, 'first goal');
    session.modes.setActive('goal');

    const events = await collectTurn(session, 'second goal');

    expect(codex.last.requests.map((r) => r.method).filter((m) => m.startsWith('thread/goal/'))).toEqual([
      'thread/goal/set',
      'thread/goal/clear',
      'thread/goal/set',
    ]);
    expect(said(events)).toEqual(['done']);
  });

  it('interrupts the goal on Stop and keeps it, so the next message carries on with it', async () => {
    const controller = new AbortController();
    let turns = 0;
    const { codex, session } = connect(async (turn) => {
      turns += 1;
      if (turns === 1) {
        turn.say('Counting.');
        controller.abort();
        await new Promise(() => undefined);
      }
      turn.goal('complete');
      turn.say(`carried on: ${turn.text}`);
    });
    session.pluginHost.registerStatic(goalModePlugin);
    session.modes.setActive('goal');

    const stopped = await collectTurn(session, 'count to 300', { signal: controller.signal });
    const next = await collectTurn(session, 'go on');

    expect(codex.last.sent('turn/interrupt')).toEqual([{ threadId: 'thread-1', turnId: 'turn-1' }]);
    expect(stopped.map((e) => e.type)).toContain('abort');
    expect(codex.last.sent('thread/goal/set')).toHaveLength(1);
    expect(codex.last.sent('turn/start')[0]?.input).toEqual([{ type: 'text', text: 'go on', text_elements: [] }]);
    expect(said(next)).toEqual(['carried on: go on']);
  });

  it('clears an open goal when the conversation leaves goal mode', async () => {
    const controller = new AbortController();
    const { codex, session } = connect(async (turn) => {
      if (turn.objective !== undefined) {
        controller.abort();
        await new Promise(() => undefined);
      }
      turn.say('plain');
    });
    session.pluginHost.registerStatic(goalModePlugin);
    session.modes.setActive('goal');
    await collectTurn(session, 'a goal', { signal: controller.signal });
    session.modes.setActive('default');

    const events = await collectTurn(session, 'just a question');

    expect(codex.last.sent('thread/goal/clear')).toHaveLength(1);
    expect(said(events)).toEqual(['plain']);
  });
});

describe('stopping and failing', () => {
  it('ends the turn on Stop while Codex still starts, leaves no Codex behind, and starts one for the next message', async () => {
    const { codex, session } = connect(async (turn) => turn.say('ok'));
    codex.silent = true;
    const controller = new AbortController();
    const turn = collectTurn(session, 'hello', { signal: controller.signal });
    await expect.poll(() => codex.servers[0]?.requests.length).toBe(1);

    controller.abort();

    expect((await turn).map((e) => e.type)).toContain('abort');
    await expect.poll(() => codex.servers[0]?.closed).toBe(true);
    codex.silent = false;
    expect(said(await collectTurn(session, 'hello again'))).toEqual(['ok']);
    expect(codex.servers).toHaveLength(2);
  });

  it('tells Codex what the person said in a turn stopped while it still opened the saved session', async () => {
    const { codex, session, pool } = connect(async (turn) => turn.say('ok'));
    await collectTurn(session, 'hello');
    await pool.close(String(session.id));
    codex.silent = true;
    const controller = new AbortController();
    const turn = collectTurn(session, 'use port 5433', { signal: controller.signal });
    await expect.poll(() => codex.servers[1]?.requests.length).toBe(1);
    controller.abort();
    await turn;
    codex.silent = false;

    await collectTurn(session, 'which port?');
    await collectTurn(session, 'thanks');

    const [next, after] = codex.last.sent('turn/start').map((sent) => (sent.input as Array<{ text: string }>).map((item) => item.text));
    expect(codex.last.sent('thread/resume')).toHaveLength(1);
    expect(next).toEqual([expect.stringContaining('### Turn 2\nPerson: use port 5433\nAgent: (this one was for you'), 'which port?']);
    expect(after).toEqual(['thanks']);
  });

  it('interrupts Codex on Stop, and the next message works as usual', async () => {
    const controller = new AbortController();
    const { codex, session } = connect(async (turn) => {
      if (turn.text === 'wait') {
        turn.started({ type: 'commandExecution', id: 'exec-1', command: "/bin/zsh -lc 'sleep 100'", cwd: '/work/app', status: 'inProgress', aggregatedOutput: null, exitCode: null });
        controller.abort();
        await new Promise(() => undefined);
      }
      turn.say('back');
    });

    const stopped = await collectTurn(session, 'wait', { signal: controller.signal });
    const next = await collectTurn(session, 'again');

    expect(codex.last.sent('turn/interrupt')).toHaveLength(1);
    expect(stopped.map((e) => e.type)).toContain('abort');
    expect(stopped).toContainEqual(expect.objectContaining({ type: 'tool_result', callId: 'exec-1', ok: false }));
    expect(said(next)).toEqual(['back']);
  });

  it('on Stop ends the commands the stopped turn started, and leaves running what an earlier turn started', async () => {
    const controller = new AbortController();
    const { codex, session } = connect(async (turn) => {
      if (turn.text === 'serve') {
        turn.started({ type: 'commandExecution', id: 'exec-server', command: "/bin/zsh -lc 'npm run dev'", cwd: '/work/app', status: 'inProgress', aggregatedOutput: null, exitCode: null });
        turn.say('The dev server runs.');
        return;
      }
      turn.started({ type: 'commandExecution', id: 'exec-wait', command: "/bin/zsh -lc 'sleep 100'", cwd: '/work/app', status: 'inProgress', aggregatedOutput: null, exitCode: null });
      controller.abort();
      await new Promise(() => undefined);
    });

    await collectTurn(session, 'serve');
    await collectTurn(session, 'wait', { signal: controller.signal });

    expect(codex.last.sent('thread/backgroundTerminals/terminate')).toEqual([{ threadId: 'thread-1', processId: '2' }]);
    expect([...codex.last.thread.terminals.keys()]).toEqual(['exec-server']);
  });

  it('shows the prompt of the last Codex call as how full the context is, not the sum of the turn', async () => {
    const { session } = connect(async (turn) => {
      turn.usage(150_000, 40, 148_000);
      turn.usage(152_000, 60, 150_000);
      turn.say('Done.');
    });

    const events = await collectTurn(session, 'fix it');

    expect(events.find((e) => e.type === 'provider_response')).toMatchObject({ contextTokens: 152_000 });
  });

  it('records the context window Codex runs the model with, for every surface to show', async () => {
    const { session } = connect(async (turn) => {
      turn.usage(1200, 40, 0, 380_000);
      turn.say('Hi.');
    });

    await collectTurn(session, 'hi');

    const model = session.getInfo().providers.find((p) => p.name === 'codex-agent')?.models.find((m) => m.id === CODEX_AGENT_STARTER_MODEL);
    expect(model?.contextWindow).toBe(380_000);
  });

  it('reports a failed Codex turn as an error', async () => {
    const { session } = connect(async () => ({ status: 'failed', error: 'You have hit your usage limit.' }));

    const events = await collectTurn(session, 'hi');

    expect(events).toContainEqual(expect.objectContaining({ type: 'error', kind: 'fatal', message: expect.stringContaining('usage limit') }));
  });

  it('ends the turn when Codex stops, and starts Codex again for the next message', async () => {
    let calls = 0;
    const { codex, session } = connect(async (turn) => {
      calls += 1;
      if (calls === 1) {
        turn.server.crash();
        await new Promise(() => undefined);
      }
      turn.say('fine now');
    });

    const failed = await collectTurn(session, 'hi');
    const next = await collectTurn(session, 'hi again');

    expect(failed).toContainEqual(expect.objectContaining({ type: 'error', kind: 'fatal', message: expect.stringContaining('Codex stopped') }));
    expect(codex.servers).toHaveLength(2);
    expect(said(next)).toEqual(['fine now']);
  });
});

describe("Codex's account limit", () => {
  /** As Codex 0.155.1 sent it on a Plus plan: one weekly window. `resetsAt` is in epoch seconds. */
  const rateLimits = (usedPercent: number, extra: Record<string, unknown> = {}) => ({
    rateLimits: {
      limitId: 'codex',
      limitName: null,
      primary: { usedPercent, windowDurationMins: 10080, resetsAt: 1792310000 },
      secondary: null,
      credits: { hasCredits: false, unlimited: false, balance: '0' },
      planType: 'plus',
      rateLimitReachedType: null,
      ...extra,
    },
  });
  const limitsIn = (events: ReadonlyArray<MoxxyEvent>) =>
    events.flatMap((e) => (e.type === 'plugin_event' && e.subtype === 'account_limit' ? [(e.payload as { limit: unknown }).limit] : []));

  it('reads how much of the window is used and when it resets, near from three quarters', async () => {
    let used = 10;
    const { session } = connect(async (turn) => {
      turn.server.notify('account/rateLimits/updated', rateLimits(used));
      turn.say('hi');
    });

    const first = await collectTurn(session, 'hi');
    used = 80;
    const second = await collectTurn(session, 'hi');

    expect(limitsIn(first)).toEqual([{ state: 'ok', usedPercent: 10, windowMinutes: 10080, resetsAt: 1792310000_000 }]);
    expect(limitsIn(second)).toEqual([{ state: 'near', usedPercent: 80, windowMinutes: 10080, resetsAt: 1792310000_000 }]);
  });

  it('keeps the window it knows when a rolling update leaves it out', async () => {
    let update = rateLimits(80);
    const { session } = connect(async (turn) => {
      turn.server.notify('account/rateLimits/updated', update);
      turn.say('hi');
    });

    await collectTurn(session, 'hi');
    update = rateLimits(0, { primary: null });
    const second = await collectTurn(session, 'hi');

    expect(limitsIn(second)).toEqual([]);
  });

  it('ends a turn Codex failed on its usage limit with the limit, not the raw error', async () => {
    const { session } = connect(async (turn) => {
      turn.server.notify('account/rateLimits/updated', rateLimits(100, { rateLimitReachedType: 'rate_limit_reached' }));
      return { status: 'failed', error: "You've hit your usage limit.", errorInfo: 'usageLimitExceeded' };
    });

    const events = await collectTurn(session, 'hi');

    expect(limitsIn(events)).toEqual([{ state: 'reached', usedPercent: 100, windowMinutes: 10080, resetsAt: 1792310000_000 }]);
    expect(events).toContainEqual(expect.objectContaining({ subtype: 'account_limit', payload: expect.objectContaining({ provider: 'codex-agent', agent: 'Codex' }) }));
    expect(events.some((e) => e.type === 'error')).toBe(false);
  });

  it('knows the limit is reached from the failure alone when Codex sent no update before it', async () => {
    const { session } = connect(async () => ({ status: 'failed', error: "You've hit your usage limit.", errorInfo: 'usageLimitExceeded' }));

    const events = await collectTurn(session, 'hi');

    expect(limitsIn(events)).toEqual([{ state: 'reached' }]);
  });
});

describe('one-off text calls', () => {
  it('asks Codex for plain text on a read-only thread it does not keep', async () => {
    const codex = new FakeCodex(async (turn) => turn.say(`summary of: ${turn.text.slice(0, 19)}`));
    const provider = new CodexAgentProvider({ startAppServer: codex.start, cwd: '/work/app' });

    const out: string[] = [];
    for await (const event of provider.stream({
      model: 'gpt-6-luna',
      system: 'Summarize.',
      messages: [{ role: 'user', content: [{ type: 'text', text: 'A long conversation' }] }],
    })) {
      if (event.type === 'text_delta') out.push(event.delta);
    }

    expect(out.join('')).toBe('summary of: A long conversation');
    expect(codex.last.sent('thread/start')[0]).toMatchObject({
      cwd: '/work/app',
      ephemeral: true,
      approvalPolicy: 'never',
      sandbox: 'read-only',
      model: 'gpt-6-luna',
      developerInstructions: 'Summarize.',
    });
    expect(codex.last.closed).toBe(true);
  });

  it('gives Codex the instructions of the request as developer instructions, not as words the person said', async () => {
    const codex = new FakeCodex(async (turn) => turn.say(`asked: ${turn.text}`));
    const provider = new CodexAgentProvider({ startAppServer: codex.start, cwd: '/work/app' });

    const out: string[] = [];
    for await (const event of provider.stream({
      model: 'gpt-6-luna',
      messages: [
        { role: 'system', content: [{ type: 'text', text: 'Plan search queries.' }] },
        { role: 'user', content: [{ type: 'text', text: 'Find the release date.' }] },
      ],
    })) {
      if (event.type === 'text_delta') out.push(event.delta);
    }

    expect(out.join('')).toBe('asked: Find the release date.');
    expect(codex.last.sent('thread/start')[0]).toMatchObject({ developerInstructions: 'Plan search queries.' });
  });
});

describe('an MCP server set up both in Moxxy and in Codex', () => {
  it("reaches Codex once, through Codex's own setup; one switched off there is still lent", async () => {
    const mcpTool = (name: string) => defineTool({ name, description: name, inputSchema: z.object({}), handler: async () => 'ok' });
    const results: Record<string, { isError?: boolean }> = {};
    const { codex, session } = connect(
      async (turn) => {
        for (const name of ['mcp__notes__read', 'mcp__vault__secret_word']) results[name] = await turn.callMoxxyTool(name, {});
        turn.say('ok');
      },
      { mcpServers: { vault: { enabled: true }, notes: { enabled: false } } },
    );
    session.pluginHost.registerStatic(definePlugin({ name: 'mcp-servers', tools: [mcpTool('mcp__vault__secret_word'), mcpTool('mcp__notes__read')] }));
    session.setPermissionResolver(allowAll);

    await collectTurn(session, 'which tools?');
    await collectTurn(session, 'and now?');

    expect(results['mcp__notes__read']?.isError).toBeFalsy();
    expect(results['mcp__vault__secret_word']?.isError).toBe(true);
    expect(codex.last.sent('thread/start')).toHaveLength(1);
  });

  it("is lent from Moxxy once Codex's own copy fails to start, in the same thread", async () => {
    const tool = (name: string) => defineTool({ name, description: name, inputSchema: z.object({}), handler: async () => 'ok' });
    const results: Array<{ isError?: boolean }> = [];
    const { codex, session } = connect(
      async (turn) => {
        results.push(await turn.callMoxxyTool('mcp__vault__secret_word', {}));
        turn.server.notify('mcpServer/startupStatus/updated', { name: 'vault', status: 'failed', threadId: turn.threadId, error: 'needs sign-in', failureReason: 'reauthenticationRequired' });
        results.push(await turn.callMoxxyTool('mcp__vault__secret_word', {}));
        turn.say('ok');
      },
      { mcpServers: { vault: { enabled: true } } },
    );
    // Another lent tool keeps Moxxy's catalog in the list Codex reads as the thread opens.
    session.pluginHost.registerStatic(definePlugin({ name: 'mcp-servers', tools: [tool('mcp__vault__secret_word'), tool('lookup')] }));
    session.setPermissionResolver(allowAll);

    await collectTurn(session, 'use the vault');
    await collectTurn(session, 'again');

    expect(results.map((result) => Boolean(result.isError))).toEqual([true, false, false, false]);
    expect(codex.last.sent('thread/start')).toHaveLength(1);
  });
});

describe('the Moxxy tools Codex gets', () => {
  it('include recall, which searches the whole conversation, and not what Codex has its own of', () => {
    const tools = ['Read', 'recall', 'session_recall', 'present_view'].map((name) => ({ name }) as ToolDef);

    expect(toolsLentToCodex(tools).map((tool) => tool.name)).toEqual(['recall', 'present_view']);
  });
});

describe('work Codex leaves running when its turn ends', () => {
  /** Codex does not start a turn when it finishes (checked with 0.155.1): Moxxy opens one to show the end, sending Codex nothing. */
  async function leaveRunning(start: (turn: Parameters<CodexScene>[0]) => void, defaults?: FakeCodexDefaults) {
    let later: ((method: string, params: Record<string, unknown>) => void) | undefined;
    let ids = { threadId: '', turnId: '' };
    const { codex, session, pool } = connect(async (turn) => {
      if (turn.text === '2+2?') return turn.say('4');
      ids = { threadId: turn.threadId, turnId: turn.id };
      later = (method, params) => turn.server.notify(method, params);
      start(turn);
      turn.say('started');
    }, defaults);
    session.setPermissionResolver(allowAll);
    const first = await collectTurn(session, 'Start it and do not wait');
    return { codex, session, pool, first, ids, later: (method: string, params: Record<string, unknown>) => later?.(method, params) };
  }

  const opened = (session: Session) => session.log.ofType('user_prompt').filter((e) => e.origin?.kind === 'agent');

  it('shows a command still running in the background as such, and its end in a turn Moxxy opens for it', async () => {
    const command = { type: 'commandExecution', id: 'bg-1', command: "/bin/zsh -lc 'sleep 25 && echo BG-OK'", cwd: '/work/app', status: 'inProgress', aggregatedOutput: null, exitCode: null };
    const { codex, session, first, ids, later } = await leaveRunning((turn) => turn.started(command));

    expect(first.filter((e) => e.type === 'tool_result')).toEqual([
      expect.objectContaining({ callId: 'bg-1', ok: true, output: 'Still running in the background when Codex ended its turn.' }),
    ]);

    later('item/completed', { ...ids, item: { ...command, status: 'completed', aggregatedOutput: 'BG-OK\n', exitCode: 0 } });
    await vi.waitFor(() => expect(opened(session)).toHaveLength(1));
    const turn = opened(session)[0];
    await vi.waitFor(() => expect(session.log.slice().some((e) => e.type === 'provider_response' && turn && e.turnId === turn.turnId)).toBe(true));

    expect(turn).toMatchObject({ origin: { kind: 'agent', name: 'A command Codex left running finished' } });
    const inIt = session.log.slice().filter((e) => turn && e.turnId === turn.turnId);
    expect(inIt.filter((e) => e.type === 'tool_call_requested')).toEqual([expect.objectContaining({ name: 'Bash', input: { command: 'sleep 25 && echo BG-OK', cwd: '/work/app' } })]);
    expect(inIt.filter((e) => e.type === 'tool_result')).toEqual([expect.objectContaining({ ok: true, output: 'BG-OK\n' })]);
    expect(codex.last.sent('turn/start')).toHaveLength(1);

    expect(said(await collectTurn(session, '2+2?'))).toEqual(['4']);
  });

  it('opens the turn when the conversation went to another connection and came back while the command ran', async () => {
    const command = { type: 'commandExecution', id: 'bg-2', command: "/bin/zsh -lc 'sleep 20'", cwd: '/work/app', status: 'inProgress', aggregatedOutput: null, exitCode: null };
    const { codex, session, pool, ids, later } = await leaveRunning((turn) => turn.started(command));
    addFakeProvider(session, new FakeProvider({ name: 'stand-in', script: [] }));

    // The runner switches connections this way: a fresh client each time the conversation comes back.
    session.providers.setActive('stand-in');
    session.providers.replace(
      defineProvider({ name: 'codex-agent', models: [], createClient: () => new CodexAgentProvider({ startAppServer: codex.start, sessions: pool }) }),
    );
    session.providers.setActive('codex-agent');

    later('item/completed', { ...ids, item: { ...command, status: 'completed', aggregatedOutput: '', exitCode: 0 } });
    await vi.waitFor(() => expect(opened(session)).toHaveLength(1));
  });

  it("shows a subagent's work as it happens after the turn, and its answer in a turn Moxxy opens for it", async () => {
    const activity = (kind: string) => ({ type: 'subAgentActivity', id: `act-${kind}`, kind, agentThreadId: 'thread-child', agentPath: '/root/check_later' });
    const child = { threadId: 'thread-child', turnId: 'turn-child' };
    const { codex, session, ids, later } = await leaveRunning((turn) => turn.server.notify('item/started', { threadId: turn.threadId, turnId: turn.id, item: activity('started') }));

    later('item/completed', { ...child, item: { type: 'commandExecution', id: 'exec-c', command: 'sleep 25', cwd: '/work/app', status: 'completed', aggregatedOutput: '', exitCode: 0 } });
    later('item/completed', { ...child, item: { type: 'agentMessage', id: 'msg-c', text: 'DONE-7', phase: 'final_answer' } });
    later('item/started', { ...ids, turnId: 'turn-x', item: activity('completed') });
    await vi.waitFor(() => expect(opened(session)).toHaveLength(1));
    const turn = opened(session)[0];
    await vi.waitFor(() => expect(session.log.slice().some((e) => e.type === 'provider_response' && turn && e.turnId === turn.turnId)).toBe(true));

    expect(turn).toMatchObject({ origin: { kind: 'agent', name: 'check later finished in the background', workId: 'thread-child' } });
    const before = session.log.slice().filter((e) => turn && e.seq < turn.seq);
    expect(before.some((e) => e.type === 'plugin_event' && e.subtype === 'subagent_tool_call')).toBe(true);
    const inIt = session.log.slice().filter((e) => turn && e.turnId === turn.turnId);
    expect(inIt.flatMap((e) => (e.type === 'plugin_event' ? [[e.subtype, e.payload]] : []))).toEqual(
      expect.arrayContaining([['subagent_completed', expect.objectContaining({ childSessionId: 'thread-child', text: 'DONE-7' })]]),
    );
    expect(codex.last.sent('turn/start')).toHaveLength(1);
  });

  const workOf = (session: Session, subtype: string) =>
    session.log.ofType('plugin_event').filter((e) => e.pluginId === AGENT_CONNECTION_PLUGIN_ID && e.subtype === subtype).map((e) => e.payload);

  it('lists a command Codex left running while it runs, records how it ended, and names it in the turn opened for its end', async () => {
    const command = { type: 'commandExecution', id: 'bg-1', command: "/bin/zsh -lc 'sleep 25 && echo BG-OK'", cwd: '/work/app', status: 'inProgress', aggregatedOutput: null, exitCode: null };
    const { session, ids, later } = await leaveRunning((turn) => turn.started(command));
    await vi.waitFor(() => expect(session.getInfo().backgroundWork).toEqual([{ id: 'bg-1', kind: 'command', label: 'sleep 25 && echo BG-OK' }]));

    later('item/completed', { ...ids, item: { ...command, status: 'completed', aggregatedOutput: 'BG-OK\n', exitCode: 0 } });
    await vi.waitFor(() => expect(opened(session)).toHaveLength(1));

    expect(workOf(session, 'background_work_ended')).toEqual([
      { provider: 'codex-agent', id: 'bg-1', kind: 'command', label: 'sleep 25 && echo BG-OK', status: 'completed', output: 'BG-OK\n' },
    ]);
    expect(session.getInfo().backgroundWork).toEqual([]);
    expect(opened(session)[0]?.origin).toMatchObject({ workId: 'bg-1' });
  });

  it('reads what a command prints while Codex runs it, in the turn that started it and after', async () => {
    const command = { type: 'commandExecution', id: 'bg-1', command: "/bin/zsh -lc 'npm run dev'", cwd: '/work/app', status: 'inProgress', aggregatedOutput: null, exitCode: null };
    const { session, ids, later } = await leaveRunning((turn) => {
      turn.started(command);
      turn.server.notify('item/commandExecution/outputDelta', { threadId: turn.threadId, turnId: turn.id, itemId: 'bg-1', delta: 'compiling\n' });
    });
    expect(await session.readBackgroundOutput('bg-1')).toBe('compiling\n');

    later('item/commandExecution/outputDelta', { ...ids, itemId: 'bg-1', delta: '\u001b[32mready\u001b[0m\n' });
    later('item/commandExecution/outputDelta', { ...ids, threadId: 'thread-child', itemId: 'bg-1', delta: 'from a subagent' });
    await vi.waitFor(async () => expect(await session.readBackgroundOutput('bg-1')).toBe('compiling\nready\n'));
    expect(await session.readBackgroundOutput('bg-9')).toBeNull();

    later('item/completed', { ...ids, item: { ...command, status: 'completed', aggregatedOutput: 'compiling\n\u001b[32mready\u001b[0m\n', exitCode: 0 } });
    await vi.waitFor(() => expect(session.getInfo().backgroundWork).toEqual([]));
    expect(workOf(session, 'background_work_ended')).toEqual([expect.objectContaining({ id: 'bg-1', output: 'compiling\nready\n' })]);
    expect(await session.readBackgroundOutput('bg-1')).toBeNull();
  });

  it('does not call a running command silent before Codex has sent anything it printed', async () => {
    const command = { type: 'commandExecution', id: 'bg-1', command: "/bin/zsh -lc 'python3 -m http.server'", cwd: '/work/app', status: 'inProgress', aggregatedOutput: null, exitCode: null };
    const { session, ids, later } = await leaveRunning((turn) => turn.started(command));
    expect(await session.readBackgroundOutput('bg-1')).toBeNull();

    later('item/commandExecution/outputDelta', { ...ids, itemId: 'bg-1', delta: 'GET / 200\n' });
    await vi.waitFor(async () => expect(await session.readBackgroundOutput('bg-1')).toBe('GET / 200\n'));
  });

  it("lists a subagent going on after the turn, with what it says as it works, until it ends", async () => {
    const activity = (kind: string) => ({ type: 'subAgentActivity', id: `act-${kind}`, kind, agentThreadId: 'thread-child', agentPath: '/root/check_later' });
    const child = { threadId: 'thread-child', turnId: 'turn-child' };
    const { session, ids, later } = await leaveRunning((turn) => turn.server.notify('item/started', { threadId: turn.threadId, turnId: turn.id, item: activity('started') }));
    await vi.waitFor(() => expect(session.getInfo().backgroundWork).toEqual([{ id: 'thread-child', kind: 'agent', label: 'check later' }]));

    later('item/completed', { ...child, item: { type: 'agentMessage', id: 'msg-1', text: 'Checking the folder.', phase: 'commentary' } });
    await vi.waitFor(() => expect(session.log.ofType('plugin_event').some((e) => e.subtype === 'subagent_message')).toBe(true));
    expect(opened(session)).toHaveLength(0);

    later('item/started', { ...ids, turnId: 'turn-x', item: activity('completed') });
    await vi.waitFor(() => expect(session.getInfo().backgroundWork).toEqual([]));
  });

  it('counts as in use while a command it started runs, also one a failed turn left behind that Moxxy does not list', async () => {
    const command = { type: 'commandExecution', id: 'bg-1', command: "/bin/zsh -lc 'npm run dev'", cwd: '/work/app', status: 'inProgress', aggregatedOutput: null, exitCode: null };
    const { codex, session, pool } = connect(async (turn) => {
      turn.started(command);
      return { status: 'failed', error: 'the model is overloaded' };
    });
    const agent = () => pool.inUse(String(session.id));
    await collectTurn(session, 'start the dev server');
    expect(session.getInfo().backgroundWork).toEqual([]);
    expect(agent()).toBe('its agent works in the background');

    codex.last.notify('item/completed', { threadId: codex.last.thread.id, turnId: 'turn-1', item: { ...command, status: 'completed', aggregatedOutput: '', exitCode: 0 } });
    await vi.waitFor(() => expect(agent()).toBeUndefined());
  });

  it('counts as in use while a subagent goes on after the turn, and not once it ended and that was shown', async () => {
    const activity = (kind: string) => ({ type: 'subAgentActivity', id: `act-${kind}`, kind, agentThreadId: 'thread-child', agentPath: '/root/check_later' });
    const { session, pool, ids, later } = await leaveRunning((turn) => turn.server.notify('item/started', { threadId: turn.threadId, turnId: turn.id, item: activity('started') }));
    const agent = () => pool.inUse(String(session.id));
    expect(agent()).toBe('its agent works in the background');

    later('item/started', { ...ids, turnId: 'turn-x', item: activity('completed') });

    await vi.waitFor(() => expect(opened(session)).toHaveLength(1));
    await vi.waitFor(() => expect(agent()).toBeUndefined());
  });

  it('stops a command Codex left running, and says when it runs no such command', async () => {
    const command = { type: 'commandExecution', id: 'bg-1', command: "/bin/zsh -lc 'npm run dev'", cwd: '/work/app', status: 'inProgress', aggregatedOutput: null, exitCode: null };
    const { codex, session, ids, later } = await leaveRunning((turn) => turn.started(command));
    later('item/commandExecution/outputDelta', { ...ids, itemId: 'bg-1', delta: 'ready' });

    expect(await session.stopBackgroundWork('bg-1')).toBe(true);
    expect(await session.stopBackgroundWork('bg-9')).toBe(false);
    expect(codex.last.sent('thread/backgroundTerminals/terminate')).toEqual([expect.objectContaining({ threadId: 'thread-1' })]);
    expect([...codex.last.thread.terminals.keys()]).toEqual([]);

    // A stopped command ends as stopped, and no turn of Codex follows it: the person ended it.
    await vi.waitFor(() => expect(session.getInfo().backgroundWork).toEqual([]));
    const ended = session.log.ofType('plugin_event').find((e) => e.subtype === 'background_work_ended');
    expect(ended?.payload).toMatchObject({ id: 'bg-1', status: 'stopped', output: 'ready' });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(session.log.ofType('user_prompt')).toHaveLength(1);
  });

  it("stops a subagent going on after the turn by interrupting the subagent's own turn", async () => {
    const activity = (kind: string) => ({ type: 'subAgentActivity', id: `act-${kind}`, kind, agentThreadId: 'thread-child', agentPath: '/root/check_later' });
    const { codex, session, ids, later } = await leaveRunning((turn) => turn.server.notify('item/started', { threadId: turn.threadId, turnId: turn.id, item: activity('started') }));
    later('turn/started', { threadId: 'thread-child', turn: { id: 'turn-child', status: 'inProgress' } });
    await vi.waitFor(() => expect(session.getInfo().backgroundWork).toHaveLength(1));

    expect(await session.stopBackgroundWork('thread-child')).toBe(true);
    expect(codex.last.sent('turn/interrupt')).toContainEqual({ threadId: 'thread-child', turnId: 'turn-child' });
    later('item/completed', { ...ids, item: activity('interrupted') });

    await vi.waitFor(() => expect(session.getInfo().backgroundWork).toEqual([]));
    const ended = session.log.ofType('plugin_event').find((e) => e.subtype === 'subagent_completed');
    expect(ended?.payload).toMatchObject({ childSessionId: 'thread-child', stopReason: 'stopped' });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(session.log.ofType('user_prompt')).toHaveLength(1);
  });

  it("stops a subagent whose own turn started while the conversation's turn still ran, as Codex sends it", async () => {
    const activity = (kind: string) => ({ type: 'subAgentActivity', id: `act-${kind}`, kind, agentThreadId: 'thread-child', agentPath: '/root/sleep_then_done' });
    const { codex, session, ids, later } = await leaveRunning((turn) => {
      turn.server.notify('item/started', { threadId: turn.threadId, turnId: turn.id, item: activity('started') });
      turn.server.notify('turn/started', { threadId: 'thread-child', turn: { id: 'turn-child', status: 'inProgress' } });
    });
    await vi.waitFor(() => expect(session.getInfo().backgroundWork).toHaveLength(1));

    expect(await session.stopBackgroundWork('thread-child')).toBe(true);
    expect(codex.last.sent('turn/interrupt')).toContainEqual({ threadId: 'thread-child', turnId: 'turn-child' });
    // Codex 0.163 ends only the subagent's own turn; the conversation's thread hears nothing.
    later('turn/completed', { threadId: 'thread-child', turn: { id: 'turn-child', status: 'interrupted' } });

    await vi.waitFor(() => expect(session.getInfo().backgroundWork).toEqual([]));
    const ended = session.log.ofType('plugin_event').find((e) => e.subtype === 'subagent_completed');
    expect(ended?.payload).toMatchObject({ childSessionId: 'thread-child', stopReason: 'stopped' });
    later('item/completed', { ...ids, item: activity('interrupted') });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(session.log.ofType('user_prompt')).toHaveLength(1);
    expect(session.log.ofType('plugin_event').filter((e) => e.subtype === 'subagent_completed')).toHaveLength(1);
  });

  /** A conversation whose turn `start` began some subagents in, which `helpers` hands back by name. */
  async function leaveToSubagents(start: (turn: FakeCodexTurn, subagent: (name: string) => FakeSubagent) => void, defaults?: FakeCodexDefaults) {
    const left = await leaveRunning((turn) => start(turn, (name) => turn.server.startSubagent(turn, name)), defaults);
    const listed = () => left.session.getInfo().backgroundWork;
    const terminated = () => left.codex.last.sent('thread/backgroundTerminals/terminate').map((sent) => sent.threadId);
    return { ...left, listed, terminated, helper: (name: string) => left.codex.last.subagent(name) };
  }

  it('goes on showing a command a finished subagent left running, with what it prints, and stops it in the thread it runs in', async () => {
    const { session, helper, listed, terminated } = await leaveToSubagents((_turn, subagent) => {
      const ticker = subagent('ticker');
      ticker.runs('exec-1', './tick.sh one');
      ticker.prints('exec-1', 'tick 1\n');
      ticker.answers('left it running');
    });
    await vi.waitFor(() => expect(listed()).toEqual([{ id: 'exec-1', kind: 'command', label: './tick.sh one' }]));
    expect(await session.readBackgroundOutput('exec-1')).toBe('tick 1\n');

    helper('ticker').prints('exec-1', 'tick 2\n');
    await vi.waitFor(async () => expect(await session.readBackgroundOutput('exec-1')).toBe('tick 1\ntick 2\n'));

    expect(await session.stopBackgroundWork('exec-1')).toBe(true);
    await vi.waitFor(() => expect(listed()).toEqual([]));
    expect(terminated()).toEqual(['thread-of-ticker']);
    expect(workOf(session, 'background_work_ended')).toEqual([expect.objectContaining({ id: 'exec-1', status: 'stopped', output: 'tick 1\ntick 2\n' })]);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(opened(session)).toHaveLength(0);
  });

  it('lists only what runs once a subagent is done: a command that ended before it is not background work, one that ends later shows its end in a turn Moxxy opens', async () => {
    const { session, helper, listed } = await leaveToSubagents((_turn, subagent) => {
      const ticker = subagent('ticker');
      ticker.runs('exec-quick', 'echo quick');
      ticker.ends('exec-quick');
      ticker.runs('exec-1', './tick.sh one 12');
      ticker.answers('left it running');
    });
    await vi.waitFor(() => expect(listed()?.map((work) => work.id)).toEqual(['exec-1']));

    helper('ticker').prints('exec-1', 'finished\n');
    helper('ticker').ends('exec-1');
    await vi.waitFor(() => expect(opened(session)).toHaveLength(1));

    expect(opened(session)[0]?.origin).toMatchObject({ name: 'A command Codex left running finished', workId: 'exec-1' });
    expect(workOf(session, 'background_work_ended')).toEqual([expect.objectContaining({ id: 'exec-1', status: 'completed', output: 'finished\n' })]);
    expect(listed()).toEqual([]);
    await vi.waitFor(() => expect(session.log.slice().filter((e) => e.type === 'tool_result')).toEqual([expect.objectContaining({ ok: true, output: 'finished\n' })]));
  });

  it("stops one subagent's command and leaves another's, also one of a subagent a subagent started", async () => {
    const { session, listed, terminated } = await leaveToSubagents((turn, subagent) => {
      const alpha = subagent('alpha');
      const inner = turn.server.startSubagent(alpha, 'inner');
      inner.runs('exec-inner', './tick.sh inner');
      inner.answers('inner left it');
      alpha.runs('exec-alpha', './tick.sh alpha');
      alpha.answers('alpha left it');
    });
    await vi.waitFor(() => expect(listed()?.map((work) => work.id)).toEqual(['exec-inner', 'exec-alpha']));

    expect(await session.stopBackgroundWork('exec-inner')).toBe(true);
    await vi.waitFor(() => expect(listed()?.map((work) => work.id)).toEqual(['exec-alpha']));
    expect(await session.stopBackgroundWork('exec-alpha')).toBe(true);
    await vi.waitFor(() => expect(listed()).toEqual([]));
    expect(terminated()).toEqual(['thread-of-inner', 'thread-of-alpha']);
  });

  it('keeps a command a subagent left running through more work for that subagent, beside what this leaves running', async () => {
    const { helper, listed } = await leaveToSubagents((_turn, subagent) => {
      const ticker = subagent('ticker');
      ticker.runs('exec-1', './tick.sh one');
      ticker.answers('left it running');
      ticker.start('interacted');
      ticker.runs('exec-2', './tick.sh two');
    });
    await vi.waitFor(() => expect(listed()?.map((work) => work.id)).toEqual(['exec-1']));

    helper('ticker').answers('left another running');

    await vi.waitFor(() => expect(listed()?.map((work) => work.id)).toEqual(['exec-1', 'exec-2']));
  });

  it('counts as in use while a command of a finished subagent runs, and no longer', async () => {
    const { session, pool, listed } = await leaveToSubagents((_turn, subagent) => {
      const ticker = subagent('ticker');
      ticker.runs('exec-1', './tick.sh one');
      ticker.answers('left it running');
    });
    const agent = () => pool.inUse(String(session.id));
    await vi.waitFor(() => expect(listed()).toHaveLength(1));
    expect(agent()).toBe('its agent works in the background');

    await session.stopBackgroundWork('exec-1');
    await vi.waitFor(() => expect(agent()).toBeUndefined());
  });

  it('stops the commands a working subagent started together with it, and leaves those of others', async () => {
    const { session, helper, listed } = await leaveToSubagents((_turn, subagent) => {
      const ticker = subagent('ticker');
      ticker.runs('exec-1', './tick.sh one');
      ticker.runs('exec-2', 'sleep 60');
      const other = subagent('other');
      other.runs('exec-other', 'npm run dev');
      other.answers('left it running');
    });
    await vi.waitFor(() => expect(listed()?.map((work) => work.id)).toEqual(['exec-other', 'thread-of-ticker']));

    expect(await session.stopBackgroundWork('thread-of-ticker')).toBe(true);
    await vi.waitFor(() => expect([...helper('ticker').terminals.keys()]).toEqual([]));
    await vi.waitFor(() => expect(listed()?.map((work) => work.id)).toEqual(['exec-other']));
    expect(workOf(session, 'background_work_ended')).toEqual(['exec-1', 'exec-2'].map((id) => expect.objectContaining({ id, status: 'stopped' })));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(opened(session)).toHaveLength(0);
  });

  it('goes on showing a command Codex did not end with its subagent, and its end as that of any other', async () => {
    const { session, helper, listed } = await leaveToSubagents((_turn, subagent) => subagent('ticker').runs('exec-1', './tick.sh one'), { refuseStop: 'commands' });

    expect(await session.stopBackgroundWork('thread-of-ticker')).toBe(true);
    await vi.waitFor(() => expect(listed()?.map((work) => work.id)).toEqual(['exec-1']));
    expect(await session.stopBackgroundWork('exec-1')).toBe(false);

    helper('ticker').ends('exec-1');
    await vi.waitFor(() => expect(opened(session)).toHaveLength(1));
    expect(workOf(session, 'background_work_ended')).toEqual([expect.objectContaining({ id: 'exec-1', status: 'completed' })]);
  });

  it("shows a finished subagent's command while the conversation's turn goes on, and adds nothing to that turn when the person stops it", async () => {
    let finish = () => {};
    const { codex, session } = connect(async (turn) => {
      const ticker = turn.server.startSubagent(turn, 'ticker');
      turn.server.startSubagent(turn, 'other');
      ticker.runs('exec-1', './tick.sh one');
      ticker.answers('left it running');
      await new Promise<void>((resolve) => (finish = resolve));
      turn.say('done');
    });
    const listed = () => session.getInfo().backgroundWork?.map((work) => work.id);
    const turn = collectTurn(session, 'Start it and go on');
    await vi.waitFor(() => expect(listed()).toEqual(['exec-1', 'thread-of-other']));
    codex.last.subagent('other').answers('nothing left');
    await vi.waitFor(() => expect(listed()).toEqual(['exec-1']));

    expect(await session.stopBackgroundWork('exec-1')).toBe(true);
    await vi.waitFor(() => expect(session.getInfo().backgroundWork).toEqual([]));
    finish();

    const events = await turn;
    expect(said(events)).toEqual(['done']);
    expect(events.filter((e) => e.type === 'tool_call_requested')).toEqual([]);
    expect(workOf(session, 'background_work_ended')).toEqual([expect.objectContaining({ id: 'exec-1', status: 'stopped' })]);
  });

  it('lists no background work for subagents that end in the turn that started them and leave nothing', async () => {
    const { session } = connect(async (turn) => {
      const first = turn.server.startSubagent(turn, 'first');
      const second = turn.server.startSubagent(turn, 'second');
      first.runs('exec-1', 'echo quick');
      first.ends('exec-1');
      first.answers('one');
      await new Promise((resolve) => setTimeout(resolve, 20));
      second.answers('two');
      turn.say('done');
    });

    await collectTurn(session, 'Ask two');

    expect(workOf(session, 'background_work')).toEqual([]);
  });

  it('says so when Codex does not stop a command or a subagent, and the command then ends as any other', async () => {
    const command = { type: 'commandExecution', id: 'bg-1', command: 'sleep 9', cwd: '/work/app', status: 'inProgress', aggregatedOutput: null, exitCode: null };
    const { session, ids, later } = await leaveRunning(
      (turn) => {
        turn.started(command);
        turn.server.notify('item/started', { threadId: turn.threadId, turnId: turn.id, item: { type: 'subAgentActivity', id: 'act', kind: 'started', agentThreadId: 'thread-child', agentPath: '/root/check_later' } });
        turn.server.notify('turn/started', { threadId: 'thread-child', turn: { id: 'turn-child', status: 'inProgress' } });
      },
      { refuseStop: true },
    );
    await vi.waitFor(() => expect(session.getInfo().backgroundWork).toHaveLength(2));

    expect(await session.stopBackgroundWork('bg-1')).toBe(false);
    expect(await session.stopBackgroundWork('thread-child')).toBe(false);

    later('item/completed', { ...ids, item: { ...command, status: 'completed', aggregatedOutput: 'ok', exitCode: 0 } });
    await vi.waitFor(() => expect(session.getInfo().backgroundWork?.map((work) => work.id)).toEqual(['thread-child']));
    const ended = session.log.ofType('plugin_event').find((e) => e.subtype === 'background_work_ended');
    expect(ended?.payload).toMatchObject({ id: 'bg-1', status: 'completed' });
  });

  it('shows what finished while the person was already writing in their next turn instead', async () => {
    const command = { type: 'commandExecution', id: 'bg-2', command: 'sleep 1', cwd: '/work/app', status: 'inProgress', aggregatedOutput: null, exitCode: null };
    const { session, ids, later } = await leaveRunning((turn) => turn.started(command));
    const prompt = collectTurn(session, '2+2?');
    later('item/completed', { ...ids, item: { ...command, status: 'completed', aggregatedOutput: 'ok', exitCode: 0 } });

    const next = await prompt;
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(said(next)).toEqual(['4']);
    const shown = session.log.slice().filter((e) => e.type === 'tool_result' && e.ok && e.output === 'ok');
    expect(shown).toHaveLength(1);
  });
});

describe('live signals while Codex works', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  /** The stages and moments the chat is told of during one turn of `scene`. */
  async function signalsOf(scene: CodexScene): Promise<Array<{ phase?: string; ts: number }>> {
    const { session } = connect(scene);
    const seen: Array<{ phase?: string; ts: number }> = [];
    session.onTurnActivity((activity) => seen.push(activity));
    await collectTurn(session, 'go');
    return seen;
  }

  it('tell a lost connection from a request that failed, while Codex tries again by itself', async () => {
    const retrying = (turn: FakeCodexTurn, codexErrorInfo: unknown, threadId = turn.threadId) =>
      turn.server.notify('error', { threadId, turnId: turn.id, willRetry: true, error: { message: 'Reconnecting... 1/5', codexErrorInfo, additionalDetails: null } });

    const phases = async (codexErrorInfo: unknown, threadId?: string) =>
      (await signalsOf(async (turn) => {
        retrying(turn, codexErrorInfo, threadId);
        turn.say('done');
      })).map((signal) => signal.phase);

    expect(await phases({ responseStreamDisconnected: { httpStatusCode: null } })).toContain('reconnecting');
    expect(await phases({ httpConnectionFailed: { httpStatusCode: null } })).toContain('reconnecting');
    const failed = await phases({ responseStreamConnectionFailed: { httpStatusCode: 503 } });
    expect(failed).toContain('retrying');
    expect(failed).not.toContain('reconnecting');
    expect(await phases('serverOverloaded')).toContain('retrying');
    // A helper's own trouble is not the conversation's.
    expect(await phases('serverOverloaded', 'helper-thread')).not.toContain('retrying');
  });

  it('come from everything Codex sends, also the output of a command still running', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: 1_000_000 });

    const seen = await signalsOf(async (turn) => {
      turn.started({ type: 'commandExecution', id: 'c1', command: 'pnpm test', cwd: '/work/app', status: 'inProgress' });
      await new Promise((resolve) => setTimeout(resolve, 20));
      vi.setSystemTime(1_030_000);
      turn.server.notify('item/commandExecution/outputDelta', { threadId: turn.threadId, turnId: turn.id, itemId: 'c1', delta: '.' });
      await new Promise((resolve) => setTimeout(resolve, 20));
      vi.setSystemTime(1_060_000);
      turn.completed({ type: 'commandExecution', id: 'c1', command: 'pnpm test', cwd: '/work/app', status: 'completed', aggregatedOutput: '.', exitCode: 0 });
      turn.say('done');
    });

    expect(seen).toContainEqual(expect.objectContaining({ ts: 1_030_000 }));
  });
});
