/**
 * An agent that leaves a command running, says later how it ended and goes on
 * by itself, end to end: a real Moxxy session and loop and the real connection.
 * The agent is the stand-in, with the updates in the order agy 1.6.6 sends them.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod/v3';
import { AGENT_CONNECTION_PLUGIN_ID, definePlugin, defineTool, type AgentStepEvent, type AgentStepRequest, type AgentTurnStart, type PermissionResolver } from '@moxxy/sdk';
import { collectTurn, newTurnId, type Session } from '@moxxy/core';
import { createFakeSession, hurryPauses } from '@moxxy/testing';
import { defaultModePlugin } from '@moxxy/mode-default';
import { AgentSessionPool } from '@moxxy/agent-connection-kit';
import { AcpAgentProvider } from './agent-provider.js';
import type { AcpAgentSession } from './acp-session.js';
import { OPENCODE_AGENT, type AcpAgentSpec } from './agents.js';
import type { CommandAccess } from './left-commands.js';
import { FakeOpenCode, type FakeOpenCodeServer, type FakeTurn, type OpenCodeScene } from './fake-opencode.testkit.js';

const AGENT: AcpAgentSpec = { ...OPENCODE_AGENT, providerId: 'agent', label: 'Agent', hidesBackgroundWork: true, saysHowCommandsEnd: true };
const DEV = 'npm run dev';

const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const allowAll: PermissionResolver = { name: 'allow-all', check: async () => ({ mode: 'allow' }) };

function connect(scene: OpenCodeScene, opts: { readonly commands?: CommandAccess; readonly resolver?: PermissionResolver } = {}) {
  const program = new FakeOpenCode(scene, { models: [{ id: 'gemini' }], model: 'gemini' });
  const pool = new AgentSessionPool<AcpAgentSession>({ limit: 4 });
  const provider = new AcpAgentProvider({
    agent: AGENT,
    startAgent: async (start) => ({ ...(await program.start(start)), ...(opts.commands ? { commands: opts.commands } : {}) }),
    sessions: pool,
    model: 'gemini',
  });
  const session = createFakeSession({ provider, cwd: '/work/app' });
  session.pluginHost.registerStatic(defaultModePlugin);
  session.setPermissionResolver(opts.resolver ?? allowAll);
  cleanups.push(() => session.close(), () => pool.closeAll());
  return { program, session, provider, pool, agent: () => pool.inUse(String(session.id)) };
}

/** The updates of one command, as agy names and shapes them. */
function command(server: FakeOpenCodeServer, id: string, line = DEV) {
  const call = { toolCallId: id, name: 'run_command', title: line, kind: 'execute', rawInput: { CommandLine: line, IsDaemon: true, WaitMsBeforeAsync: 500 } };
  const update = (fields: Record<string, unknown>) => server.update(server.session, { sessionUpdate: 'tool_call_update', ...call, ...fields });
  const answered = (status: 'completed' | 'failed', output: string, exit_code: number) =>
    update({ status, content: [{ type: 'content', content: { type: 'text', text: output } }], rawOutput: { output, exit_code } });
  return {
    /** agy sends its use of tokens just before the call, then asks, and starts the command once allowed. */
    async start(): Promise<boolean> {
      used(server);
      server.update(server.session, { sessionUpdate: 'tool_call', ...call, status: 'in_progress' });
      update({ status: 'pending' });
      const answer = (await server.request('session/request_permission', {
        sessionId: server.session.id,
        toolCall: { sessionUpdate: 'tool_call', ...call },
        options: [{ optionId: 'allow', kind: 'allow_once' }, { optionId: 'deny', kind: 'reject_once' }],
      })) as { outcome: { optionId?: string } };
      const allowed = answer.outcome.optionId === 'allow';
      await pause(10);
      update({ status: allowed ? 'in_progress' : 'failed' });
      return allowed;
    },
    exits: (code: number, printed: string) => answered('completed', `Duration: 13s\nCommand exited with code ${code}.\n\nCommand output:\n${printed}`, code),
    isEnded: (printed: string) => answered('failed', `Command was terminated by signal or canceled.\n\nCommand output:\n${printed}`, -1),
  };
}

/** What agy says at one of its steps; `usage_update` closes the step. */
function says(server: FakeOpenCodeServer, step: number, text: string): void {
  for (const chunk of text.match(/.{1,6}/gs) ?? []) server.update(server.session, { sessionUpdate: 'agent_message_chunk', messageId: `step-${step}`, content: { type: 'text', text: chunk } });
}
const used = (server: FakeOpenCodeServer) => server.update(server.session, { sessionUpdate: 'usage_update', used: 9000, size: 1_048_576 });

const startsServer: OpenCodeScene = async ({ server }) => {
  await command(server, 'call_1').start();
  says(server, 3, 'STARTED');
  used(server);
};

const workEnds = (session: Session) =>
  session.log.ofType('plugin_event').filter((e) => e.pluginId === AGENT_CONNECTION_PLUGIN_ID && e.subtype === 'background_work_ended').map((e) => e.payload);
const ownTurns = (session: Session) => session.log.ofType('user_prompt').filter((e) => e.origin?.kind === 'agent');
const saidIn = (session: Session, turnId: string | undefined) =>
  session.log.slice().flatMap((e) => (e.type === 'assistant_message' && e.source === 'model' && e.turnId === turnId ? [e.content] : []));
const results = (session: Session) => session.log.ofType('tool_result').map(({ callId, ok }) => ({ callId, ok }));
const work = (session: Session) => session.getInfo().backgroundWork;
const LISTED = [{ id: 'call_1', kind: 'command', label: DEV }];
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('a command the agent leaves running', () => {
  it('is shown as started in the background and is listed, not as failed', async () => {
    const { session, agent } = connect(startsServer);
    const turn = await collectTurn(session, 'Start the server');

    expect(turn.find((e) => e.type === 'tool_call_requested')).toMatchObject({ name: 'Bash', input: { command: DEV, background: true } });
    expect(turn.find((e) => e.type === 'tool_result')).toMatchObject({ callId: 'call_1', ok: true, output: 'It goes on in the background.' });
    expect(saidIn(session, turn[0]?.turnId)).toEqual(['STARTED']);
    expect(work(session)).toEqual(LISTED);
    expect(agent()).toBe('its agent works in the background');
  });

  it('is left running too when the agent says nothing more', async () => {
    const { session } = connect(async ({ server }) => void (await command(server, 'call_1').start()));
    await collectTurn(session, 'Start the server');

    expect(results(session)).toEqual([{ callId: 'call_1', ok: true }]);
    expect(work(session)).toEqual(LISTED);
  });

  it('goes on when the turn it was started in failed', async () => {
    const { session } = connect(async ({ server }) => {
      await command(server, 'call_1').start();
      return { error: { code: -32603, message: 'The model is overloaded.' } };
    });
    await collectTurn(session, 'Start the server');

    expect(results(session)).toEqual([{ callId: 'call_1', ok: true }]);
    expect(work(session)).toEqual(LISTED);
  });

  it('is not listed when the person refused it', async () => {
    const { session } = connect(
      async ({ server }) => {
        // The person's reason comes as the next message of the same turn.
        if (server.sent('session/prompt').length === 1) await command(server, 'call_1').start();
        says(server, 3, 'All right, I will not.');
      },
      { resolver: { name: 'person', check: async () => ({ mode: 'deny', reason: 'not now' }) } },
    );
    await collectTurn(session, 'Start the server');

    expect(results(session)).toEqual([{ callId: 'call_1', ok: false }]);
    expect(work(session)).toEqual([]);
  });

  it('is not one of a helper that still works while the agent speaks', async () => {
    const { session } = connect(async ({ server }) => {
      const helpers = command(server, 'conv-2:call_1', 'npm test');
      await helpers.start();
      says(server, 3, 'My helper runs the tests.');
      await pause(20);
      expect(work(session)).toEqual([]);
      helpers.exits(0, '12 passed\r\n');
      says(server, 5, 'They pass.');
    });
    await collectTurn(session, 'Let a helper run the tests');

    expect(session.log.ofType('tool_result')).toEqual([expect.objectContaining({ callId: 'conv-2:call_1', ok: true, output: expect.stringContaining('12 passed') })]);
    expect(workEnds(session)).toEqual([]);
  });
});

describe('the end of a command the agent left running', () => {
  it('is recorded at once, and what the agent says about it opens a turn named after it', async () => {
    const { program, session } = connect(startsServer);
    await collectTurn(session, 'Start the server');

    command(program.last, 'call_1').exits(3, 'compiling\r\nport taken\r\n');
    await vi.waitFor(() => expect(work(session)).toEqual([]));
    expect(workEnds(session)).toEqual([expect.objectContaining({ id: 'call_1', kind: 'command', label: DEV, status: 'failed', output: 'compiling\nport taken\n' })]);
    await pause(30);
    expect(ownTurns(session)).toEqual([]);

    says(program.last, 5, 'The port is taken.');
    used(program.last);
    await vi.waitFor(() => expect(saidIn(session, ownTurns(session)[0]?.turnId)).toEqual(['The port is taken.']), { timeout: 3000 });
    expect(ownTurns(session)).toEqual([expect.objectContaining({ origin: { kind: 'agent', name: `${DEV} failed in the background`, workId: 'call_1' } })]);
    expect(session.log.ofType('tool_call_requested')).toHaveLength(1);
    expect(program.last.sent('session/prompt')).toHaveLength(1);
  });

  it('keeps only what the command printed when the agent cut a long output', async () => {
    const { program, session } = connect(startsServer);
    await collectTurn(session, 'Start the server');

    const cut = "The tool's output was truncated due to being too long. You can find the full output in a file at file:///home/me/output.txt.\n\nHere is a preview with the middle of the output truncated:\n";
    program.last.update(program.last.session, {
      sessionUpdate: 'tool_call_update', toolCallId: 'call_1', status: 'completed', rawOutput: { exit_code: 0 },
      content: [{ type: 'content', content: { type: 'text', text: `${cut}Duration: 11s\nCommand exited with code 0.\n\nCommand output:\nline 1\r\nlast line\r\n` } }],
    });

    await vi.waitFor(() => expect(workEnds(session)).toEqual([expect.objectContaining({ status: 'completed', output: 'line 1\nlast line\n' })]));
  });

  it('can come in the turn that started it, once, and the agent goes on there', async () => {
    const { session } = connect(async ({ server }) => {
      const tests = command(server, 'call_1', 'npm test');
      await tests.start();
      says(server, 3, 'The tests run.');
      used(server);
      await pause(20);
      tests.exits(0, '12 passed\r\n');
      says(server, 5, 'They pass.');
      used(server);
    });
    const turn = await collectTurn(session, 'Run the tests');

    expect(saidIn(session, turn[0]?.turnId)).toEqual(['The tests run.', 'They pass.']);
    expect(results(session)).toEqual([{ callId: 'call_1', ok: true }]);
    expect(workEnds(session)).toEqual([expect.objectContaining({ id: 'call_1', label: 'npm test', status: 'completed', output: '12 passed\n' })]);
    expect(work(session)).toEqual([]);
    await pause(30);
    expect(ownTurns(session)).toEqual([]);
  });

  it('is not lost when it comes as the turn closes, nor what the agent says next', async () => {
    const { program, provider } = connect(async ({ server }) => void (await command(server, 'call_1').start()));
    const reported: AgentStepEvent[] = [];
    provider.onAgentActivity(({ events }) => void reported.push(...events));
    const began: AgentTurnStart[] = [];
    provider.onAgentTurn((start) => void began.push(start));

    let updates = 0;
    for await (const event of provider.agentStep(request())) {
      if (event.type === 'tool_call') updates = 1;
      else if (event.type === 'activity' && updates > 0) updates += 1;
      // The agent answered the prompt meanwhile, which nobody has read yet.
      if (updates !== 3) continue;
      updates = 0;
      await pause(20);
      command(program.last, 'call_1').exits(0, 'done\r\n');
      says(program.last, 5, 'It is done.');
      await pause(20);
    }

    expect(reported.filter((event) => event.type === 'background_work_ended')).toEqual([expect.objectContaining({ id: 'call_1', status: 'completed' })]);
    expect(reported.findLast((event) => event.type === 'background_work')).toEqual({ type: 'background_work', work: [] });
    expect(began).toEqual([{ sessionId: 'direct', name: `${DEV} finished in the background`, workId: 'call_1' }]);
  });

  it('comes with a stopped turn for every command, and opens no turn', async () => {
    const { program, session } = connect(async (turn) => {
      if (turn.server.sent('session/prompt').length === 1) return startsServer(turn);
      says(turn.server, 5, 'Working on it.');
      await stopped(turn);
    });
    await collectTurn(session, 'Start the server');
    const stop = new AbortController();
    const second = collectTurn(session, 'Go on', { signal: stop.signal });
    await vi.waitFor(() => expect(program.last.sent('session/prompt')).toHaveLength(2));
    await pause(20);

    stop.abort();
    command(program.last, 'call_1').isEnded('ready\r\n');
    await second;

    await vi.waitFor(() => expect(work(session)).toEqual([]));
    expect(workEnds(session)).toEqual([expect.objectContaining({ id: 'call_1', status: 'stopped', output: 'ready\n' })]);
    await pause(30);
    expect(ownTurns(session)).toEqual([]);
  });

  it('is certain too when the agent is closed while its words are unread', async () => {
    const { provider, pool } = connect(async (turn) => {
      await command(turn.server, 'call_1').start();
      says(turn.server, 3, 'STARTED');
      await stopped(turn);
    });
    const reported: AgentStepEvent[] = [];
    provider.onAgentActivity(({ events }) => void reported.push(...events));
    let updates = 0;
    for await (const event of provider.agentStep(request())) {
      if (event.type === 'tool_call') updates = 1;
      else if (event.type === 'activity' && updates > 0) updates += 1;
      if (updates !== 3) continue;
      updates = 0;
      await pause(20);
      await pool.endAll();
    }

    expect(reported.findLast((event) => event.type === 'background_work')?.work ?? []).toEqual([]);
  });

  it('is certain once the agent is gone', async () => {
    const { program, session } = connect(startsServer);
    await collectTurn(session, 'Start the server');
    expect(work(session)).toEqual(LISTED);

    program.last.crash();

    await vi.waitFor(() => expect(work(session)).toEqual([]));
  });
});

describe('a turn the agent starts by itself', () => {
  it('lasts through its tools, asks what it has to and ends with its last words', async () => {
    const asked: string[] = [];
    const { program, session } = connect(startsServer, { resolver: { name: 'person', check: async (call) => (asked.push(String((call.input as { command?: unknown }).command)), { mode: 'allow' }) } });
    await collectTurn(session, 'Start the server');
    const { last } = program;

    command(last, 'call_1').exits(1, 'port taken\r\n');
    says(last, 5, 'I will look who has the port.');
    const look = command(last, 'call_2', 'lsof -i :5173');
    await look.start();
    await pause(400);
    look.exits(0, 'node 4711\r\n');
    says(last, 7, 'Process 4711 has it.');
    used(last);

    await vi.waitFor(() => expect(saidIn(session, ownTurns(session)[0]?.turnId)).toEqual(['I will look who has the port.', 'Process 4711 has it.']), { timeout: 4000 });
    expect(asked).toEqual([DEV, 'lsof -i :5173']);
    expect(ownTurns(session)).toHaveLength(1);
    expect(session.log.ofType('tool_result').at(-1)).toMatchObject({ callId: 'call_2', ok: true, output: expect.stringContaining('node 4711') });
    expect(work(session)).toEqual([]);
  });

  it('says whose it is when no command of its own ended', async () => {
    const { program, session } = connect(async ({ server }) => says(server, 1, 'I will check back.'));
    await collectTurn(session, 'Check back in a minute');

    says(program.last, 3, 'Checking back.');
    used(program.last);

    await vi.waitFor(() => expect(saidIn(session, ownTurns(session)[0]?.turnId)).toEqual(['Checking back.']), { timeout: 3000 });
    expect(ownTurns(session)[0]).toMatchObject({ origin: { name: 'Agent went on by itself' } });
  });

  it('waits as long as the person and a Moxxy tool take', async () => {
    let moxxyTool: FakeTurn['callMoxxyTool'] | undefined;
    const { program, provider } = connect(async ({ server, callMoxxyTool }) => {
      moxxyTool = callMoxxyTool;
      says(server, 1, 'I will check back.');
    });
    const long = () => new Promise((resolve) => setTimeout(resolve, 200_000));
    const tools = [defineTool({ name: 'slow_look', description: 'Looks for a long time', inputSchema: z.object({}), handler: async () => 'seen' })];
    const host = { approve: async () => (await long(), { allow: true }), runTool: async () => (await long(), { ok: true, output: 'seen' }) };
    await collect(provider.agentStep(request({ tools })));
    const began: AgentTurnStart[] = [];
    provider.onAgentTurn((start) => void began.push(start));
    const reported: AgentStepEvent[] = [];
    provider.onAgentActivity(({ events }) => void reported.push(...events));
    cleanups.push(hurryPauses());

    const look = command(program.last, 'call_2', 'lsof -i :5173');
    const allowed = look.start();
    await vi.waitFor(() => expect(began).toHaveLength(1));
    const turn = collect(provider.agentStep(request({ tools, continuesAgentTurn: true, host: host as never })));
    expect(await allowed).toBe(true);
    look.exits(0, 'node 4711\r\n');
    program.last.update(program.last.session, { sessionUpdate: 'tool_call', toolCallId: 'call_3', title: 'moxxy_slow_look', kind: 'other', status: 'in_progress', rawInput: {} });
    expect(JSON.stringify(await moxxyTool?.('slow_look', {}))).toContain('seen');
    says(program.last, 7, 'Process 4711 has it.');
    used(program.last);

    expect((await turn).filter((event) => event.type === 'message')).toEqual([expect.objectContaining({ text: 'Process 4711 has it.' })]);
    expect(began).toHaveLength(1);
    expect(reported).toEqual([]);
  }, 40_000);

  it('is not cut short after a turn the person stopped', async () => {
    const { program, provider } = connect(async (turn) => {
      says(turn.server, 1, 'Working on it.');
      await stopped(turn);
    });
    const stop = new AbortController();
    const first = collect(provider.agentStep(request({ signal: stop.signal })));
    await vi.waitFor(() => expect(program.last.sent('session/prompt')).toHaveLength(1));
    stop.abort();
    await first;
    const began = new Promise((resolve) => provider.onAgentTurn(resolve));

    says(program.last, 3, 'The timer');
    await began;
    await pause(1_300);
    says(program.last, 3, ' rang.');
    used(program.last);

    expect((await collect(provider.agentStep(request({ continuesAgentTurn: true })))).filter((event) => event.type === 'message')).toEqual([expect.objectContaining({ text: 'The timer rang.' })]);
  });

  it('ends when the person stops it', async () => {
    const { program, provider } = connect(async ({ server }) => says(server, 1, 'I will check back.'));
    await collect(provider.agentStep(request()));
    const began = new Promise((resolve) => provider.onAgentTurn(resolve));
    says(program.last, 3, 'Checking');
    await began;
    const stop = new AbortController();
    const turn = collect(provider.agentStep(request({ continuesAgentTurn: true, signal: stop.signal })));
    await pause(30);

    stop.abort();
    says(program.last, 3, ' it');

    expect((await turn).filter((event) => event.type === 'message')).toEqual([expect.objectContaining({ text: 'Checking it' })]);
    expect(program.last.sent('session/cancel')).toHaveLength(1);
  });

  it('ends when the conversation is cleared in the middle of it', async () => {
    const { program, session, pool } = connect(async ({ server }) => says(server, 1, 'I will check back.'));
    session.pluginHost.registerStatic(definePlugin({ name: 'agent-hooks', hooks: { onReset: (ctx) => pool.close(String(ctx.sessionId)) } }));
    await collectTurn(session, 'Check back in a minute');
    says(program.last, 3, 'Checking');
    await vi.waitFor(() => expect(ownTurns(session)).toHaveLength(1));
    await vi.waitFor(() => expect(session.runningTurns.size).toBe(1));

    await session.reset();

    await vi.waitFor(() => expect(session.runningTurns.size).toBe(0));
    expect(saidIn(session, (await collectTurn(session, 'Hello'))[0]?.turnId)).toEqual(['I will check back.']);
  });

  it('is over when the agent falls silent in the middle of it', async () => {
    const { program, provider } = connect(async ({ server }) => says(server, 1, 'I will check back.'));
    await collect(provider.agentStep(request()));
    const began = new Promise((resolve) => provider.onAgentTurn(resolve));
    cleanups.push(hurryPauses());
    says(program.last, 3, 'Checking');
    await began;

    const turn = await collect(provider.agentStep(request({ continuesAgentTurn: true })));

    expect(turn.filter((event) => event.type === 'message')).toEqual([expect.objectContaining({ text: 'Checking' })]);
  }, 30_000);

  it('is told in the turn the person opened first, apart from the answer to them', async () => {
    const { program, session } = connect(async (turn) => {
      if (turn.server.sent('session/prompt').length === 1) return startsServer(turn);
      says(turn.server, 5, 'The server ended.');
      used(turn.server);
      says(turn.server, 7, 'Two and two is four.');
      used(turn.server);
    });
    await collectTurn(session, 'Start the server');
    command(program.last, 'call_1').exits(0, '');
    await vi.waitFor(() => expect(work(session)).toEqual([]));

    const turn = await collectTurn(session, 'How much is two and two?');

    expect(saidIn(session, turn[0]?.turnId)).toEqual(['The server ended.', 'Two and two is four.']);
    await pause(30);
    expect(ownTurns(session)).toEqual([]);
  });
});

describe('the name of a turn the agent starts by itself', () => {
  const TEST = 'npm test';
  /** Two commands left running, and the names of the turns after that. */
  async function two() {
    const connected = connect(async ({ server }) => {
      await command(server, 'call_1').start();
      await command(server, 'call_2', TEST).start();
      says(server, 3, 'STARTED');
      used(server);
    });
    await collectTurn(connected.session, 'Start both');
    const { last } = connected.program;
    return { ...connected, last, server: command(last, 'call_1'), tests: command(last, 'call_2', TEST), names: () => ownTurns(connected.session).map((e) => e.origin?.name) };
  }

  it('is of the command that ended by itself, not of one that was stopped after it', async () => {
    const { last, server, tests, names } = await two();
    tests.exits(0, '');
    server.isEnded('');
    says(last, 5, 'The tests pass.');
    used(last);

    await vi.waitFor(() => expect(names()).toEqual([`${TEST} finished in the background`]));
  });

  it('is of no command once the only one that ended was stopped', async () => {
    const { last, server, names } = await two();
    server.isEnded('');
    says(last, 5, 'A minute passed.');
    used(last);

    await vi.waitFor(() => expect(names()).toEqual(['Agent went on by itself']));
  });

  it('is of a stopped command the agent takes for one that failed, as on Windows', async () => {
    const { program, session } = connect(startsServer, { commands: { output: async () => null, stop: async () => true } });
    await collectTurn(session, 'Start the server');

    expect(await session.stopBackgroundWork('call_1')).toBe(true);
    command(program.last, 'call_1').exits(1, '');
    says(program.last, 5, 'The server has stopped.');
    used(program.last);

    await vi.waitFor(() => expect(ownTurns(session).map((e) => e.origin?.name)).toEqual([`${DEV} was stopped in the background`]));
    expect(workEnds(session)).toEqual([expect.objectContaining({ id: 'call_1', status: 'stopped' })]);
  });

  it('is of no command the agent spoke of in the turn before', async () => {
    const { program, session } = connect(async ({ server }) => {
      const tests = command(server, 'call_1', TEST);
      await tests.start();
      says(server, 3, 'The tests run.');
      used(server);
      await pause(20);
      tests.exits(0, '');
      says(server, 5, 'They pass.');
      used(server);
    });
    await collectTurn(session, 'Run the tests');

    says(program.last, 7, 'A minute passed.');
    used(program.last);

    await vi.waitFor(() => expect(ownTurns(session).map((e) => e.origin?.name)).toEqual(['Agent went on by itself']));
  });

  it('is of the second command when the second ended while the agent spoke of the first', async () => {
    const { last, server, tests, names } = await two();
    tests.exits(0, '');
    says(last, 5, 'The tests pass.');
    server.exits(1, '');
    used(last);
    await vi.waitFor(() => expect(names()).toHaveLength(1));
    await pause(1_200);
    says(last, 7, 'The server is down.');
    used(last);

    await vi.waitFor(() => expect(names()).toEqual([`${TEST} finished in the background`, `${DEV} failed in the background`]), { timeout: 3000 });
  });
});

describe('a way to the commands the agent left running', () => {
  function reach(stops = true) {
    const asked: string[] = [];
    const commands: CommandAccess = {
      output: async ({ session, command: line, folder, since, until }, all) => (asked.push(`output of ${line} in ${session}, ${folder}, ${all.length} in all`), since <= until ? 'ready on 5173\n' : null),
      stop: async (wanted, all) => (asked.push(`stop ${wanted.command}, ${all.filter((one) => one !== wanted && !one.ended).length} beside it`), stops),
    };
    return { asked, commands };
  }

  it('shows what one prints and stops only that one', async () => {
    const { asked, commands } = reach();
    const { program, session } = connect(startsServer, { commands });
    await collectTurn(session, 'Start the server');

    expect(await session.readBackgroundOutput('call_1')).toBe('ready on 5173\n');
    expect(await session.readBackgroundOutput('call_9')).toBeNull();
    expect(await session.stopBackgroundWork('call_9')).toBe(false);
    expect(await session.stopBackgroundWork('call_1')).toBe(true);
    expect(asked).toEqual([`output of ${DEV} in ses_1, /work/app, 1 in all`, `stop ${DEV}, 0 beside it`]);
    expect(program.last.sent('session/cancel')).toEqual([]);

    command(program.last, 'call_1').isEnded('ready on 5173\r\n');
    await vi.waitFor(() => expect(workEnds(session)).toEqual([expect.objectContaining({ id: 'call_1', status: 'stopped' })]));
    expect(await session.readBackgroundOutput('call_1')).toBeNull();
    expect(await session.stopBackgroundWork('call_1')).toBe(false);
  });

  it('leaves a command it cannot stop listed, with its own end', async () => {
    const { program, session } = connect(startsServer, { commands: reach(false).commands });
    await collectTurn(session, 'Start the server');

    expect(await session.stopBackgroundWork('call_1')).toBe(false);
    expect(work(session)).toEqual(LISTED);

    command(program.last, 'call_1').exits(0, 'bye\r\n');
    await vi.waitFor(() => expect(workEnds(session)).toEqual([expect.objectContaining({ status: 'completed' })]));
  });

  it('is not needed for the list', async () => {
    const { session } = connect(startsServer);
    await collectTurn(session, 'Start the server');

    expect(await session.readBackgroundOutput('call_1')).toBeNull();
    expect(await session.stopBackgroundWork('call_1')).toBe(false);
    expect(work(session)).toEqual(LISTED);
  });
});

/** agy answers a cancelled prompt after it ended the commands. */
function stopped({ signal }: FakeTurn): Promise<void> {
  return new Promise((resolve) => signal.addEventListener('abort', () => resolve(), { once: true }));
}

/** One message of a conversation of its own, for a turn read step by step. */
function request(more: Partial<AgentStepRequest> = {}): AgentStepRequest {
  return {
    sessionId: 'direct', turnId: newTurnId(), cwd: '/work/app', model: 'gemini', mode: 'default', prompt: [{ type: 'text', text: 'Start the server' }],
    tools: [], autoApprove: true, signal: new AbortController().signal, earlierConversation: () => undefined,
    host: { approve: async () => ({ allow: true }), runTool: async () => ({ ok: false, message: 'none' }), ask: async () => ({ kind: 'unanswerable' }) },
    ...more,
  } as unknown as AgentStepRequest;
}

async function collect(events: AsyncIterable<AgentStepEvent>): Promise<AgentStepEvent[]> {
  const all: AgentStepEvent[] = [];
  for await (const event of events) all.push(event);
  return all;
}
