import { describe, expect, it, vi } from 'vitest';
import type { ModeContext, ModeDef, MoxxyEvent, ProviderDef } from '@moxxy/sdk';
import { defineMode, defineProvider, definePlugin, runReactLoop } from '@moxxy/sdk';
import { Session } from '../session.js';
import {
  continueChildTurn,
  createSubagentSpawner,
  runChildTurn,
  type SubagentRuntime,
} from './run-child.js';
import { clearRetainedChildren } from './registry.js';

// A mode that reports the model it was handed — lets tests observe the
// child's EFFECTIVE model through the returned result text.
function makeEchoModelMode(): ModeDef {
  return defineMode({
    name: 'echo-model',
    run: async function* (ctx: ModeContext): AsyncIterable<MoxxyEvent> {
      await ctx.emit({
        type: 'assistant_message',
        sessionId: ctx.sessionId,
        turnId: ctx.turnId,
        source: 'assistant',
        content: ctx.model,
        stopReason: 'end_turn',
      });
    },
  });
}

// A mode that spawns a grandchild (no model override) and reports what model
// the grandchild ran on — exercises nested-spawner model inheritance.
function makeNestedSpawnMode(): ModeDef {
  return defineMode({
    name: 'nested-spawn',
    run: async function* (ctx: ModeContext): AsyncIterable<MoxxyEvent> {
      const result = await ctx.subagents!.spawn({ prompt: 'echo', mode: 'echo-model' });
      await ctx.emit({
        type: 'assistant_message',
        sessionId: ctx.sessionId,
        turnId: ctx.turnId,
        source: 'assistant',
        content: result.text,
        stopReason: 'end_turn',
      });
    },
  });
}

function makeProvider(modelIds: ReadonlyArray<string>): ProviderDef {
  const models = modelIds.map((id) => ({ id }));
  return defineProvider({
    name: 'listed',
    models,
    createClient: () => ({
      name: 'listed',
      models,
      stream: async function* () {
        // unused — the test modes don't call into the provider.
      },
      countTokens: async () => 0,
    }),
  });
}

function buildSession(modelIds: ReadonlyArray<string>): Session {
  const session = new Session({ cwd: '/tmp', silent: true });
  session.pluginHost.registerStatic(
    definePlugin({
      name: 'test-subagent-models',
      version: '0.0.0',
      providers: [makeProvider(modelIds)],
      modes: [makeEchoModelMode(), makeNestedSpawnMode()],
    }),
  );
  session.providers.setActive('listed');
  session.modes.setActive('echo-model');
  return session;
}

function buildRuntime(session: Session, parentModel: string): SubagentRuntime {
  return {
    parentSession: session,
    parentTurnId: session.startTurn().turnId,
    parentSignal: new AbortController().signal,
    parentModel,
  };
}

function collectParentEvents(session: Session): MoxxyEvent[] {
  const events: MoxxyEvent[] = [];
  session.log.subscribe((e) => void events.push(e));
  return events;
}

function findWarning(events: ReadonlyArray<MoxxyEvent>): string | undefined {
  const evt = events.find((e) => e.type === 'plugin_event' && e.subtype === 'subagent_warning');
  return evt?.type === 'plugin_event' ? (evt.payload as { message: string }).message : undefined;
}

describe('runChildTurn model resolution', () => {
  it('falls back to the parent model (with a warning) on an unknown model id', async () => {
    const session = buildSession(['parent-model', 'cheap-model']);
    const events = collectParentEvents(session);
    const rt = buildRuntime(session, 'parent-model');

    const result = await runChildTurn({
      rt,
      spec: { prompt: 'echo', mode: 'echo-model', model: 'claude-3-5-sonnet' },
      retainSession: false,
    });

    expect(result.text).toBe('parent-model');
    expect(findWarning(events)).toBe(
      'unknown model "claude-3-5-sonnet" — falling back to parent model "parent-model"',
    );
  });

  it('honors a model id the active provider lists, without warning', async () => {
    const session = buildSession(['parent-model', 'cheap-model']);
    const events = collectParentEvents(session);
    const rt = buildRuntime(session, 'parent-model');

    const result = await runChildTurn({
      rt,
      spec: { prompt: 'echo', mode: 'echo-model', model: 'cheap-model' },
      retainSession: false,
    });

    expect(result.text).toBe('cheap-model');
    expect(findWarning(events)).toBeUndefined();
  });

  it('inherits the parent model when no override is given', async () => {
    const session = buildSession(['parent-model']);
    const rt = buildRuntime(session, 'parent-model');

    const result = await runChildTurn({
      rt,
      spec: { prompt: 'echo', mode: 'echo-model' },
      retainSession: false,
    });

    expect(result.text).toBe('parent-model');
  });

  it('skips validation when the provider publishes no models (sparse providers)', async () => {
    const session = buildSession([]);
    const events = collectParentEvents(session);
    const rt = buildRuntime(session, 'parent-model');

    const result = await runChildTurn({
      rt,
      spec: { prompt: 'echo', mode: 'echo-model', model: 'unlisted-but-real' },
      retainSession: false,
    });

    expect(result.text).toBe('unlisted-but-real');
    expect(findWarning(events)).toBeUndefined();
  });

  it('does not warn when the override IS the parent model, even if unlisted', async () => {
    const session = buildSession(['some-other-model']);
    const events = collectParentEvents(session);
    const rt = buildRuntime(session, 'unlisted-parent');

    const result = await runChildTurn({
      rt,
      spec: { prompt: 'echo', mode: 'echo-model', model: 'unlisted-parent' },
      retainSession: false,
    });

    expect(result.text).toBe('unlisted-parent');
    expect(findWarning(events)).toBeUndefined();
  });

  it('grandchildren inherit the child effective model, not the grandparent model', async () => {
    const session = buildSession(['parent-model', 'cheap-model']);
    const rt = buildRuntime(session, 'parent-model');

    const result = await runChildTurn({
      rt,
      spec: { prompt: 'spawn nested', mode: 'nested-spawn', model: 'cheap-model' },
      retainSession: false,
    });

    // The grandchild echoes its own ctx.model — it must see the child's
    // resolved model ('cheap-model'), not the original parent's.
    expect(result.text).toBe('cheap-model');
  });
});

// A mode that runs instantly on its FIRST invocation but blocks on an external
// gate on every later turn — lets a test hold a continue() turn mid-flight while
// a second continue() races it (without hanging the initial spawn).
function makeGatedMode(gate: Promise<void>): ModeDef {
  let calls = 0;
  return defineMode({
    name: 'gated',
    run: async function* (ctx: ModeContext): AsyncIterable<MoxxyEvent> {
      calls += 1;
      if (calls > 1) await gate;
      await ctx.emit({
        type: 'assistant_message',
        sessionId: ctx.sessionId,
        turnId: ctx.turnId,
        source: 'assistant',
        content: 'done',
        stopReason: 'end_turn',
      });
    },
  });
}

it('reports a stopped child consistently to the caller and the parent conversation', async () => {
  const session = buildSession(['parent-model']);
  session.modes.register(defineMode({
    name: 'default',
    run: (ctx) => runReactLoop(ctx, { strategyName: 'default' }),
  }));
  const events = collectParentEvents(session);
  const rt = { ...buildRuntime(session, 'parent-model'), parentSignal: AbortSignal.abort() };
  try {
    const result = await createSubagentSpawner(rt).spawn({ prompt: 'Stop before a provider call' });
    expect(events.some((e) => e.type === 'plugin_event' && e.subtype === 'subagent_abort')).toBe(true);
    expect(result).toMatchObject({ stopReason: 'error', error: { message: expect.stringMatching(/stopped/i) } });
    expect(events.find((e) => e.type === 'plugin_event' && e.subtype === 'subagent_completed')).toMatchObject({
      payload: { childSessionId: result.childSessionId, stopReason: 'error', error: result.error?.message },
    });
  } finally {
    await session.close();
  }
});

describe('spawnAll per-child degradation', () => {
  it('isolates one child setup throw — siblings still resolve, batch never rejects', async () => {
    const session = buildSession(['parent-model']);
    const rt = buildRuntime(session, 'parent-model');
    const spawner = createSubagentSpawner(rt);

    // Force a PRE-`try` setup throw for exactly the SECOND child: buildChildContext
    // calls appContext() for every child, so throw on its second invocation. With
    // Promise.all this would reject the whole batch and orphan the first (still
    // running) child's promise → an unhandledRejection; with allSettled it must
    // degrade to one error-bearing result while the sibling succeeds.
    const realAppContext = session.appContext.bind(session);
    let appCtxCalls = 0;
    vi.spyOn(session, 'appContext').mockImplementation(() => {
      appCtxCalls += 1;
      if (appCtxCalls === 2) throw new Error('boom: provider config gone');
      return realAppContext();
    });

    const results = await spawner.spawnAll([
      { prompt: 'echo', mode: 'echo-model', label: 'good' },
      { prompt: 'echo', mode: 'echo-model', label: 'doomed' },
    ]);

    // The batch resolves (never rejects) with one result PER spec, in input order.
    expect(results).toHaveLength(2);
    expect(results.map((r) => r.label)).toEqual(['good', 'doomed']);
    // Exactly one child degraded to an error-bearing result; the sibling succeeded.
    const errored = results.filter((r) => r.stopReason === 'error');
    const ok = results.filter((r) => r.stopReason === 'end_turn');
    expect(errored).toHaveLength(1);
    expect(ok).toHaveLength(1);
    expect(errored[0]!.error?.message).toContain('boom');
    expect(ok[0]!.text).toBe('parent-model');
    vi.restoreAllMocks();
  });

  it('a rejecting child never aborts its siblings; per-child failure carries the spec label', async () => {
    const session = buildSession(['parent-model']);
    const rt = buildRuntime(session, 'parent-model');
    const spawner = createSubagentSpawner(rt);

    // Make the THIRD child's runChildTurn reject outright (a pre-`try` setup throw
    // inside buildChildContext) so the promise actually rejects rather than being
    // self-degraded. With Promise.all the first rejection short-circuits the batch
    // and orphans the two still-running siblings; Promise.allSettled must let every
    // sibling finish and turn the rejection into one error-bearing result.
    const realAppContext = session.appContext.bind(session);
    let appCtxCalls = 0;
    vi.spyOn(session, 'appContext').mockImplementation(() => {
      appCtxCalls += 1;
      if (appCtxCalls === 3) throw new Error('boom: setup exploded');
      return realAppContext();
    });

    const results = await spawner.spawnAll([
      { prompt: 'a', mode: 'echo-model', label: 'one' },
      { prompt: 'b', mode: 'echo-model', label: 'two' },
      { prompt: 'c', mode: 'echo-model', label: 'three' },
    ]);

    // The batch resolves (never rejects) with one result per spec, in input order.
    expect(results.map((r) => r.label)).toEqual(['one', 'two', 'three']);
    // The two non-throwing siblings completed normally...
    expect(results[0]!.stopReason).toBe('end_turn');
    expect(results[0]!.text).toBe('parent-model');
    expect(results[1]!.stopReason).toBe('end_turn');
    expect(results[1]!.text).toBe('parent-model');
    // ...and only the doomed child degraded to a per-child failure that keeps its label.
    expect(results[2]!.stopReason).toBe('error');
    expect(results[2]!.label).toBe('three');
    expect(results[2]!.error?.message).toContain('boom: setup exploded');
    vi.restoreAllMocks();
  });

  it('returns one result per spec in input order on the all-success path', async () => {
    const session = buildSession(['parent-model']);
    const rt = buildRuntime(session, 'parent-model');
    const spawner = createSubagentSpawner(rt);

    const results = await spawner.spawnAll([
      { prompt: 'a', mode: 'echo-model', label: 'one' },
      { prompt: 'b', mode: 'echo-model', label: 'two' },
      { prompt: 'c', mode: 'echo-model', label: 'three' },
    ]);

    expect(results.map((r) => r.label)).toEqual(['one', 'two', 'three']);
    expect(results.every((r) => r.stopReason === 'end_turn')).toBe(true);
  });
});

describe('continueChildTurn re-entrancy', () => {
  it('rejects a concurrent continue() for the same retained child (claim-then-run)', async () => {
    let openGate!: () => void;
    const gate = new Promise<void>((resolve) => {
      openGate = resolve;
    });
    const session = new Session({ cwd: '/tmp', silent: true });
    session.pluginHost.registerStatic(
      definePlugin({
        name: 'gated-test',
        version: '0.0.0',
        providers: [makeProvider(['m'])],
        modes: [makeGatedMode(gate)],
      }),
    );
    session.providers.setActive('listed');
    session.modes.setActive('gated');

    const rt = buildRuntime(session, 'm');
    const first = await runChildTurn({
      rt,
      spec: { prompt: 'go', mode: 'gated', retainSession: true },
      retainSession: true,
    });
    const childId = first.childSessionId;

    // Start the first continue (blocks inside the gated mode), then race a
    // second continue for the same id before the first settles.
    const p1 = continueChildTurn({ childSessionId: childId, prompt: 'again' });
    // The entry is claimed synchronously, so the second continue must fail fast.
    await expect(
      continueChildTurn({ childSessionId: childId, prompt: 'race' }),
    ).rejects.toThrow(/no retained subagent session/);

    openGate();
    const r1 = await p1;
    expect(r1.text).toBe('done');

    clearRetainedChildren(session.id);
  });
});
