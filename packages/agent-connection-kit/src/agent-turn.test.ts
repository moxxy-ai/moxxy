/**
 * One turn of a conversation on its agent: with the agent that runs, with one
 * started for it, and with the person's decision when the agent's saved session
 * cannot be opened for now.
 */
import type { AgentStepEvent, AgentStepRequest, QuestionItem, QuestionOutcome } from '@moxxy/sdk';
import { describe, expect, it } from 'vitest';
import { runAgentTurn, type AgentTurnTaker } from './agent-turn.js';
import { SessionUnclearError } from './return-to-session.js';
import { AgentSessionPool, type AgentSessionLease } from './session-pool.js';

type Start = 'opens' | 'unclear' | 'fails' | 'cannot begin' | 'unclear in its turn' | 'breaks in its turn';

class Agent implements AgentTurnTaker {
  isAlive = true;
  constructor(private readonly how: Start, readonly startOver: boolean) {}
  async *turn(): AsyncGenerator<AgentStepEvent> {
    if (this.how === 'unclear in its turn') {
      this.isAlive = false;
      throw new SessionUnclearError('Codex', new Error('database is locked'));
    }
    if (this.how === 'breaks in its turn') throw new Error('a fault of ours');
    yield { type: 'message', text: this.startOver ? 'from a new session' : 'from the saved session' };
  }
  close(): void {
    this.isAlive = false;
  }
}

/** A conversation whose agent starts as `starts` say, one after the other; the person answers as `answers` say. */
function conversation(starts: ReadonlyArray<Start>, answers: ReadonlyArray<QuestionOutcome | 'never'> = [], over: Partial<AgentStepRequest> = {}) {
  const stop = new AbortController();
  const sessions = new AgentSessionPool<Agent>({ limit: 1 });
  const asked: Array<{ readonly question: QuestionItem; readonly running: number }> = [];
  const startedOver: boolean[] = [];
  const req = {
    sessionId: 'conv',
    signal: stop.signal,
    host: {
      ask: async (questions: ReadonlyArray<QuestionItem>) => {
        asked.push({ question: questions[0]!, running: sessions.size });
        const answer = answers[asked.length - 1] ?? 'never';
        return answer === 'never' ? new Promise<never>(() => undefined) : answer;
      },
    },
    ...over,
  } as unknown as AgentStepRequest;
  const create = (startOver: boolean) => async () => {
    const how = starts[startedOver.push(startOver) - 1] ?? 'opens';
    if (how === 'unclear') throw new SessionUnclearError('Codex', new Error('database is locked'));
    if (how === 'fails') throw new Error('Codex is not installed.');
    return new Agent(how, startOver);
  };
  const takeAgent = async (startOver: boolean, held?: AgentSessionLease<Agent>) => {
    if (starts[startedOver.length] === 'cannot begin') throw new Error('The library is gone.');
    return held ? held.replace(create(startOver), stop.signal) : sessions.acquire('conv', { signal: stop.signal, create: create(startOver) });
  };
  const run = async () => {
    const events: AgentStepEvent[] = [];
    for await (const event of runAgentTurn(req, takeAgent)) events.push(event);
    return events;
  };
  return { run, stop, sessions, asked, startedOver };
}

const chose = (id: string): QuestionOutcome => ({ kind: 'answered', answers: { 'moxxy-agent-session': { selected: [id] } } });

describe('a turn on the conversation’s agent', () => {
  it('leaves the agent running for the next turn', async () => {
    const { run, sessions, startedOver } = conversation(['opens']);

    await run();
    const events = await run();

    expect(events).toEqual([{ type: 'message', text: 'from the saved session' }]);
    expect(startedOver).toEqual([false]);
    expect(sessions.inUse('conv')).not.toBe('its agent is in a turn');
  });

  it('ends with an error when the agent does not start', async () => {
    const { run, asked, sessions } = conversation(['fails']);

    expect(await run()).toEqual([{ type: 'error', message: 'Codex is not installed.', retryable: false }]);
    expect(asked).toEqual([]);
    expect(sessions.size).toBe(0);
  });

  it('passes a fault inside the turn on', async () => {
    const { run, asked } = conversation(['breaks in its turn']);

    await expect(run()).rejects.toThrow('a fault of ours');
    expect(asked).toEqual([]);
  });

  it('asks the person when the saved session stays unclear, holding no place while they think', async () => {
    const { run, asked, startedOver } = conversation(['unclear', 'opens'], [chose('try-again')]);

    expect(await run()).toEqual([{ type: 'message', text: 'from the saved session' }]);
    expect(asked).toHaveLength(1);
    expect(asked[0]?.running).toBe(0);
    expect(asked[0]?.question.question).toContain('database is locked');
    expect(startedOver).toEqual([false, false]);
  });

  it('starts a new session once the person chooses it', async () => {
    const { run, startedOver } = conversation(['unclear', 'opens'], [chose('new-session')]);

    expect(await run()).toEqual([{ type: 'message', text: 'from a new session' }]);
    expect(startedOver).toEqual([false, true]);
  });

  it('asks again when trying again changed nothing', async () => {
    const { run, asked, startedOver } = conversation(['unclear', 'unclear', 'opens'], [chose('try-again'), chose('new-session')]);

    await run();

    expect(asked).toHaveLength(2);
    expect(startedOver).toEqual([false, false, true]);
  });

  it.each([
    ['closed it', { kind: 'dismissed', reason: 'cancelled' }],
    ['is not there', { kind: 'unanswerable' }],
  ] as const)('starts nothing new when the person %s', async (_case, outcome) => {
    const { run, startedOver } = conversation(['unclear'], [outcome as QuestionOutcome]);

    expect(await run()).toEqual([{ type: 'error', message: expect.stringContaining('The session was kept'), retryable: false }]);
    expect(startedOver).toEqual([false]);
  });

  it('asks nobody in a turn no person started', async () => {
    const { run, asked } = conversation(['unclear'], [chose('new-session')], { unattended: true });

    expect(await run()).toEqual([{ type: 'error', message: expect.stringContaining('database is locked'), retryable: false }]);
    expect(asked).toEqual([]);
  });

  it('starts the agent once more by itself when its session was unclear only inside the turn, then asks', async () => {
    const once = conversation(['unclear in its turn', 'opens']);
    expect(await once.run()).toEqual([{ type: 'message', text: 'from the saved session' }]);
    expect(once.asked).toEqual([]);

    const twice = conversation(['unclear in its turn', 'unclear in its turn', 'opens'], [chose('new-session')]);
    expect(await twice.run()).toEqual([{ type: 'message', text: 'from a new session' }]);
    expect(twice.asked).toHaveLength(1);
    expect(twice.asked[0]?.running).toBe(0);
  });

  it('stays ahead of a message that waits while the agent starts once more', async () => {
    const { run, sessions } = conversation(['unclear in its turn', 'opens']);
    let startedForTheOther = false;
    const first = run();
    const waiting = sessions.acquire('conv', { create: async () => ((startedForTheOther = true), new Agent('opens', false)) });

    expect(await first).toEqual([{ type: 'message', text: 'from the saved session' }]);
    (await waiting).release();

    expect(startedForTheOther).toBe(false);
  });

  it('leaves the place free when the agent could not even begin to start once more', async () => {
    const { run, sessions } = conversation(['unclear in its turn', 'cannot begin']);

    expect(await run()).toEqual([{ type: 'error', message: 'The library is gone.', retryable: false }]);
    expect(sessions.size).toBe(0);
  });

  it('ends without a word when the person stops at the question', async () => {
    const { run, stop, asked, startedOver, sessions } = conversation(['unclear'], ['never']);

    const running = run();
    while (asked.length === 0) await new Promise((resolve) => setTimeout(resolve, 1));
    stop.abort();

    expect(await running).toEqual([]);
    expect(startedOver).toEqual([false]);
    expect(sessions.size).toBe(0);
  });
});
