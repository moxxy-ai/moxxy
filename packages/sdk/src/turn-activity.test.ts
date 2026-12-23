import { describe, expect, it } from 'vitest';
import {
  asSessionId,
  asTurnId,
  collectProviderStream,
  createActivityReporter,
  runReactLoop,
  type AgentStepEvent,
  type EmittedEvent,
  type LLMProvider,
  type ModeContext,
  type MoxxyEvent,
  type ProviderEvent,
  type TurnActivitySignal,
} from './index.js';
import { __setRetrySleepForTests } from './mode/react-loop.js';

function fakeContext(opts: {
  provider: LLMProvider;
  onActivity: (signal: TurnActivitySignal) => void;
}): { ctx: ModeContext; emitted: MoxxyEvent[] } {
  const emitted: MoxxyEvent[] = [];
  const sessionId = asSessionId('sess-activity');
  const turnId = asTurnId('turn-activity');
  const log = {
    length: 0,
    at: (seq: number) => emitted[seq],
    slice: (from = 0, to = emitted.length) => emitted.slice(from, to),
    ofType: (type: MoxxyEvent['type']) => emitted.filter((e) => e.type === type),
    byTurn: (id: typeof turnId) => emitted.filter((e) => e.turnId === id),
    toJSON: () => [...emitted],
  };
  const ctx: ModeContext = {
    sessionId,
    turnId,
    cwd: '/repo',
    env: {},
    model: 'test-model',
    provider: opts.provider,
    tools: {
      list: () => [],
      get: () => undefined,
      execute: async () => 'ok',
    },
    skills: {
      list: () => [],
      get: () => undefined,
      byName: () => undefined,
      filterByTriggers: () => [],
    },
    log: log as ModeContext['log'],
    compactor: null,
    cacheStrategy: null,
    permissions: { name: 'allow', check: async () => ({ mode: 'allow' }) },
    hooks: {
      dispatchBeforeProviderCall: async (req) => req,
      dispatchToolCall: async () => ({ action: 'allow' }),
      dispatchToolResult: async (r) => r,
      dispatchTurnStart: async () => undefined,
      dispatchTurnEnd: async () => undefined,
      dispatchEvent: async () => undefined,
      dispatchShutdown: async () => undefined,
    } as unknown as ModeContext['hooks'],
    pluginHost: { list: () => [], reload: async () => undefined },
    services: { get: () => undefined, has: () => false, require: () => { throw new Error('missing'); } } as unknown as ModeContext['services'],
    signal: new AbortController().signal,
    reportActivity: opts.onActivity,
    emit: async (partial: EmittedEvent) => {
      const event = {
        ...partial,
        id: `ev-${emitted.length}`,
        seq: emitted.length,
        ts: partial.ts ?? 1000 + emitted.length,
      } as MoxxyEvent;
      emitted.push(event);
      log.length = emitted.length;
      return event;
    },
  };
  return { ctx, emitted };
}

describe('createActivityReporter', () => {
  it('emits phase and tool changes immediately while throttling identical heartbeats', () => {
    let now = 10_000;
    const seen: Array<{ ts: number; signal: TurnActivitySignal }> = [];
    const reporter = createActivityReporter({
      now: () => now,
      minIntervalMs: 1_000,
      emit: (signal, ts) => seen.push({ ts, signal }),
    });

    reporter.report({ phase: 'connecting' });
    now += 100;
    reporter.report({ phase: 'thinking' });
    now += 200;
    reporter.report({ phase: 'thinking' }); // suppressed within 1s
    now += 800;
    reporter.report({ phase: 'thinking' }); // >= 1s since last thinking → emitted
    now += 100;
    reporter.report({ phase: 'preparing_tool', toolName: 'Write' });
    now += 100;
    reporter.report({ phase: 'preparing_tool', toolName: 'Bash' });
    now += 100;
    reporter.reset(); // committed event arrived
    reporter.report({ phase: 'preparing_tool', toolName: 'Bash' }); // re-emitted immediately after reset

    expect(seen).toEqual([
      { ts: 10_000, signal: { phase: 'connecting' } },
      { ts: 10_100, signal: { phase: 'thinking' } },
      { ts: 11_100, signal: { phase: 'thinking' } },
      { ts: 11_200, signal: { phase: 'preparing_tool', toolName: 'Write' } },
      { ts: 11_300, signal: { phase: 'preparing_tool', toolName: 'Bash' } },
      { ts: 11_400, signal: { phase: 'preparing_tool', toolName: 'Bash' } },
    ]);
  });

  it('sends a bare heartbeat only when nothing was sent for a second, and it does not repeat the stage', () => {
    let now = 0;
    const seen: Array<{ ts: number; signal: TurnActivitySignal }> = [];
    const reporter = createActivityReporter({ now: () => now, minIntervalMs: 1_000, emit: (signal, ts) => seen.push({ ts, signal }) });

    // An agent streaming its thoughts: each frame is a heartbeat and the stage it is in.
    for (; now < 2_000; now += 50) {
      reporter.report({});
      reporter.report({ phase: 'thinking' });
    }
    expect(seen).toEqual([
      { ts: 0, signal: {} },
      { ts: 0, signal: { phase: 'thinking' } },
      { ts: 1_000, signal: {} },
    ]);

    // A committed event lets the stage through again at once; the heartbeat still waits its second.
    now = 2_000;
    reporter.report({});
    reporter.reset();
    now = 2_050;
    reporter.report({});
    reporter.report({ phase: 'thinking' });
    expect(seen.slice(3)).toEqual([
      { ts: 2_000, signal: {} },
      { ts: 2_050, signal: { phase: 'thinking' } },
    ]);
  });
});

describe('ephemeral activity forwarding in shared loops', () => {
  it('forwards native ProviderEvent activity and stream phases without polluting the event log', async () => {
    const streamEvents: ProviderEvent[] = [
      { type: 'message_start', model: 'test-model' },
      { type: 'activity', phase: 'thinking' },
      { type: 'tool_use_start', id: 'c1', name: 'Write' },
      { type: 'tool_use_delta', id: 'c1', partialInput: '{"file_path":"a.ts"}' },
      { type: 'tool_use_end', id: 'c1', input: { file_path: 'a.ts' } },
      { type: 'text_delta', delta: 'Done.' },
      { type: 'message_end', stopReason: 'end_turn' },
    ];
    const provider: LLMProvider = {
      name: 'fake-native',
      models: [{ id: 'test-model', contextWindow: 100_000, supportsTools: true, supportsStreaming: true, supportsReasoning: true }],
      async *stream() {
        for (const ev of streamEvents) yield ev;
      },
      countTokens: async () => 10,
    };
    const signals: TurnActivitySignal[] = [];
    const { ctx, emitted } = fakeContext({ provider, onActivity: (s) => signals.push(s) });

    await collectProviderStream(ctx, [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }]);

    expect(signals).toContainEqual({ phase: 'connecting' });
    expect(signals).toContainEqual({ phase: 'thinking' });
    expect(signals).toContainEqual({ phase: 'preparing_tool', toolName: 'Write' });
    expect(signals).toContainEqual({ phase: 'writing' });
    // Only assistant_chunk was written to the event log — never activity heartbeats.
    expect(emitted.map((e) => e.type)).toEqual(['assistant_chunk']);
  });

  it('says a failed request is tried again while it waits to retry, then that it waits for the model', async () => {
    let calls = 0;
    const provider: LLMProvider = {
      name: 'fake-flaky',
      models: [{ id: 'test-model', contextWindow: 100_000, supportsTools: true, supportsStreaming: true }],
      async *stream() {
        calls += 1;
        if (calls === 1) {
          yield { type: 'error', message: 'overloaded', retryable: true };
          return;
        }
        yield { type: 'text_delta', delta: 'Done.' };
        yield { type: 'message_end', stopReason: 'end_turn' };
      },
      countTokens: async () => 10,
    };
    const signals: TurnActivitySignal[] = [];
    const { ctx } = fakeContext({ provider, onActivity: (s) => signals.push(s) });
    await ctx.emit({ type: 'user_prompt', sessionId: ctx.sessionId, turnId: ctx.turnId, source: 'user', text: 'go' });
    const restore = __setRetrySleepForTests(async () => undefined);

    try {
      for await (const _ of runReactLoop(ctx, { strategyName: 'default' })) void _;
    } finally {
      restore();
    }

    expect(signals.map((s) => s.phase)).toEqual(['connecting', 'retrying', 'connecting', 'writing']);
  });

  it('forwards AgentStepEvent activity signals without appending them to the event log', async () => {
    const stepEvents: AgentStepEvent[] = [
      { type: 'activity', phase: 'thinking' },
      { type: 'activity', phase: 'preparing_tool', toolName: 'Bash' },
      { type: 'activity' },
      { type: 'text_delta', delta: 'Ready' },
      { type: 'message', text: 'Ready', stopReason: 'end_turn' },
    ];
    const provider: LLMProvider = {
      name: 'fake-agent',
      models: [{ id: 'test-model', contextWindow: 100_000, supportsTools: true, supportsStreaming: true }],
      async *stream() {
        yield { type: 'message_end', stopReason: 'end_turn' };
      },
      async *agentStep() {
        for (const ev of stepEvents) yield ev;
      },
      countTokens: async () => 10,
    };
    const signals: TurnActivitySignal[] = [];
    const { ctx, emitted } = fakeContext({ provider, onActivity: (s) => signals.push(s) });
    await ctx.emit({ type: 'user_prompt', sessionId: ctx.sessionId, turnId: ctx.turnId, source: 'user', text: 'go' });

    for await (const _ of runReactLoop(ctx, { strategyName: 'default' })) void _;

    expect(signals).toContainEqual({ phase: 'connecting' });
    expect(signals).toContainEqual({ phase: 'thinking' });
    expect(signals).toContainEqual({ phase: 'preparing_tool', toolName: 'Bash' });
    expect(signals).toContainEqual({});
    expect(signals).toContainEqual({ phase: 'writing' });
    expect(emitted.every((e) => (e.type as string) !== 'activity')).toBe(true);
  });
});
