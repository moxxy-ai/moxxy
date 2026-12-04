import { describe, expect, it } from 'vitest';
import { compactFinishedTurnSteps, type CompactContext, type EventLogReader, type MoxxyEvent } from './index.js';

/**
 * A summary of the running request's steps costs a model call. Once the
 * context sits near its limit, every step would ask for one even when the
 * finished steps are a few short lines that no summary can shorten: a wasted
 * call per step. The steps are summarized only when there is enough to save.
 */

function ev(seq: number, partial: Record<string, unknown>): MoxxyEvent {
  return { id: `x${seq}` as never, seq, ts: 0, sessionId: 'sess' as never, turnId: 't1' as never, ...partial } as MoxxyEvent;
}

function reader(events: ReadonlyArray<MoxxyEvent>): EventLogReader {
  return {
    length: events.length,
    at: (seq) => events.find((e) => e.seq === seq),
    slice: (from = 0, to = events.length) => events.slice(from, to),
    ofType: () => [],
    byTurn: () => events,
    toJSON: () => events,
  } as unknown as EventLogReader;
}

const nearlyFull = { contextWindow: 12_000, estimatedTokens: 11_500, reserveForOutput: 1_000 };

function context(events: ReadonlyArray<MoxxyEvent>): CompactContext {
  return { log: reader(events), budget: nearlyFull, signal: new AbortController().signal };
}

function steps(output: string): MoxxyEvent[] {
  return [
    ev(0, { type: 'user_prompt', source: 'user', text: 'Count the lines of notes.md' }),
    ev(1, { type: 'tool_call_requested', source: 'model', callId: 'c1', name: 'count_lines', input: { path: 'notes.md' } }),
    ev(2, { type: 'tool_result', source: 'tool', callId: 'c1', ok: true, output }),
  ];
}

describe('compactFinishedTurnSteps', () => {
  it('does not ask the model to summarize steps too short to shorten', async () => {
    const events = steps('3 line(s)');
    let asked = 0;

    const compaction = await compactFinishedTurnSteps(events, context(events), {
      compactor: 'test',
      summary: () => {
        asked += 1;
        return 'Done: counted the lines.';
      },
    });

    expect(compaction).toBeNull();
    expect(asked).toBe(0);
  });

  it('summarizes steps that hold enough to save', async () => {
    const events = steps('r'.repeat(6_000));

    const compaction = await compactFinishedTurnSteps(events, context(events), {
      compactor: 'test',
      summary: () => 'Done: counted the lines of notes.md (3). Next: answer.',
    });

    expect(compaction).toMatchObject({ withinTurn: true, replacedRange: [1, 2] });
  });
});
