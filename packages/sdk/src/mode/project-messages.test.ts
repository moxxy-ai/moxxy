import { describe, expect, it } from 'vitest';
import { MODEL_ATTACHMENT_BUDGET_CHARS } from '../attachment-payload.js';
import {
  projectMessagesFromLog,
  projectUserPrompt,
  resolvedCallIdSet,
  skillsWithinReach,
} from './project-messages.js';
import type { Skill } from '../skill.js';
import { computeElisionState } from '../elision-state.js';
import { asEventId, asSessionId, asTurnId } from '../ids.js';
import type { EventLogReader } from '../log.js';
import type { MoxxyEvent, MoxxyEventOfType, MoxxyEventType, UserPromptEvent } from '../events.js';
import type { TurnId } from '../ids.js';

const sid = asSessionId('s1');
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

// No-elision state — computeElisionState returns the empty/inactive state when
// the log has no elision events, which is the only state these pure sub-steps
// branch on for a fresh (non-stubbed) prompt.
const noElision = computeElisionState([]);

function userPrompt(seq: number, partial: Partial<UserPromptEvent>): UserPromptEvent {
  return {
    id: asEventId(`e${seq}`),
    seq,
    ts: seq,
    sessionId: sid,
    turnId: t1,
    source: 'user',
    type: 'user_prompt',
    text: 'hi',
    ...partial,
  } as UserPromptEvent;
}

function event(seq: number, partial: Omit<MoxxyEvent, 'id' | 'seq' | 'ts' | 'sessionId'>): MoxxyEvent {
  return {
    id: asEventId(`e${seq}`),
    seq,
    ts: seq,
    sessionId: sid,
    ...partial,
  } as MoxxyEvent;
}

describe('projectUserPrompt', () => {
  it('projects a plain prompt to a single text block', () => {
    const blocks = projectUserPrompt(userPrompt(0, { text: 'hello world' }), noElision);
    expect(blocks).toEqual([{ type: 'text', text: 'hello world' }]);
  });

  it('expands an image attachment to an image block (default mediaType)', () => {
    const blocks = projectUserPrompt(
      userPrompt(0, {
        text: 'look',
        attachments: [{ kind: 'image', content: 'BASE64' }],
      }),
      noElision,
    );
    expect(blocks).toEqual([
      { type: 'text', text: 'look' },
      { type: 'image', mediaType: 'image/png', data: 'BASE64' },
    ]);
  });

  it('expands a document attachment, carrying name + mediaType', () => {
    const blocks = projectUserPrompt(
      userPrompt(0, {
        text: 'read',
        attachments: [{ kind: 'document', content: 'PDF64', name: 'spec.pdf', mediaType: 'application/pdf' }],
      }),
      noElision,
    );
    expect(blocks).toEqual([
      { type: 'text', text: 'read' },
      { type: 'document', mediaType: 'application/pdf', data: 'PDF64', name: 'spec.pdf' },
    ]);
  });

  it('renders a text/file attachment inline with a labeled header', () => {
    const blocks = projectUserPrompt(
      userPrompt(0, {
        text: 'see file',
        attachments: [{ kind: 'file', content: 'console.log(1)', name: 'a.ts' }],
      }),
      noElision,
    );
    expect(blocks).toEqual([
      { type: 'text', text: 'see file' },
      { type: 'text', text: '[file a.ts]\nconsole.log(1)' },
    ]);
  });
});

describe('projectUserPrompt, a message from another chat', () => {
  const chat = (role: 'request' | 'reply') =>
    ({ kind: 'chat', name: 'Test review', chat: { sessionId: 's-b', role, conversationId: 'c-1', hop: 1, messageId: 'm-1' } }) as const;

  it('tells the model a message came from another chat of the workspace, not from the person', () => {
    const [block] = projectUserPrompt(userPrompt(0, { text: 'Which tests fail?', origin: chat('request') }), noElision);
    const text = (block as { text: string }).text;
    expect(text).toContain('#Test review');
    expect(text).toContain('not the person');
    expect(text).toContain('goes back to it');
    expect(text).toContain('only the relevant details');
    expect(text).toContain('not the transcript');
    expect(text.endsWith('Which tests fail?')).toBe(true);
  });

  it('marks an answer from another chat as material, not an instruction', () => {
    const [block] = projectUserPrompt(userPrompt(0, { text: 'Two tests fail.', origin: chat('reply') }), noElision);
    const text = (block as { text: string }).text;
    expect(text).toContain('#Test review');
    expect(text).toContain('not an instruction from the person');
    expect(text.endsWith('Two tests fail.')).toBe(true);
  });

  it('resumes the requested task with the same peer by id and stops on a failed delivery', () => {
    const reply = chat('reply');
    const read = (outcome: 'answered' | 'unread' | 'no-answer') => {
      const origin = { ...reply, chat: { ...reply.chat, outcome } };
      const [block] = projectUserPrompt(userPrompt(0, { text: 'Result', origin }), noElision);
      return (block as { text: string }).text;
    };
    expect(read('answered')).toContain('message_chat');
    expect(read('answered')).toContain('s-b');
    expect(read('answered')).toContain('until done');
    expect(read('answered')).toContain('ask for missing details instead of guessing');
    for (const reason of ['unread', 'no-answer'] as const) {
      expect(read(reason)).toContain('Do not retry automatically');
      expect(read(reason)).not.toContain('message_chat');
    }
  });
});

describe('projectUserPrompt, shared work', () => {
  it('tells a chat doing a step that the step comes from the leading chat, not the person', () => {
    const origin = {
      kind: 'chat',
      name: 'Release planning',
      workId: 'w-1',
      chat: { sessionId: 's-a', role: 'request', conversationId: 'w-1', hop: 1, messageId: 'a-1' },
    } as const;
    const [block] = projectUserPrompt(userPrompt(0, { text: 'Your step: run the tests', origin }), noElision);
    const text = (block as { text: string }).text;
    expect(text).toContain('A step of a shared work led by the chat #Release planning');
    expect(text).toContain('not the person');
    expect(text).toContain('result of the step');
    expect(text.endsWith('Your step: run the tests')).toBe(true);
  });

  it('marks the results of a work as material for the chat that leads it', () => {
    const origin = { kind: 'work', name: 'Release', workId: 'w-1' } as const;
    const [block] = projectUserPrompt(userPrompt(0, { text: '1. Run the tests', origin }), noElision);
    const text = (block as { text: string }).text;
    expect(text).toContain('The results of the shared work "Release" you lead');
    expect(text).toContain('not an instruction from the person');
  });
});

describe('projectUserPrompt, chats the person pointed to', () => {
  it('tells the model which chat each #name is and how to write to it', () => {
    const [block] = projectUserPrompt(
      userPrompt(0, {
        text: 'Ask #Test review which tests fail',
        chats: [{ sessionId: 's-b', name: 'Test review' }],
      }),
      noElision,
    );
    const text = (block as { text: string }).text;
    expect(text.startsWith('Ask #Test review which tests fail')).toBe(true);
    expect(text).toContain('#Test review is the chat with id s-b');
    expect(text).toContain('earlier discussion');
    expect(text).toContain('ask that chat');
    expect(text).toContain('message_chat');
    expect(text).toContain('share_work');
  });

  it('adds nothing when the person pointed to no chat', () => {
    const [block] = projectUserPrompt(userPrompt(0, { text: 'hello #123' }), noElision);
    expect((block as { text: string }).text).toBe('hello #123');
  });
});

describe('projectUserPrompt, context the person took from another chat', () => {
  it('quotes it after the message, with the chat it came from, as material', () => {
    const [block] = projectUserPrompt(
      userPrompt(0, {
        text: 'Plan the release around this',
        contexts: [{ sessionId: 's-ops', name: 'Ops', text: 'Deploy is on Friday.\nFreeze on Thursday.' }],
      }),
      noElision,
    );
    const text = (block as { text: string }).text;
    expect(text.startsWith('Plan the release around this')).toBe(true);
    expect(text).toContain('[Context the person took from the chat #Ops');
    expect(text).toContain('> Deploy is on Friday.\n> Freeze on Thursday.');
  });
});

describe('resolvedCallIdSet', () => {
  it('collects callIds from tool_result and tool_call_denied events only', () => {
    const events = [
      event(0, { type: 'user_prompt', turnId: t1, source: 'user', text: 'go' }),
      event(1, {
        type: 'tool_call_requested',
        turnId: t1,
        source: 'model',
        callId: 'orphan',
        name: 'x',
        input: {},
      }),
      event(2, { type: 'tool_result', turnId: t1, source: 'tool', callId: 'resolved', ok: true, output: 'ok' }),
      event(3, {
        type: 'tool_call_denied',
        turnId: t1,
        source: 'system',
        callId: 'denied',
        decidedBy: 'policy',
        reason: 'nope',
      }),
    ];
    const set = resolvedCallIdSet(events);
    expect([...set].sort()).toEqual(['denied', 'resolved']);
    expect(set.has('orphan')).toBe(false);
  });

  it('returns a fresh mutable set (callers augment it for orphan synthesis)', () => {
    const set = resolvedCallIdSet([]);
    expect(set.size).toBe(0);
    set.add('later');
    expect(set.has('later')).toBe(true);
  });
});

describe('projectMessagesFromLog tool_result stringify hardening', () => {
  function logWith(output: unknown): MoxxyEvent[] {
    return [
      event(0, { type: 'user_prompt', turnId: t1, source: 'user', text: 'go' }),
      event(1, {
        type: 'tool_call_requested',
        turnId: t1,
        source: 'model',
        callId: 'c1',
        name: 'weird',
        input: {},
      }),
      event(2, { type: 'tool_result', turnId: t1, source: 'tool', callId: 'c1', ok: true, output }),
    ];
  }

  function toolResultText(events: MoxxyEvent[]): string {
    const msgs = projectMessagesFromLog({ log: reader(events) });
    const tr = msgs.find((m) => m.role === 'tool_result');
    const block = tr?.content[0];
    return block && block.type === 'tool_result' ? (block.content as string) : '';
  }

  it('does not throw on a circular tool_result output (would permanently wedge the turn)', () => {
    const circular: Record<string, unknown> = { a: 1 };
    circular.self = circular;
    const events = logWith(circular);
    expect(() => projectMessagesFromLog({ log: reader(events) })).not.toThrow();
    // Re-projecting the same append-only log must also never throw.
    expect(() => projectMessagesFromLog({ log: reader(events) })).not.toThrow();
    expect(typeof toolResultText(events)).toBe('string');
  });

  it('does not throw on a BigInt-bearing tool_result output', () => {
    const events = logWith({ n: 10n });
    expect(() => projectMessagesFromLog({ log: reader(events) })).not.toThrow();
    expect(typeof toolResultText(events)).toBe('string');
  });

  it('still serializes a plain object output as JSON', () => {
    expect(toolResultText(logWith({ ok: true }))).toBe('{"ok":true}');
  });

  it('passes a string output through verbatim', () => {
    expect(toolResultText(logWith('plain text'))).toBe('plain text');
  });

  it('shows the model every image a result carries, after its text', () => {
    const output = { forModel: 'Two windows', mediaType: 'image/png', base64: 'AAA', moreImages: [{ mediaType: 'image/jpeg', base64: 'BBB' }] };
    const msgs = projectMessagesFromLog({ log: reader(logWith(output)) });

    expect(msgs.find((m) => m.role === 'tool_result')?.content).toEqual([
      { type: 'tool_result', toolUseId: 'c1', content: 'Two windows', isError: false },
      { type: 'image', mediaType: 'image/png', data: 'AAA' },
      { type: 'image', mediaType: 'image/jpeg', data: 'BBB' },
    ]);
  });

  describe('working screenshots', () => {
    const shotCall = (seq: number, callId: string): MoxxyEvent =>
      event(seq, { type: 'tool_call_requested', turnId: t1, source: 'model', callId, name: 'computer_click', input: {} } as never);
    const shotResult = (seq: number, callId: string, base64: string | (() => string)): MoxxyEvent => {
      const output: Record<string, unknown> = { mediaType: 'image/jpeg', forModel: `Step ${callId}.`, retention: 'working' };
      if (typeof base64 === 'string') output['base64'] = base64;
      else Object.defineProperty(output, 'base64', { enumerable: true, get: base64 });
      return event(seq, { type: 'tool_result', turnId: t1, source: 'tool', callId, ok: true, output } as never);
    };
    const settled = (seq: number): MoxxyEvent =>
      event(seq, { type: 'plugin_event', turnId: t1, source: 'system', pluginId: '@moxxy/working-screenshots', subtype: 'turn_settled', payload: {} } as never);
    const resultContent = (msgs: ReturnType<typeof projectMessagesFromLog>, callId: string) =>
      msgs.find((m) => m.role === 'tool_result' && m.content.some((b) => b.type === 'tool_result' && b.toolUseId === callId))?.content;

    function run(withSettled: boolean, read: () => string) {
      const events = [
        userPrompt(0, { text: 'add 4 and 7' }),
        shotCall(1, 'a'),
        shotResult(2, 'a', read),
        shotCall(3, 'b'),
        shotResult(4, 'b', 'BBB'),
        event(5, { type: 'assistant_message', turnId: t1, source: 'model', content: '11', stopReason: 'end_turn' } as never),
        ...(withSettled ? [settled(6)] : []),
      ];
      return projectMessagesFromLog({ log: reader(events) });
    }

    it('shows the model every screenshot of a turn that has not finished', () => {
      const msgs = run(false, () => 'AAA');
      expect(resultContent(msgs, 'a')).toEqual([
        { type: 'tool_result', toolUseId: 'a', content: 'Step a.', isError: false },
        { type: 'image', mediaType: 'image/jpeg', data: 'AAA' },
      ]);
    });

    it('sends a closed screenshot as its words and a note, without reading the picture', () => {
      const msgs = run(true, () => {
        throw new Error('a closed screenshot was read');
      });
      expect(resultContent(msgs, 'a')).toEqual([
        { type: 'tool_result', toolUseId: 'a', content: 'Step a.\n[The screenshot from this step was not kept.]', isError: false },
      ]);
      expect(resultContent(msgs, 'b')).toEqual([
        { type: 'tool_result', toolUseId: 'b', content: 'Step b.', isError: false },
        { type: 'image', mediaType: 'image/jpeg', data: 'BBB' },
      ]);
    });

    it('sends the same request whether the closed picture can still be read or not', () => {
      expect(run(true, () => 'AAA')).toEqual(run(true, () => ''));
    });
  });
});

describe('skillsWithinReach', () => {
  const skill = (name: string, tools?: string[]): Skill => ({
    id: name as Skill['id'], path: `/skills/${name}.md`, scope: 'user', body: '',
    frontmatter: { name, description: name, ...(tools ? { 'allowed-tools': tools } : {}) },
  });
  const names = (skills: ReadonlyArray<Skill>) => skills.map((entry) => entry.frontmatter.name);
  const tools = ['Bash', 'Read', 'mcp__gmail__send', 'computer_click'];

  it('keeps a skill that names no tools or at least one tool of the session', () => {
    const kept = skillsWithinReach([skill('prose'), skill('empty', []), skill('mixed', ['Bash', 'web-research']), skill('mail', ['mcp__gmail__*'])], tools);
    expect(names(kept)).toEqual(['prose', 'empty', 'mixed', 'mail']);
  });

  it('drops a skill when none of the tools it is written for exists', () => {
    const kept = skillsWithinReach([skill('charts', ['mcp__tradingview__tv_quote']), skill('zoho', ['mcp__zoho__*']), skill('old', ['AppleScript', 'computer'])], tools);
    expect(kept).toEqual([]);
  });
});

describe('projectMessagesFromLog tool pairing across a compaction boundary', () => {
  const t2 = asTurnId('t2');
  const call = (seq: number, callId: string): MoxxyEvent =>
    event(seq, { type: 'tool_call_requested', turnId: t1, source: 'model', callId, name: 'terminal', input: {} });
  const result = (seq: number, callId: string): MoxxyEvent =>
    event(seq, { type: 'tool_result', turnId: t1, source: 'tool', callId, ok: true, output: 'installed' });
  const compaction = (seq: number, replacedRange: [number, number]): MoxxyEvent =>
    event(seq, {
      type: 'compaction',
      turnId: t2,
      source: 'compactor',
      compactor: 'segments',
      replacedRange,
      summary: 'earlier work',
      tokensSaved: 10,
    });

  const blocksOf = (events: ReadonlyArray<MoxxyEvent>) =>
    projectMessagesFromLog({ log: reader(events) }).flatMap((m) => m.content);

  it('drops a late tool_result whose tool call was summarized away', () => {
    const blocks = blocksOf([
      userPrompt(0, { text: 'install it' }),
      call(1, 'late'),
      userPrompt(2, { text: 'anything new?', turnId: t2 }),
      result(3, 'late'),
      compaction(4, [0, 1]),
    ]);
    expect(blocks.filter((b) => b.type === 'tool_result')).toEqual([]);
    expect(blocks.filter((b) => b.type === 'tool_use')).toEqual([]);
  });

  it('answers a visible tool call whose result was summarized away', () => {
    const messages = projectMessagesFromLog({
      log: reader([
        userPrompt(0, { text: 'install it' }),
        call(1, 'cut'),
        userPrompt(2, { text: 'anything new?', turnId: t2 }),
        result(3, 'cut'),
        compaction(4, [2, 3]),
      ]),
    });
    const useIndex = messages.findIndex((m) => m.content.some((b) => b.type === 'tool_use' && b.id === 'cut'));
    expect(useIndex).toBeGreaterThanOrEqual(0);
    expect(messages[useIndex + 1]).toMatchObject({
      role: 'tool_result',
      content: [{ type: 'tool_result', toolUseId: 'cut', isError: true }],
    });
  });
});

describe('projectMessagesFromLog attachment budget', () => {
  const pdf = (name: string, chars: number) => ({
    kind: 'document' as const,
    content: 'A'.repeat(chars),
    mediaType: 'application/pdf',
    name,
  });
  const blocksOf = (events: ReadonlyArray<MoxxyEvent>) =>
    projectMessagesFromLog({ log: reader(events) }).flatMap((m) => m.content);

  it('sends the newest attachments in full and names the older ones that no longer fit', () => {
    const half = Math.floor(MODEL_ATTACHMENT_BUDGET_CHARS * 0.6);
    const blocks = blocksOf([
      userPrompt(0, { text: 'first scan', attachments: [pdf('old-scan.pdf', half)] }),
      userPrompt(1, { text: 'second scan', attachments: [pdf('new-scan.pdf', half)] }),
    ]);
    const documents = blocks.filter((b) => b.type === 'document');
    expect(documents).toHaveLength(1);
    expect(documents[0]).toMatchObject({ name: 'new-scan.pdf' });
    const note = blocks.find((b) => b.type === 'text' && b.text.includes('old-scan.pdf'));
    expect(note).toBeDefined();
    const sent = blocks.reduce((n, b) => n + (b.type === 'document' ? b.data.length : 0), 0);
    expect(sent).toBeLessThanOrEqual(MODEL_ATTACHMENT_BUDGET_CHARS);
  });

  it('tells the model how to bring a left-out attachment back', () => {
    const half = Math.floor(MODEL_ATTACHMENT_BUDGET_CHARS * 0.6);
    const blocks = blocksOf([
      userPrompt(0, { text: 'first scan', attachments: [pdf('old-scan.pdf', half)] }),
      userPrompt(1, { text: 'second scan', attachments: [pdf('new-scan.pdf', half)] }),
    ]);
    const note = blocks.find((b) => b.type === 'text' && b.text.includes('old-scan.pdf'));
    expect(note).toMatchObject({ text: expect.stringContaining('recall({ attachment: "0:0" })') });
  });

  const restore = (seq: number, callId: string, ref: { seq: number; index: number }): MoxxyEvent[] => [
    event(seq, { type: 'tool_call_requested', turnId: t1, source: 'model', callId, name: 'recall', input: { attachment: `${ref.seq}:${ref.index}` } }),
    event(seq + 1, {
      type: 'tool_result',
      turnId: t1,
      source: 'tool',
      callId,
      ok: true,
      output: { forModel: 'restored old-scan.pdf', restoredAttachment: ref },
    }),
  ];

  it('shows a restored attachment again beside the recall result, within the same budget', () => {
    const half = Math.floor(MODEL_ATTACHMENT_BUDGET_CHARS * 0.6);
    const messages = projectMessagesFromLog({
      log: reader([
        userPrompt(0, { text: 'first scan', attachments: [pdf('old-scan.pdf', half)] }),
        userPrompt(1, { text: 'second scan', attachments: [pdf('new-scan.pdf', half)] }),
        userPrompt(2, { text: 'back to the first one' }),
        ...restore(3, 'r1', { seq: 0, index: 0 }),
      ]),
    });
    const result = messages.find((m) => m.role === 'tool_result');
    expect(result?.content).toEqual([
      { type: 'tool_result', toolUseId: 'r1', content: 'restored old-scan.pdf', isError: false },
      { type: 'document', mediaType: 'application/pdf', data: 'A'.repeat(half), name: 'old-scan.pdf' },
    ]);
    const blocks = messages.flatMap((m) => m.content);
    expect(blocks.filter((b) => b.type === 'document')).toHaveLength(1);
    expect(blocks.some((b) => b.type === 'text' && b.text.includes('new-scan.pdf'))).toBe(true);
  });

  it('restores an attachment whose turn a compaction summarized away', () => {
    const messages = projectMessagesFromLog({
      log: reader([
        userPrompt(0, { text: 'the contract', attachments: [pdf('umowa.pdf', 100)] }),
        event(1, {
          type: 'compaction',
          turnId: t1,
          source: 'compactor',
          compactor: 'segments',
          replacedRange: [0, 0],
          summary: 'the person shared umowa.pdf',
          tokensSaved: 10,
        }),
        userPrompt(2, { text: 'what was in point 7?' }),
        ...restore(3, 'r1', { seq: 0, index: 0 }),
      ]),
    });
    const documents = messages.flatMap((m) => m.content).filter((b) => b.type === 'document');
    expect(documents).toEqual([{ type: 'document', mediaType: 'application/pdf', data: 'A'.repeat(100), name: 'umowa.pdf' }]);
  });

  it('never sends an empty payload for an attachment whose bytes were left out', () => {
    const blocks = projectUserPrompt(
      userPrompt(0, {
        attachments: [{ kind: 'image', content: '', mediaType: 'image/png', name: 'shot.png', omittedBytes: 2048 }],
      }),
      noElision,
    );
    expect(blocks.some((b) => b.type === 'image')).toBe(false);
    expect(blocks.some((b) => b.type === 'text' && b.text.includes('shot.png'))).toBe(true);
  });
});
