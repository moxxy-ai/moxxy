import { describe, expect, it } from 'vitest';
import {
  asEventId,
  asSessionId,
  asToolCallId,
  asTurnId,
  type EventLogReader,
  type MoxxyEvent,
  type MoxxyEventOfType,
  type MoxxyEventType,
  type ToolContext,
  type TurnId,
} from '@moxxy/sdk';
import { recallTool } from './recall.js';

const sid = asSessionId('s');
const t1 = asTurnId('t1');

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

function ev(seq: number, partial: Omit<MoxxyEvent, 'id' | 'seq' | 'ts' | 'sessionId'>): MoxxyEvent {
  return { id: asEventId(`e${seq}`), seq, ts: seq, sessionId: sid, ...partial } as MoxxyEvent;
}

const ctx = (events: MoxxyEvent[], callId = 'cur'): ToolContext => ({
  sessionId: sid,
  turnId: t1,
  callId: asToolCallId(callId),
  cwd: '/tmp',
  signal: new AbortController().signal,
  log: reader(events),
  logger: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
});

describe('recall tool', () => {
  const toolResult = ev(1, {
    type: 'tool_result',
    turnId: t1,
    source: 'tool',
    callId: asToolCallId('c1'),
    ok: true,
    output: 'the full file contents',
  });

  it('returns the full content for a callId', () => {
    const out = recallTool.handler({ callId: 'c1' }, ctx([toolResult])) as string;
    expect(out).toBe('the full file contents');
  });

  it('returns a pointer instead of re-injecting on a repeat recall (idempotency belt)', () => {
    const events = [
      toolResult,
      // a prior recall of the same target, recent
      ev(2, {
        type: 'tool_call_requested',
        turnId: t1,
        source: 'model',
        callId: asToolCallId('prev'),
        name: 'recall',
        input: { callId: 'c1' },
      }),
      // the current recall call (its own event in the log)
      ev(3, {
        type: 'tool_call_requested',
        turnId: t1,
        source: 'model',
        callId: asToolCallId('cur'),
        name: 'recall',
        input: { callId: 'c1' },
      }),
    ];
    const out = recallTool.handler({ callId: 'c1' }, ctx(events, 'cur')) as string;
    expect(out).toMatch(/already recalled/);
    expect(out).not.toContain('the full file contents');
  });

  it('throws for an unknown callId', () => {
    expect(() => recallTool.handler({ callId: 'nope' }, ctx([toolResult]))).toThrow(/no event/);
  });

  it('recalls by seq, rendering the event text', () => {
    const events = [
      ev(0, { type: 'user_prompt', turnId: t1, source: 'user', text: 'hello' }),
      ev(1, { type: 'assistant_message', turnId: t1, source: 'model', content: 'hi there' }),
    ];
    expect(recallTool.handler({ seq: 0 }, ctx(events)) as string).toBe('[user] hello');
    expect(recallTool.handler({ seq: 1 }, ctx(events)) as string).toBe('[assistant] hi there');
  });

  it('throws when no event exists at the given seq', () => {
    expect(() => recallTool.handler({ seq: 9 }, ctx([toolResult]))).toThrow(/no event at seq 9/);
  });

  it('throws when the event at seq has no recallable content', () => {
    const events = [ev(0, { type: 'turn_started', turnId: t1, source: 'system' } as never)];
    expect(() => recallTool.handler({ seq: 0 }, ctx(events))).toThrow(/no recallable content/);
  });

  it('recalls a whole turn, joining all renderable events', () => {
    const events = [
      ev(0, { type: 'user_prompt', turnId: t1, source: 'user', text: 'do it' }),
      ev(1, {
        type: 'tool_call_requested',
        turnId: t1,
        source: 'model',
        callId: asToolCallId('c9'),
        name: 'read',
        input: { path: '/a' },
      }),
      ev(2, {
        type: 'tool_result',
        turnId: t1,
        source: 'tool',
        callId: asToolCallId('c9'),
        ok: true,
        output: 'contents',
      }),
      ev(3, { type: 'assistant_message', turnId: t1, source: 'model', content: 'done' }),
    ];
    const out = recallTool.handler({ turnId: 't1' }, ctx(events)) as string;
    expect(out).toBe(
      ['[user] do it', '[tool_use read] {"path":"/a"}', '[tool_result ok] contents', '[assistant] done'].join(
        '\n\n',
      ),
    );
  });

  it('throws when a turn has no recallable content', () => {
    expect(() => recallTool.handler({ turnId: 'tX' }, ctx([toolResult]))).toThrow(
      /no recallable content for turn/,
    );
  });

  it('throws when no addressing argument is provided', () => {
    expect(() => recallTool.handler({}, ctx([toolResult]))).toThrow(/provide one of/);
  });

  it('summarize truncates content longer than the summary cap', () => {
    const big = 'x'.repeat(5_000);
    const events = [ev(0, { type: 'assistant_message', turnId: t1, source: 'model', content: big })];
    const out = recallTool.handler({ seq: 0, summarize: true }, ctx(events)) as string;
    expect(out).toMatch(/more chars — call recall again without summarize/);
    expect(out.length).toBeLessThan(big.length);
  });

  it('does not split a surrogate pair at the summary truncation boundary', () => {
    // SUMMARY_CHARS is 1500. Pad with 1499 single-unit chars so the cut falls
    // exactly between the two code units of a 🚀 (surrogate pair) at index 1500.
    const content = 'a'.repeat(1_499) + '🚀'.repeat(200);
    const events = [ev(0, { type: 'assistant_message', turnId: t1, source: 'model', content })];
    const out = recallTool.handler({ seq: 0, summarize: true }, ctx(events)) as string;
    const head = out.split('\n')[0]!;
    const lastCode = head.charCodeAt(head.length - 1);
    // The truncated head must not end on a lone high surrogate (D800–DBFF).
    expect(lastCode >= 0xd800 && lastCode <= 0xdbff).toBe(false);
  });
});

describe('recall over the whole conversation', () => {
  const t2 = asTurnId('t2');
  const now = asTurnId('t3');
  const events = [
    ev(0, { type: 'user_prompt', turnId: t2, source: 'user', text: 'Ustawmy bazę na porcie 5433' }),
    ev(1, { type: 'tool_call_requested', turnId: t2, source: 'model', callId: asToolCallId('w1'), name: 'Edit', input: { file_path: 'db.ts' } }),
    ev(2, { type: 'tool_result', turnId: t2, source: 'tool', callId: asToolCallId('w1'), ok: true, output: 'edited db.ts' }),
    ev(3, { type: 'assistant_message', turnId: t2, source: 'model', content: 'Baza działa na 5433.', stopReason: 'end_turn' }),
    ev(4, { type: 'user_prompt', turnId: now, source: 'user', text: 'Jaki port bazy?' }),
  ];
  const inTurn = (input: unknown) => recallTool.handler(input, { ...ctx(events), turnId: now }) as string;

  it('finds the earlier turn that mentions the words, with its number', () => {
    const out = inTurn({ query: 'port bazy' });

    expect(out).toContain('Turn 1: Ustawmy bazę na porcie 5433');
    expect(out).toContain('recall({ turn: <number> })');
    expect(out).not.toContain('Turn 2');
  });

  it('reads a turn in full by its number, tool output included', () => {
    const out = inTurn({ turn: 1 });

    expect(out).toContain('[user] Ustawmy bazę na porcie 5433');
    expect(out).toContain('edited db.ts');
    expect(out).toContain('[assistant] Baza działa na 5433.');
  });

  it('says so when nothing matches or the turn does not exist', () => {
    expect(inTurn({ query: 'kubernetes' })).toContain('No earlier turn mentions "kubernetes"');
    expect(() => inTurn({ turn: 9 })).toThrow(/no turn 9/);
  });
});

describe('recall of an earlier attachment', () => {
  const prompt = (seq: number, attachments: ReadonlyArray<Record<string, unknown>>): MoxxyEvent =>
    ev(seq, { type: 'user_prompt', turnId: t1, source: 'user', text: 'here', attachments } as never);
  const log = [
    prompt(0, [
      { kind: 'document', content: 'PDF64', mediaType: 'application/pdf', name: 'umowa.pdf' },
      { kind: 'file', content: 'a,b\n1,2', name: 'figures.csv' },
    ]),
    prompt(1, [{ kind: 'image', content: 'IMG', mediaType: 'image/png', name: 'shot.png' }]),
  ];

  it('gives an image key when reading the original turn, without embedding its bytes', () => {
    const turn = recallTool.handler({ turn: 1 }, ctx(log));
    expect(turn).toContain('recall({ attachment: "1:0" })');
    expect(turn).toContain('shot.png');
    expect(turn).not.toContain('IMG');
  });

  it('restores an image or document by name as a pointer the projection fills in, never copying the bytes', () => {
    const out = recallTool.handler({ attachment: 'Umowa.pdf' }, ctx(log));
    expect(out).toEqual({
      forModel: expect.stringContaining('umowa.pdf'),
      restoredAttachment: { seq: 0, index: 0 },
    });
    expect(JSON.stringify(out)).not.toContain('PDF64');
  });

  it('restores one by the key a left-out note gives', () => {
    expect(recallTool.handler({ attachment: '1:0' }, ctx(log))).toMatchObject({ restoredAttachment: { seq: 1, index: 0 } });
  });

  it('returns a text attachment as its text', () => {
    expect(recallTool.handler({ attachment: 'figures.csv' }, ctx(log))).toBe('[file figures.csv]\na,b\n1,2');
  });

  it('lists the attachments of the conversation when the name matches none', () => {
    expect(() => recallTool.handler({ attachment: 'missing.pdf' }, ctx(log))).toThrow(
      /no attachment "missing\.pdf".*0:0 umowa\.pdf, 0:1 figures\.csv, 1:0 shot\.png/su,
    );
  });
});
