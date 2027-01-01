/**
 * The live agent sessions an agent connection keeps: one per Moxxy
 * conversation, so a follow-up message reaches the agent that is already
 * running instead of starting a new one each turn.
 */
import { describe, expect, it } from 'vitest';
import { AgentSessionPool } from './session-pool.js';

class LiveAgent {
  closed = false;
  constructor(readonly conversation: string) {}
  close(): void {
    this.closed = true;
  }
}

function pool(limit = 2) {
  const started: LiveAgent[] = [];
  const sessions = new AgentSessionPool<LiveAgent>({
    limit,
    create: async (conversation) => {
      const agent = new LiveAgent(conversation);
      started.push(agent);
      return agent;
    },
  });
  return { sessions, started };
}

describe('the live agent sessions', () => {
  it('keeps the agent of a conversation running between turns', async () => {
    const { sessions, started } = pool();

    const first = await sessions.acquire('conv-a');
    first.release();
    const second = await sessions.acquire('conv-a');

    expect(second.session).toBe(first.session);
    expect(started).toHaveLength(1);
  });

  it('closes the agent used longest ago to make room for a new conversation', async () => {
    const { sessions, started } = pool(2);
    (await sessions.acquire('conv-a')).release();
    (await sessions.acquire('conv-b')).release();
    (await sessions.acquire('conv-a')).release();

    (await sessions.acquire('conv-c')).release();

    expect(started.map((a) => [a.conversation, a.closed])).toEqual([
      ['conv-a', false],
      ['conv-b', true],
      ['conv-c', false],
    ]);
    expect(sessions.size).toBe(2);
  });

  it('waits for a turn to finish when every agent is busy, then makes room', async () => {
    const { sessions, started } = pool(1);
    const busy = await sessions.acquire('conv-a');

    let got = false;
    const waiting = sessions.acquire('conv-b').then((lease) => {
      got = true;
      return lease;
    });
    await Promise.resolve();
    expect(got).toBe(false);
    busy.release();

    const lease = await waiting;
    expect(lease.session.conversation).toBe('conv-b');
    expect(started[0]?.closed).toBe(true);
  });

  it('runs one turn at a time per conversation', async () => {
    const { sessions } = pool();
    const first = await sessions.acquire('conv-a');

    let got = false;
    const second = sessions.acquire('conv-a').then(() => (got = true));
    await Promise.resolve();
    expect(got).toBe(false);
    first.release();

    await second;
    expect(got).toBe(true);
  });

  it('stops waiting when the turn is stopped', async () => {
    const { sessions } = pool(1);
    await sessions.acquire('conv-a');
    const controller = new AbortController();

    const waiting = sessions.acquire('conv-b', { signal: controller.signal });
    controller.abort();

    await expect(waiting).rejects.toThrow(/abort/i);
  });

  it('starts a new agent after the old one is thrown away', async () => {
    const { sessions, started } = pool();
    const broken = await sessions.acquire('conv-a');

    await broken.discard();
    const fresh = await sessions.acquire('conv-a');

    expect(started[0]?.closed).toBe(true);
    expect(fresh.session).not.toBe(started[0]);
  });

  it('starts another agent in the place of one that will not do, before the turns that wait', async () => {
    const { sessions, started } = pool();
    const outdated = await sessions.acquire('conv-a');
    const order: string[] = [];
    const waiting = sessions.acquire('conv-a').then((lease) => (order.push('the turn that waited'), lease));

    const renewed = await outdated.replace(async (conversation) => new LiveAgent(`${conversation}, up to date`));
    order.push('the turn that had the agent');
    expect(started[0]?.closed).toBe(true);
    expect(sessions.size).toBe(1);
    renewed.release();

    expect((await waiting).session).toBe(renewed.session);
    expect(renewed.session.conversation).toBe('conv-a, up to date');
    expect(order).toEqual(['the turn that had the agent', 'the turn that waited']);
  });

  it('frees the place when an agent fails to start', async () => {
    let attempts = 0;
    const sessions = new AgentSessionPool<LiveAgent>({
      limit: 1,
      create: async (conversation) => {
        attempts += 1;
        if (attempts === 1) throw new Error('claude is not signed in');
        return new LiveAgent(conversation);
      },
    });

    await expect(sessions.acquire('conv-a')).rejects.toThrow('claude is not signed in');
    const lease = await sessions.acquire('conv-b');

    expect(lease.session.conversation).toBe('conv-b');
  });

  it('starts an agent with the settings of the turn that needs it', async () => {
    const { sessions } = pool();

    const lease = await sessions.acquire('conv-a', { create: async () => new LiveAgent('with-settings') });

    expect(lease.session.conversation).toBe('with-settings');
  });

  it('closes the agent of a conversation that ended, and only that one', async () => {
    const { sessions, started } = pool();
    (await sessions.acquire('conv-a')).release();
    (await sessions.acquire('conv-b')).release();

    await sessions.close('conv-a');

    expect(started.map((a) => [a.conversation, a.closed])).toEqual([
      ['conv-a', true],
      ['conv-b', false],
    ]);
    expect(sessions.size).toBe(1);
  });

  it('closes every agent when Moxxy shuts down, and starts no more', async () => {
    const { sessions, started } = pool();
    (await sessions.acquire('conv-a')).release();
    await sessions.acquire('conv-b');

    await sessions.closeAll();

    expect(started.every((a) => a.closed)).toBe(true);
    await expect(sessions.acquire('conv-c')).rejects.toThrow(/closed/);
  });

  it('passes a turn an agent takes up by itself to whoever listens now, and to nobody who stopped', () => {
    const sessions = new AgentSessionPool<{ close(): void }>({ limit: 1 });
    const before: string[] = [];
    const now: string[] = [];
    const stop = sessions.onAgentTurn((start) => before.push(start.name));
    stop();
    sessions.onAgentTurn((start) => now.push(`${start.sessionId}: ${start.name}`));

    sessions.agentTurn({ sessionId: 'conv-a', name: 'A command finished' });

    expect(before).toEqual([]);
    expect(now).toEqual(['conv-a: A command finished']);
  });

  it("passes what an agent did in the background to whoever listens now", () => {
    const sessions = new AgentSessionPool<{ close(): void }>({ limit: 1 });
    const heard: string[] = [];
    sessions.onActivity((activity) => heard.push(`${activity.sessionId}: ${activity.events.map((e) => e.type).join(",")}`));

    sessions.activity({ sessionId: "conv-a", events: [{ type: "background_work", work: [] }] });

    expect(heard).toEqual(["conv-a: background_work"]);
  });

  it("finds the running agent of a conversation without taking it, also while it is in a turn", async () => {
    const { sessions } = pool();
    const lease = await sessions.acquire("conv-a");

    expect(sessions.running("conv-a")).toBe(lease.session);
    expect(sessions.running("conv-b")).toBeUndefined();
    await lease.discard();
    expect(sessions.running("conv-a")).toBeUndefined();
  });

  it("says what a conversation's agent is needed for: its turn, else what the agent itself says", async () => {
    const agent: { work?: string } = {};
    const sessions = new AgentSessionPool({ limit: 2, create: async () => ({ close: () => undefined, inUse: () => agent.work }) });
    expect(sessions.inUse('conv-a')).toBeUndefined();

    const lease = await sessions.acquire('conv-a');
    expect(sessions.inUse('conv-a')).toBe('its agent is in a turn');
    expect(sessions.inUse('conv-b')).toBeUndefined();

    lease.release();
    expect(sessions.inUse('conv-a')).toBeUndefined();
    agent.work = 'its agent works in the background';
    expect(sessions.inUse('conv-a')).toBe('its agent works in the background');
  });

  it('counts a resting agent that cannot say whether it works as needed', async () => {
    const { sessions } = pool();
    (await sessions.acquire('conv-a')).release();

    expect(sessions.inUse('conv-a')).toBe('its agent does not say whether it works');
  });

  it('ends every live agent for a sign-out, and starts a fresh one on the next turn', async () => {
    const { sessions, started } = pool(3);
    (await sessions.acquire('conv-a')).release();
    (await sessions.acquire('conv-b')).release();

    await sessions.endAll();

    expect(started.map((a) => a.closed)).toEqual([true, true]);
    const next = await sessions.acquire('conv-a');
    expect(next.session).not.toBe(started[0]);
    expect(started).toHaveLength(3);
  });
});

describe('an agent stopped while it starts', () => {
  /** A pool whose agents start when the test says so. */
  function slowPool(limit = 1) {
    const starts: Array<{ readonly agent: LiveAgent; readonly signal: AbortSignal; ready(): void; fail(reason: string): void }> = [];
    const create = (conversation: string, signal: AbortSignal) =>
      new Promise<LiveAgent>((resolve, reject) => {
        const agent = new LiveAgent(conversation);
        starts.push({ agent, signal, ready: () => resolve(agent), fail: (reason) => reject(new Error(reason)) });
      });
    return { sessions: new AgentSessionPool<LiveAgent>({ limit, create }), starts, create };
  }

  it('ends the turn at once on Stop, tells the start to end, and closes the agent that still arrives', async () => {
    const { sessions, starts } = slowPool();
    const stop = new AbortController();
    const turn = sessions.acquire('conv-a', { signal: stop.signal });
    await expect.poll(() => starts.length).toBe(1);

    stop.abort();

    await expect(turn).rejects.toMatchObject({ name: 'AbortError' });
    expect(starts[0]?.signal.aborted).toBe(true);
    expect(sessions.size).toBe(0);
    starts[0]?.ready();
    await expect.poll(() => starts[0]?.agent.closed).toBe(true);
  });

  it('gives the freed place to the next turn, whose agent is a new one', async () => {
    const { sessions, starts } = slowPool();
    const stop = new AbortController();
    const stopped = sessions.acquire('conv-a', { signal: stop.signal });
    await expect.poll(() => starts.length).toBe(1);
    stop.abort();
    await expect(stopped).rejects.toThrow();

    const next = sessions.acquire('conv-a');
    await expect.poll(() => starts.length).toBe(2);
    starts[1]?.ready();
    starts[0]?.ready();

    expect((await next).session).toBe(starts[1]?.agent);
    await expect.poll(() => starts[0]?.agent.closed).toBe(true);
    expect(starts[1]?.agent.closed).toBe(false);
    expect(sessions.running('conv-a')).toBe(starts[1]?.agent);
  });

  it.each([
    ['the conversation is cleared', (sessions: AgentSessionPool<LiveAgent>) => sessions.close('conv-a')],
    ['the person signs out', (sessions: AgentSessionPool<LiveAgent>) => sessions.endAll()],
    ['Moxxy shuts down', (sessions: AgentSessionPool<LiveAgent>) => sessions.closeAll()],
  ])('leaves no agent running when %s meanwhile', async (_what, end) => {
    const { sessions, starts } = slowPool();
    const turn = sessions.acquire('conv-a');
    turn.catch(() => undefined);
    await expect.poll(() => starts.length).toBe(1);

    const ended = end(sessions);
    expect(starts[0]?.signal.aborted).toBe(true);
    starts[0]?.ready();
    await ended;

    expect(starts[0]?.agent.closed).toBe(true);
    await expect(turn).rejects.toThrow('was stopped while it started');
    expect(sessions.running('conv-a')).toBeUndefined();
  });

  it('says the same when the start fails because it was told to end', async () => {
    const { sessions, starts } = slowPool();
    const turn = sessions.acquire('conv-a');
    turn.catch(() => undefined);
    await expect.poll(() => starts.length).toBe(1);
    starts[0]?.signal.addEventListener('abort', () => starts[0]?.fail('the process ended'));

    await sessions.close('conv-a');

    await expect(turn).rejects.toThrow('was stopped while it started');
  });

  it.each(['Stop', 'clearing the conversation'])('leaves no agent running outside the pool when %s comes at the very moment it arrived', async (what) => {
    const left: number[] = [];
    // The agent is handed on in several small steps; the moment is each of them in turn.
    for (let step = 0; step < 12; step += 1) {
      let runs = true;
      const arrival = Promise.withResolvers<{ close(): Promise<void> }>();
      const stop = new AbortController();
      const pool = new AgentSessionPool<{ close(): Promise<void> }>({ limit: 1 });
      const turn = pool.acquire('c', { signal: stop.signal, create: () => arrival.promise }).then((lease) => lease.release(), () => undefined);
      await new Promise((resolve) => setTimeout(resolve, 0));
      arrival.resolve({ close: async () => void (runs = false) });
      for (let i = 0; i < step; i += 1) await Promise.resolve();
      const cleared = what === 'Stop' ? stop.abort() : pool.close('c');
      await Promise.all([turn, cleared]);
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (runs !== (pool.running('c') !== undefined)) left.push(step);
      // The place is free for the next turn either way.
      (await pool.acquire('c', { create: async () => ({ close: async () => undefined }) })).release();
      await pool.closeAll();
    }
    expect(left).toEqual([]);
  });

  it.each([
    ['is stopped', (stop: AbortController) => stop.abort()],
    ['cannot start one', (_stop: AbortController, starts: ReadonlyArray<{ fail(reason: string): void }>) => starts[1]?.fail('codex is gone')],
  ])('hands the place on when the turn that needs another agent %s', async (_what, end) => {
    const { sessions, starts, create } = slowPool();
    const first = sessions.acquire('conv-a');
    await expect.poll(() => starts.length).toBe(1);
    starts[0]?.ready();
    const outdated = await first;
    const next = sessions.acquire('conv-a');
    const stop = new AbortController();

    const renewed = outdated.replace(create, stop.signal);
    await expect.poll(() => starts.length).toBe(2);
    end(stop, starts);

    await expect(renewed).rejects.toThrow();
    await expect.poll(() => starts.length).toBe(3);
    starts[2]?.ready();
    expect((await next).session).toBe(starts[2]?.agent);
  });

  it('waits for the old agent to be gone when the conversation is cleared while it makes room for another', async () => {
    let gone = (): void => undefined;
    const old = { closed: false, close: () => new Promise<void>((resolve) => (gone = () => ((old.closed = true), resolve()))) };
    const sessions = new AgentSessionPool<{ closed: boolean; close(): void | Promise<void> }>({ limit: 1, create: async () => old });
    const outdated = await sessions.acquire('conv-a');
    let startedAnother = false;
    const renewed = outdated.replace(async (_conversation, signal) => {
      signal.throwIfAborted();
      startedAnother = true;
      return old;
    });
    renewed.catch(() => undefined);

    const cleared = sessions.close('conv-a').then(() => old.closed);
    gone();

    expect(await cleared).toBe(true);
    await expect(renewed).rejects.toThrow('was stopped while it started');
    expect(startedAnother).toBe(false);
  });

  it('does not touch an agent that already runs: Stop there is the turn\'s own', async () => {
    const { sessions, starts } = slowPool();
    const stop = new AbortController();
    const turn = sessions.acquire('conv-a', { signal: stop.signal });
    await expect.poll(() => starts.length).toBe(1);
    starts[0]?.ready();
    const lease = await turn;

    stop.abort();
    lease.release();

    expect(starts[0]?.agent.closed).toBe(false);
    expect((await sessions.acquire('conv-a')).session).toBe(lease.session);
  });

  it('still says why an agent could not start', async () => {
    const { sessions, starts } = slowPool();
    const turn = sessions.acquire('conv-a');
    await expect.poll(() => starts.length).toBe(1);

    starts[0]?.fail('claude is not signed in');

    await expect(turn).rejects.toThrow('claude is not signed in');
    expect(sessions.size).toBe(0);
  });
});
