/** The conversation as Moxxy keeps it: what a new agent session starts from, and what `recall` searches. */
import { describe, expect, it } from 'vitest';
import { conversationTurns, renderEarlierConversation, renderMissedTurns, searchConversation } from './conversation-history.js';
import type { MoxxyEvent, MoxxyEventOfType, MoxxyEventType } from './events.js';
import { asEventId, asSessionId, asToolCallId, asTurnId, type TurnId } from './ids.js';
import type { EventLogReader } from './log.js';
import { AGENT_CONNECTION_PLUGIN_ID, AGENT_SESSION_SUBTYPE, SUBAGENTS_PLUGIN_ID } from './agent-step.js';
import { SESSION_QUESTION_ID } from './agent-session-replaced.js';
import { QUESTION_ASKED, QUESTION_PLUGIN_ID, QUESTION_RESOLVED } from './question.js';

const sid = asSessionId('s1');

function reader(events: ReadonlyArray<MoxxyEvent>): EventLogReader {
  return {
    length: events.length,
    at: (seq) => events[seq],
    slice: (from = 0, to = events.length) => events.slice(from, to),
    ofType: <T extends MoxxyEventType>(type: T): ReadonlyArray<MoxxyEventOfType<T>> =>
      events.filter((e): e is MoxxyEventOfType<T> => e.type === type),
    byTurn: (turnId: TurnId) => events.filter((e) => e.turnId === turnId),
    toJSON: () => events,
  };
}

/** A log built turn by turn: what the person said, what the agent did and answered. */
function conversation(
  turns: ReadonlyArray<{ said: string; reply?: string; tool?: { name: string; input: unknown }; checkpoint?: string; provider?: string }>,
): MoxxyEvent[] {
  const events: MoxxyEvent[] = [];
  const push = (turnId: TurnId, partial: Record<string, unknown>) => {
    const seq = events.length;
    events.push({ id: asEventId(`e${seq}`), seq, ts: seq, sessionId: sid, turnId, ...partial } as MoxxyEvent);
  };
  turns.forEach((turn, index) => {
    const turnId = asTurnId(`t${index + 1}`);
    push(turnId, { type: 'user_prompt', source: 'user', text: turn.said });
    if (turn.provider) push(turnId, { type: 'provider_request', source: 'system', provider: turn.provider, model: 'm' });
    if (turn.tool) {
      push(turnId, { type: 'tool_call_requested', source: 'model', callId: asToolCallId(`c${index}`), name: turn.tool.name, input: turn.tool.input });
      push(turnId, { type: 'tool_result', source: 'tool', callId: asToolCallId(`c${index}`), ok: true, output: 'SECRET TOOL OUTPUT' });
    }
    if (turn.checkpoint) push(turnId, { type: 'user_prompt', source: 'system', text: turn.checkpoint, origin: { kind: 'checkpoint', name: 'x' } });
    if (turn.reply) push(turnId, { type: 'assistant_message', source: 'model', content: turn.reply, stopReason: 'end_turn' });
  });
  return events;
}

/** What happened in one turn, in order, for the cases where the order is the point. */
type Step =
  | { readonly asks: string; readonly byItself?: true }
  | { readonly runs: string }
  | { readonly session: string; readonly of: string }
  | { readonly answers: string }
  | { readonly starts: string }
  | { readonly plans: string }
  | { readonly notes: string }
  | { readonly records: Partial<MoxxyEvent> & { readonly type: MoxxyEventType } };

/** More of a turn that began earlier, recorded while other turns ran. */
interface MoreOf {
  readonly turn: number;
  readonly steps: ReadonlyArray<Step>;
}

/** A log of the turns given step by step; turn n is `tn`. */
function recorded(...turns: ReadonlyArray<ReadonlyArray<Step> | MoreOf>): EventLogReader {
  const events: MoxxyEvent[] = [];
  let begun = 0;
  turns.forEach((part) => {
    const { turn, steps } = 'steps' in part ? part : { turn: (begun += 1), steps: part };
    const turnId = asTurnId(`t${turn}`);
    const push = (partial: Record<string, unknown>) => {
      const seq = events.length;
      events.push({ id: asEventId(`e${seq}`), seq, ts: seq, sessionId: sid, turnId, ...partial } as MoxxyEvent);
    };
    for (const step of steps) {
      if ('asks' in step) push({ type: 'user_prompt', source: 'user', text: step.asks, ...(step.byItself ? { origin: { kind: 'agent', name: step.asks } } : {}) });
      else if ('runs' in step) push({ type: 'provider_request', source: 'system', provider: step.runs, model: 'm' });
      else if ('session' in step)
        push({ type: 'plugin_event', source: 'system', pluginId: AGENT_CONNECTION_PLUGIN_ID, subtype: AGENT_SESSION_SUBTYPE, payload: { provider: step.of, sessionId: step.session } });
      else if ('answers' in step) push({ type: 'assistant_message', source: 'model', content: step.answers, stopReason: 'end_turn' });
      else if ('starts' in step) push({ type: 'assistant_chunk', source: 'model', delta: step.starts });
      else if ('plans' in step) {
        push({ type: 'plugin_event', source: 'plugin', pluginId: '@moxxy/mode-plan', subtype: 'plan_completed', payload: { title: 'Plan', questions: 0 } });
        push({ type: 'assistant_message', source: 'system', content: step.plans, stopReason: 'end_turn' });
      } else if ('records' in step) push(step.records);
      else push({ type: 'assistant_message', source: 'system', content: step.notes, stopReason: 'end_turn' });
    }
  });
  return reader(events);
}

describe('the turns of a conversation', () => {
  it('reads each turn the person started: their words, the replies and the tools, never tool output or checkpoints', () => {
    const log = reader(
      conversation([
        { said: 'Set the database to port 5433', tool: { name: 'Edit', input: { file_path: 'db/config.ts' } }, checkpoint: 'Continue.', reply: 'Done: 5433.' },
        { said: 'Thanks' },
      ]),
    );

    const turns = conversationTurns(log);

    expect(turns.map((turn) => turn.number)).toEqual([1, 2]);
    expect(turns[0]).toMatchObject({ said: ['Set the database to port 5433'], replies: ['Done: 5433.'], tools: ['Edit db/config.ts'] });
    expect(turns[0]?.text).not.toContain('SECRET TOOL OUTPUT');
    expect(turns[0]?.text).not.toContain('Continue.');
  });
});

describe('what a new agent session gets of the conversation', () => {
  it('is nothing on the first turn', () => {
    const log = reader(conversation([{ said: 'Hello' }]));

    expect(renderEarlierConversation(log, asTurnId('t1'))).toBeUndefined();
  });

  it('gives the earlier turns word for word, as history and not a request, and leaves out the turn running now', () => {
    const log = reader(conversation([{ said: 'Use port 5433', reply: 'OK, 5433.' }, { said: 'What port did we pick?' }]));

    const text = renderEarlierConversation(log, asTurnId('t2')) ?? '';

    expect(text).toContain('not a new request');
    expect(text).toContain('### Turn 1\nPerson: Use port 5433\nAgent: OK, 5433.');
    expect(text).not.toContain('What port did we pick?');
  });

  it('leaves out a message that waits for this turn to end: it comes to the agent by itself', () => {
    const log = recorded([{ asks: 'Use port 5433' }, { answers: 'OK, 5433.' }], [{ asks: 'Add an index' }], [{ asks: 'Deploy it' }]);

    const text = renderEarlierConversation(log, asTurnId('t2'));

    expect(text).toContain('Use port 5433');
    expect(text).not.toContain('Deploy it');
  });

  it('gives the plan the person approved, so "the approved plan above" is there for the agent that carries it out', () => {
    const log = recorded(
      [{ asks: 'Plan the move to Postgres' }, { runs: 'claude-code' }, { plans: '# Move to Postgres\n1. Dump the data\n2. Switch the driver' }],
      [{ asks: 'Implement the approved plan above.' }],
    );

    const text = renderEarlierConversation(log, asTurnId('t2')) ?? '';

    expect(text).toContain('### Turn 1\nPerson: Plan the move to Postgres\nPlan: # Move to Postgres\n1. Dump the data\n2. Switch the driver');
  });

  it('gives a long plan whole: the next turn is often the one that carries it out', () => {
    const plan = `# Plan\n${'step '.repeat(3_000)}last step`;
    const log = recorded([{ asks: 'Plan it' }, { runs: 'codex-agent' }, { plans: plan }], [{ asks: 'Implement the approved plan above.' }]);

    expect(renderEarlierConversation(log, asTurnId('t2'))).toContain(plan);
  });

  it("leaves out Moxxy's own notes of a turn: only the plan is the agent's", () => {
    const log = recorded([{ asks: 'Reach the goal' }, { runs: 'claude-code' }, { answers: 'Reached.' }, { notes: '✓ Goal complete' }], [{ asks: 'next' }]);

    expect(renderEarlierConversation(log, asTurnId('t2'))).not.toContain('Goal complete');
  });

  it('says that a turn ended with no answer, so its request is not taken for one already answered', () => {
    const log = recorded([{ asks: 'Use port 5433' }, { runs: 'claude-code' }], [{ asks: 'Which port?' }, { runs: 'claude-code' }]);

    expect(renderEarlierConversation(log, asTurnId('t2'))).toContain('### Turn 1\nPerson: Use port 5433\nAgent: (no answer: the turn ended first)');
  });

  it('keeps within its budget on a long conversation: the latest turns whole, a line for each older one', () => {
    const turns = Array.from({ length: 300 }, (_, i) => ({ said: `Request ${i + 1}: ${'detail '.repeat(40)}`, reply: 'answer '.repeat(200) }));
    turns[11] = { said: 'Set the database to port 5433', reply: 'Done.' };
    const log = reader(conversation([...turns, { said: 'What port?' }]));

    const text = renderEarlierConversation(log, asTurnId('t301'), 64_000) ?? '';

    expect(text.length).toBeLessThan(66_000);
    expect(text).toContain('### Turn 300');
    expect(text).toContain('call recall before you answer');
    expect(text).toContain('recall({ attachment:');
    expect(text).toContain('Never say you do not know, or offer to look, without searching first.');
    expect(text).not.toContain('### Turn 12\n');
    expect(text).toContain('- turn 1: Request 1');
    expect(text).toMatch(/- turns \d+–\d+: not listed here; recall with a query finds them/);
  });

  it('cuts one turn too long for the budget and says how to read the rest', () => {
    const log = reader(conversation([{ said: 'x'.repeat(50_000) }, { said: 'next' }]));

    const text = renderEarlierConversation(log, asTurnId('t2'), 2_000) ?? '';

    expect(text.length).toBeLessThan(2_600);
    expect(text).toContain('recall({ turn: 1 })');
  });
});

describe('what an agent coming back to the conversation gets of the turns it missed', () => {
  it('is nothing when it never ran in this conversation: a new session of its own gets the whole conversation instead', () => {
    const log = reader(conversation([{ said: 'Use port 5433', provider: 'codex-agent' }, { said: 'Which port?' }]));

    expect(renderMissedTurns(log, 'claude-code', asTurnId('t2'))).toBeUndefined();
  });

  it('is nothing when it answered the turn before this one', () => {
    const log = reader(conversation([{ said: 'Use port 5433', reply: 'OK.', provider: 'claude-code' }, { said: 'Which port?', provider: 'claude-code' }]));

    expect(renderMissedTurns(log, 'claude-code', asTurnId('t2'))).toBeUndefined();
  });

  it('gives, word for word and as history, only the turns another connection ran since its own last turn', () => {
    const log = reader(
      conversation([
        { said: 'Use port 5433', reply: 'OK.', provider: 'claude-code' },
        { said: 'Rename the table to orders', reply: 'Renamed it to orders.', provider: 'codex-agent' },
        { said: 'And add an index', reply: 'Index added.', provider: 'anthropic' },
        { said: 'What did Codex rename?', provider: 'claude-code' },
      ]),
    );

    const text = renderMissedTurns(log, 'claude-code', asTurnId('t4')) ?? '';

    expect(text).toContain('another connection');
    expect(text).toContain('not a new request');
    expect(text).toContain('### Turn 2\nPerson: Rename the table to orders\nAgent: Renamed it to orders.');
    expect(text).toContain('### Turn 3\nPerson: And add an index\nAgent: Index added.');
    expect(text).not.toContain('Use port 5433');
    expect(text).not.toContain('What did Codex rename?');
  });

  it("ends by saying the record is over and the person's newest message comes next, so it is not taken for part of the record", () => {
    const log = reader(
      conversation([
        { said: 'Use port 5433', reply: 'OK.', provider: 'claude-code' },
        { said: 'Answer with OK', reply: 'OK', provider: 'codex-agent' },
        { said: 'Create notes.txt', provider: 'claude-code' },
      ]),
    );

    for (const text of [renderMissedTurns(log, 'claude-code', asTurnId('t3')), renderEarlierConversation(log, asTurnId('t3'))]) {
      expect(text).toMatch(/End of Moxxy's record\. The person's newest message comes next: that is the request to act on\.$/);
    }
  });
});

describe('what an agent coming back gets when its last turn came to nothing', () => {
  const codexTurn: Step[] = [{ asks: 'Rename the table to orders' }, { runs: 'codex-agent' }, { answers: 'Renamed it to orders.' }];

  it('is what it missed once more: the turn that was to tell it ended before the agent answered', () => {
    const log = recorded(
      [{ asks: 'Use port 5433' }, { runs: 'claude-code' }, { session: 'c1', of: 'claude-code' }, { answers: 'OK.' }],
      codexTurn,
      [{ asks: 'Add an index' }, { runs: 'claude-code' }],
      [{ asks: 'What was renamed?' }, { runs: 'claude-code' }],
    );

    const text = renderMissedTurns(log, 'claude-code', asTurnId('t4')) ?? '';

    expect(text).toContain('### Turn 2\nPerson: Rename the table to orders\nAgent: Renamed it to orders.');
    expect(text).toContain('### Turn 3\nPerson: Add an index\nAgent: (this one was for you, and the turn ended before you answered)');
    expect(text).not.toContain('Use port 5433');
  });

  it('is nothing once it started to answer, also when that answer was stopped', () => {
    const log = recorded(
      [{ asks: 'Use port 5433' }, { runs: 'claude-code' }, { session: 'c1', of: 'claude-code' }, { answers: 'OK.' }],
      codexTurn,
      [{ asks: 'Add an index' }, { runs: 'claude-code' }, { starts: 'I will' }],
      [{ asks: 'Go on' }, { runs: 'claude-code' }],
    );

    expect(renderMissedTurns(log, 'claude-code', asTurnId('t4'))).toBeUndefined();
  });

  it('is its own turn that ended before it answered, with no word of another connection', () => {
    const log = recorded(
      [{ asks: 'Use port 5433' }, { runs: 'claude-code' }, { session: 'c1', of: 'claude-code' }, { answers: 'OK.' }],
      [{ asks: 'Add an index' }, { runs: 'claude-code' }],
      [{ asks: 'Go on' }, { runs: 'claude-code' }],
    );

    const text = renderMissedTurns(log, 'claude-code', asTurnId('t3')) ?? '';

    expect(text).toMatch(/^You have not answered these turns, so you may not have what the person said in them\./);
    expect(text).toContain('### Turn 2\nPerson: Add an index\nAgent: (this one was for you, and the turn ended before you answered)');
    expect(text).not.toContain('Use port 5433');
    expect(text).not.toContain('another connection');
  });

  it('is only that turn when the agent went on in the same session, recorded once more', () => {
    const log = recorded(
      [{ asks: 'Use port 5433' }, { runs: 'claude-code' }, { session: 'c1', of: 'claude-code' }, { answers: 'OK.' }],
      [{ asks: 'Add an index' }, { runs: 'claude-code' }, { session: 'c1', of: 'claude-code' }],
      [{ asks: 'Go on' }, { runs: 'claude-code' }],
    );

    const text = renderMissedTurns(log, 'claude-code', asTurnId('t3')) ?? '';

    expect(text).toContain('### Turn 2\nPerson: Add an index');
    expect(text).not.toContain('Use port 5433');
  });

  it('is nothing of a turn it took up by itself and ended without a word: nobody said anything in one', () => {
    const answered: Step[] = [{ asks: 'Use port 5433' }, { runs: 'claude-code' }, { session: 'c1', of: 'claude-code' }, { answers: 'OK.' }];
    const byItself: Step[] = [{ asks: 'The build finished in the background', byItself: true }, { runs: 'claude-code' }];
    const alone = recorded(answered, byItself, [{ asks: 'Go on' }, { runs: 'claude-code' }]);
    const besideOthers = recorded(answered, codexTurn, byItself, [{ asks: 'Go on' }, { runs: 'claude-code' }]);

    expect(renderMissedTurns(alone, 'claude-code', asTurnId('t3'))).toBeUndefined();
    const text = renderMissedTurns(besideOthers, 'claude-code', asTurnId('t4')) ?? '';
    expect(text).toContain('### Turn 2');
    expect(text).not.toContain('The build finished');
  });

  it('is also what another agent took up by itself', () => {
    const log = recorded(
      [{ asks: 'Use port 5433' }, { runs: 'claude-code' }, { session: 'c1', of: 'claude-code' }, { answers: 'OK.' }],
      [{ asks: 'The build finished in the background', byItself: true }, { runs: 'codex-agent' }, { answers: 'The build passed.' }],
      [{ asks: 'Go on' }, { runs: 'claude-code' }],
    );

    expect(renderMissedTurns(log, 'claude-code', asTurnId('t3'))).toContain('The build passed.');
  });

  it('counts a plan it handed over as its answer', () => {
    const log = recorded(
      [{ asks: 'Use port 5433' }, { runs: 'claude-code' }, { session: 'c1', of: 'claude-code' }, { answers: 'OK.' }],
      codexTurn,
      [{ asks: 'Plan the index' }, { runs: 'claude-code' }, { plans: '# Index' }],
      [{ asks: 'Implement the approved plan above.' }, { runs: 'claude-code' }],
    );

    expect(renderMissedTurns(log, 'claude-code', asTurnId('t4'))).toBeUndefined();
  });

  it.each<[string, Step]>([
    ['a question it asked the person', { records: { type: 'plugin_event', source: 'plugin', pluginId: QUESTION_PLUGIN_ID, subtype: QUESTION_ASKED, payload: { questionId: 'q1', questions: [] } } }],
    ['a helper it started', { records: { type: 'plugin_event', source: 'plugin', pluginId: SUBAGENTS_PLUGIN_ID, subtype: 'subagent_started', payload: {} } }],
    ['the tokens its model wrote', { records: { type: 'provider_response', source: 'system', provider: 'claude-code', model: 'm', outputTokens: 12 } }],
  ])('counts %s as its answer', (_what, step) => {
    const log = recorded(
      [{ asks: 'Use port 5433' }, { runs: 'claude-code' }, { session: 'c1', of: 'claude-code' }, { answers: 'OK.' }],
      codexTurn,
      [{ asks: 'Add an index' }, { runs: 'claude-code' }, step],
      [{ asks: 'Go on' }, { runs: 'claude-code' }],
    );

    expect(renderMissedTurns(log, 'claude-code', asTurnId('t4'))).toBeUndefined();
  });

  it('does not count the question what to do about its session: Moxxy asks that before the agent has the message', () => {
    const asks = { questionId: 'q1', questions: [{ id: SESSION_QUESTION_ID, question: 'What would you like to do?', options: [{ id: 'try-again', label: 'Try again' }], multiSelect: false, allowOther: false }] };
    const log = recorded(
      [{ asks: 'Use port 5433' }, { runs: 'claude-code' }, { session: 'c1', of: 'claude-code' }, { answers: 'OK.' }],
      codexTurn,
      [{ asks: 'Add an index' }, { runs: 'claude-code' }, { records: { type: 'plugin_event', source: 'plugin', pluginId: QUESTION_PLUGIN_ID, subtype: QUESTION_ASKED, payload: asks } }],
      [{ asks: 'Go on' }, { runs: 'claude-code' }],
    );

    expect(renderMissedTurns(log, 'claude-code', asTurnId('t4'))).toContain('### Turn 2');
  });

  it('does not count a response its model wrote nothing in', () => {
    const log = recorded(
      [{ asks: 'Use port 5433' }, { runs: 'claude-code' }, { session: 'c1', of: 'claude-code' }, { answers: 'OK.' }],
      codexTurn,
      [{ asks: 'Add an index' }, { runs: 'claude-code' }, { records: { type: 'provider_response', source: 'system', provider: 'claude-code', model: 'm', outputTokens: 0 } }],
      [{ asks: 'Go on' }, { runs: 'claude-code' }],
    );

    expect(renderMissedTurns(log, 'claude-code', asTurnId('t4'))).toContain('### Turn 2');
  });

  it('is still what it missed after a turn it took up by itself: Moxxy sends the agent nothing in one', () => {
    const log = recorded(
      [{ asks: 'Use port 5433' }, { runs: 'claude-code' }, { session: 'c1', of: 'claude-code' }, { answers: 'OK.' }],
      codexTurn,
      [{ asks: 'The build finished in the background', byItself: true }, { runs: 'claude-code' }, { answers: 'The build passed.' }],
      [{ asks: 'What was renamed?' }, { runs: 'claude-code' }],
    );

    const text = renderMissedTurns(log, 'claude-code', asTurnId('t4')) ?? '';

    expect(text).toContain('### Turn 2\nPerson: Rename the table to orders');
    expect(text).not.toContain('The build passed.');
  });

  it('is given once a turn: the next round of the same turn does not repeat it', () => {
    const turns: Step[][] = [
      [{ asks: 'Use port 5433' }, { runs: 'claude-code' }, { session: 'c1', of: 'claude-code' }, { answers: 'OK.' }],
      codexTurn,
    ];
    const first = recorded(...turns, [{ asks: 'Plan the index' }, { runs: 'claude-code' }]);
    const second = recorded(...turns, [{ asks: 'Plan the index' }, { runs: 'claude-code' }, { answers: 'Reading.' }, { runs: 'claude-code' }]);

    expect(renderMissedTurns(first, 'claude-code', asTurnId('t3'))).toContain('### Turn 2');
    expect(renderMissedTurns(second, 'claude-code', asTurnId('t3'))).toBeUndefined();
  });

  it('starts after the last message the running agent says it took, answered or not', () => {
    const turns: Step[][] = [
      [{ asks: 'Use port 5433' }, { runs: 'claude-code' }, { session: 'c1', of: 'claude-code' }],
      codexTurn,
      [{ asks: 'What was renamed?' }, { runs: 'claude-code' }],
    ];
    const stopped = recorded(...turns.slice(0, 1), [{ asks: 'Go on' }, { runs: 'claude-code' }]);
    const back = recorded(...turns);

    expect(renderMissedTurns(stopped, 'claude-code', asTurnId('t2'), { taken: asTurnId('t1') })).toBeUndefined();
    const text = renderMissedTurns(back, 'claude-code', asTurnId('t3'), { taken: asTurnId('t1') }) ?? '';
    expect(text).toContain('### Turn 2\nPerson: Rename the table to orders');
    expect(text).not.toContain('Use port 5433');
    expect(renderMissedTurns(back, 'claude-code', asTurnId('t3'), { taken: asTurnId('t3') })).toBeUndefined();
  });

  it('is the whole conversation when it never answered in its present session: that session has none of it', () => {
    const log = recorded(
      [{ asks: 'Use port 5433' }, { runs: 'opencode' }, { session: 'o1', of: 'opencode' }, { answers: 'OK, 5433.' }],
      [{ asks: 'Add an index' }, { runs: 'opencode' }, { session: 'o2', of: 'opencode' }],
      [{ asks: 'Which port?' }, { runs: 'opencode' }],
    );

    const text = renderMissedTurns(log, 'opencode', asTurnId('t3')) ?? '';

    expect(text).toContain('### Turn 1\nPerson: Use port 5433\nAgent: OK, 5433.');
    expect(text).toContain('### Turn 2\nPerson: Add an index\nAgent: (this one was for you, and the turn ended before you answered)');
    expect(text).not.toContain('on another connection');
  });
});

describe('what an agent gets while more messages wait for it', () => {
  it('is nothing of them: each comes to it by itself', () => {
    const log = recorded(
      [{ asks: 'Build it' }, { runs: 'opencode' }, { answers: 'It builds.' }],
      [{ asks: 'Add an index' }, { runs: 'opencode' }],
      [{ asks: 'Deploy it' }, { runs: 'opencode' }],
    );

    expect(renderMissedTurns(log, 'opencode', asTurnId('t2'))).toBeUndefined();
    expect(renderMissedTurns(log, 'opencode', asTurnId('t2'), { taken: asTurnId('t1') })).toBeUndefined();
  });

  it('is only what came before, when it missed something', () => {
    const log = recorded(
      [{ asks: 'Build it' }, { runs: 'opencode' }, { answers: 'It builds.' }],
      [{ asks: 'Use port 5433' }, { runs: 'claude-code' }, { answers: 'OK, 5433.' }],
      [{ asks: 'Add an index' }, { runs: 'opencode' }],
      [{ asks: 'Deploy it' }, { runs: 'opencode' }],
    );

    const text = renderMissedTurns(log, 'opencode', asTurnId('t3'));

    expect(text).toContain('Use port 5433');
    expect(text).not.toContain('Deploy it');
  });

  it('is what another connection answered meanwhile with the first of them, and not again with the next', () => {
    const waiting: Array<ReadonlyArray<Step> | MoreOf> = [
      [{ asks: 'Build it' }, { runs: 'opencode' }],
      [{ asks: 'Compare the two drivers' }, { runs: 'claude-code' }],
      [{ asks: 'Add an index' }, { runs: 'opencode' }],
      [{ asks: 'Deploy it' }, { runs: 'opencode' }],
      { turn: 2, steps: [{ answers: 'The second one is faster.' }] },
      { turn: 1, steps: [{ answers: 'It builds.' }] },
    ];
    const third: MoreOf = { turn: 3, steps: [{ answers: 'Added.' }] };
    const fourth: MoreOf = { turn: 4, steps: [{ answers: 'Deployed.' }] };

    expect(renderMissedTurns(recorded(...waiting), 'opencode', asTurnId('t3'))).toContain('The second one is faster.');
    expect(renderMissedTurns(recorded(...waiting, third), 'opencode', asTurnId('t4'))).toBeUndefined();
    expect(renderMissedTurns(recorded(...waiting, third, fourth, [{ asks: 'Which driver?' }, { runs: 'opencode' }]), 'opencode', asTurnId('t5'))).toBeUndefined();
  });

  it('is what another connection answered once the first of them had begun, with the next', () => {
    const log = recorded(
      [{ asks: 'Build it' }, { runs: 'opencode' }],
      [{ asks: 'Compare the two drivers' }, { runs: 'claude-code' }],
      [{ asks: 'Add an index' }, { runs: 'opencode' }],
      [{ asks: 'Deploy it' }, { runs: 'opencode' }],
      { turn: 1, steps: [{ answers: 'It builds.' }] },
      { turn: 2, steps: [{ answers: 'The second one is faster.' }] },
      { turn: 3, steps: [{ answers: 'Added.' }] },
    );

    expect(renderMissedTurns(log, 'opencode', asTurnId('t4'))).toContain('The second one is faster.');
  });

  it('is one whose session the person is asked about too, since they may write on instead, with a word that it may come by itself', () => {
    const question = { questions: [{ id: SESSION_QUESTION_ID, question: 'What would you like to do?', options: [{ id: 'try-again', label: 'Try again' }], multiSelect: false, allowOther: false }] };
    const asks = (questionId: string): Step => ({ records: { type: 'plugin_event', source: 'system', pluginId: QUESTION_PLUGIN_ID, subtype: QUESTION_ASKED, payload: { ...question, questionId } } });
    const [asked, askedAgain] = [asks('q1'), asks('q2')];
    const resolved = (outcome: object): Step => ({ records: { type: 'plugin_event', source: 'system', pluginId: QUESTION_PLUGIN_ID, subtype: QUESTION_RESOLVED, payload: { questionId: 'q1', ...outcome } } });
    const tryAgain = resolved({ answers: { [SESSION_QUESTION_ID]: { selected: ['try-again'] } } });
    const mayCome = '### Turn 2\nPerson: Add an index\nAgent: (no answer yet: the person is asked about the agent\'s session first, and the message may still come to it by itself)';
    const log = (...steps: ReadonlyArray<Step>): EventLogReader =>
      recorded(
        [{ asks: 'Build it' }, { runs: 'opencode' }, { session: 'o1', of: 'opencode' }, { answers: 'It builds.' }],
        [{ asks: 'Add an index' }, { runs: 'opencode' }, asked, ...steps],
        [{ asks: 'Deploy it' }, { runs: 'opencode' }],
      );

    for (const waits of [log(), log(tryAgain)]) {
      expect(renderMissedTurns(waits, 'opencode', asTurnId('t3'))).toContain(mayCome);
      expect(renderEarlierConversation(waits, asTurnId('t3'))).toContain(mayCome);
    }
    const dismissed = resolved({ dismissed: 'cancelled' });
    const stopped: Step = { records: { type: 'abort', source: 'system', reason: 'stopped by the person' } };
    const failed: Step = { records: { type: 'error', source: 'system', kind: 'fatal', message: 'OpenCode ended' } };
    for (const givenUp of [log(dismissed), log(tryAgain, askedAgain, resolved({ questionId: 'q2', dismissed: 'cancelled' })), log(tryAgain, stopped), log(tryAgain, failed)]) {
      expect(renderMissedTurns(givenUp, 'opencode', asTurnId('t3'))).toContain('### Turn 2\nPerson: Add an index\nAgent: (this one was for you, and the turn ended before you answered)');
      expect(renderEarlierConversation(givenUp, asTurnId('t3'))).toContain('### Turn 2\nPerson: Add an index\nAgent: (no answer: the turn ended first)');
    }
  });
});

describe('what an agent gets of a turn another connection was still in when it took its own', () => {
  /** Turn 2 goes on elsewhere while the agent answers turn 3; `later` is what turn 2 records after that. */
  const overlapping = (later: ReadonlyArray<Step>): EventLogReader =>
    recorded(
      [{ asks: 'Build it' }, { runs: 'opencode' }, { answers: 'It builds.' }],
      [{ asks: 'Compare the two drivers' }, { runs: 'claude-code' }],
      [{ asks: 'Add an index' }, { runs: 'opencode' }, { answers: 'Added.' }],
      { turn: 2, steps: later },
      [{ asks: 'Which driver?' }, { runs: 'opencode' }],
    );

  it('is that turn with the answer it came to, once', () => {
    const log = overlapping([{ answers: 'The second one is faster.' }]);

    const text = renderMissedTurns(log, 'opencode', asTurnId('t4'));

    expect(text).toContain('Person: Compare the two drivers\nAgent: The second one is faster.');
    expect(text).not.toContain('Add an index');
    expect(renderMissedTurns(log, 'opencode', asTurnId('t4'), { taken: asTurnId('t4') })).toBeUndefined();
  });

  it('is nothing when that turn only put its own records in order', () => {
    const log = overlapping([{ records: { type: 'provider_response', source: 'system' } }]);

    expect(renderMissedTurns(log, 'opencode', asTurnId('t4'))).toBeUndefined();
  });
});

describe('what a session that never answered gets', () => {
  it('holds the turns the agent took up by itself in its earlier session too', () => {
    const log = recorded(
      [{ asks: 'Build it' }, { runs: 'opencode' }, { session: 'o1', of: 'opencode' }, { answers: 'It builds.' }],
      [{ asks: 'The build finished in the background', byItself: true }, { runs: 'opencode' }, { answers: 'The build passed.' }],
      [{ asks: 'Add an index' }, { runs: 'opencode' }, { session: 'o2', of: 'opencode' }],
      [{ asks: 'Did it pass?' }, { runs: 'opencode' }],
    );

    expect(renderMissedTurns(log, 'opencode', asTurnId('t4'))).toContain('The build passed.');
  });
});

describe('searching the conversation', () => {
  const log = reader(
    conversation([
      { said: 'Ustawmy bazę na porcie 5433', reply: 'Zrobione.' },
      { said: 'Add a login page', tool: { name: 'Write', input: { file_path: 'src/login.tsx', content: 'export function Login() {}' } }, reply: 'Added.' },
      { said: 'jaki port bazy ustaliliśmy?' },
    ]),
  );

  it('finds a turn by words in another form (port, porcie; bazy, bazę)', () => {
    const [first] = searchConversation(log, 'port bazy', { exceptTurnId: asTurnId('t3') });

    expect(first?.turn.number).toBe(1);
    expect(first?.snippets.join(' ')).toContain('5433');
  });

  it('shows words that stand close together in one snippet', () => {
    const [first] = searchConversation(log, 'baza port 5433', { exceptTurnId: asTurnId('t3') });

    expect(first?.snippets).toHaveLength(1);
  });

  it('finds what a tool was given, such as a file it wrote', () => {
    expect(searchConversation(log, 'login.tsx')[0]?.turn.number).toBe(2);
  });

  it('finds what a plan said', () => {
    const planned = recorded([{ asks: 'Plan it' }, { runs: 'claude-code' }, { plans: '# Move to Postgres' }]);

    expect(searchConversation(planned, 'postgres')[0]?.turn.number).toBe(1);
  });

  it('leaves out the turn asking and finds nothing for words never said', () => {
    expect(searchConversation(log, 'ustaliliśmy', { exceptTurnId: asTurnId('t3') })).toEqual([]);
    expect(searchConversation(log, 'kubernetes')).toEqual([]);
  });
});
