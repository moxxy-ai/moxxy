import { describe, expect, it } from 'vitest';
import {
  asEventId,
  asSessionId,
  asTurnId,
  type ChatMessageDisplay,
  type MoxxyEvent,
  type ToolCallRequestedEvent,
  type ToolResultEvent,
} from '@moxxy/sdk';
import {
  chatMessageOfCall,
  chatExchangeIndex,
  chatMessageStatus,
  chatMessageStatusText,
  incomingChatMessage,
  isChatTalkCallName,
  sharedWorkOfCall,
  replyGoesBackTo,
} from './chat-talk.js';

const message: ChatMessageDisplay = {
  kind: 'chat-message',
  messageId: 'm-1',
  chatId: 's-b',
  chatName: 'Test review',
  message: 'Which tests fail?',
  delivery: 'sent',
};

let seq = 0;
function prompt(turnId: string, text: string, chat?: Record<string, unknown>, name = 'Test review'): MoxxyEvent {
  seq += 1;
  return {
    id: asEventId(`e-${seq}`),
    seq,
    ts: seq,
    sessionId: asSessionId('s'),
    turnId: asTurnId(turnId),
    source: 'user',
    type: 'user_prompt',
    text,
    ...(chat ? { origin: { kind: 'chat', name, chat: { conversationId: 'c', hop: 1, ...chat } } } : {}),
  } as MoxxyEvent;
}

function call(name: string, output?: unknown): { request: ToolCallRequestedEvent; outcome: ToolResultEvent | null } {
  const request = { type: 'tool_call_requested', name, callId: 'c-1', input: {} } as unknown as ToolCallRequestedEvent;
  const outcome = output === undefined ? null : ({ type: 'tool_result', ok: true, callId: 'c-1', output } as unknown as ToolResultEvent);
  return { request, outcome };
}

const idle = { events: [], activeTurnId: null, queue: [], asking: false };

describe('chat messages in a transcript', () => {
  it('pairs replies with their exact request on both sides, even when answers arrive out of order', () => {
    const sent = (display: ChatMessageDisplay): MoxxyEvent => ({
      ...prompt('a', ''), type: 'tool_result', callId: display.messageId, ok: true, output: { display },
    } as MoxxyEvent);
    const reply = (id: string, peer = 's-b') =>
      prompt('reply-' + id, 'Result', { sessionId: peer, role: 'reply', messageId: id });
    const { previews, sentTurns } = chatExchangeIndex([
      sent(message), sent({ ...message, messageId: 'm-2', message: 'What changed?' }),
      reply('m-2'), reply('m-1'), reply('unknown'),
      sent({ ...message, messageId: 'm-3' }), reply('m-3', 'different-peer'),
      sent({ ...message, messageId: 'm-5' }),
      prompt('failed', 'Not read', { sessionId: 's-b', role: 'reply', messageId: 'm-5', outcome: 'unread' }),
      prompt('other', 'Private question'),
      prompt('request', 'Can you verify it?', { sessionId: 's-b', role: 'request', messageId: 'm-4' }),
    ]);
    expect(previews.get('reply-m-1')).toMatchObject({ role: 'reply', text: 'Which tests fail?' });
    expect(previews.get('reply-m-2')?.text).toBe('What changed?');
    expect(previews.get('request')).toMatchObject({ role: 'request', text: 'Can you verify it?', chatName: 'Test review' });
    expect(previews.size).toBe(3);
    expect([...sentTurns]).toEqual(['a']);
  });

  it('knows the calls drawn as talk between chats, also as an agent connection names them', () => {
    expect(isChatTalkCallName('message_chat')).toBe(true);
    expect(isChatTalkCallName('mcp__moxxy__message_chat')).toBe(true);
    expect(isChatTalkCallName('share_work')).toBe(true);
    expect(isChatTalkCallName('mcp__moxxy__share_work')).toBe(true);
    expect(isChatTalkCallName('list_chats')).toBe(false);
  });

  it('reads the started work from a settled share_work call, and nothing from a refused one', () => {
    const work = { kind: 'shared-work', workId: 'w-1', title: 'Release', steps: [] };
    expect(sharedWorkOfCall({ id: 'c-1', kind: 'tool-call', ...call('share_work', { forModel: 'Started', display: work }) })).toEqual(work);
    expect(sharedWorkOfCall({ id: 'c-1', kind: 'tool-call', ...call('share_work', 'No chat takes part') })).toBeNull();
    expect(sharedWorkOfCall({ id: 'c-1', kind: 'tool-call', ...call('message_chat', { forModel: 'Sent', display: message }) })).toBeNull();
  });

  it('reads the sent message from a settled call, and nothing from a refused one', () => {
    expect(chatMessageOfCall({ id: 'c-1', kind: 'tool-call', ...call('message_chat', { forModel: 'Sent', display: message }) })).toEqual(message);
    expect(chatMessageOfCall({ id: 'c-1', kind: 'tool-call', ...call('message_chat', 'No such chat') })).toBeNull();
    expect(chatMessageOfCall({ id: 'c-1', kind: 'tool-call', ...call('message_chat') })).toBeNull();
  });

  it('reads a message from another chat, and its answer, from the prompt', () => {
    expect(incomingChatMessage(prompt('t', 'Which tests fail?', { sessionId: 's-a', role: 'request', messageId: 'm-1' }, 'Release planning'))).toEqual({
      chatId: 's-a',
      chatName: 'Release planning',
      role: 'request',
      messageId: 'm-1',
    });
    expect(incomingChatMessage(prompt('t', 'hi'))).toBeNull();
  });

  it('knows a step of a shared work from the work it belongs to', () => {
    const step = prompt('t', 'Your step', { sessionId: 's-a', role: 'request', messageId: 'a-1' }, 'Release planning');
    const withWork = { ...step, origin: { ...(step as { origin: object }).origin, workId: 'w-1' } } as MoxxyEvent;
    expect(incomingChatMessage(withWork)).toMatchObject({ workId: 'w-1', role: 'request' });
  });

  it('follows a message from sent to answered', () => {
    expect(chatMessageStatus(message, [], null)).toEqual({ kind: 'sent' });
    expect(chatMessageStatus(message, [], { ...idle, queue: [{ from: { messageId: 'x' } }, { from: { messageId: 'm-1' } }] })).toEqual({ kind: 'queued', position: 2 });
    const read = prompt('tb', 'Which tests fail?', { sessionId: 's-a', role: 'request', messageId: 'm-1' });
    expect(chatMessageStatus(message, [], { ...idle, events: [read], activeTurnId: 'tb' })).toEqual({ kind: 'reading' });
    expect(chatMessageStatus(message, [], { ...idle, events: [read], activeTurnId: 'tb', asking: true })).toEqual({ kind: 'needs-you' });
    const answered = prompt('ta', 'Two fail.', { sessionId: 's-b', role: 'reply', messageId: 'm-1', outcome: 'answered' });
    expect(chatMessageStatus(message, [answered], { ...idle, events: [read], activeTurnId: 'tb' })).toEqual({ kind: 'answered' });
  });

  it('says when the other chat ended without an answer or never read it', () => {
    const noAnswer = prompt('ta', 'x', { sessionId: 's-b', role: 'reply', messageId: 'm-1', outcome: 'no-answer' });
    const unread = prompt('ta', 'x', { sessionId: 's-b', role: 'reply', messageId: 'm-1', outcome: 'unread' });
    expect(chatMessageStatus(message, [noAnswer], null)).toEqual({ kind: 'no-answer' });
    expect(chatMessageStatus(message, [unread], null)).toEqual({ kind: 'unread' });
  });

  it('prefers a recorded answer, but never claims a vanished delivery is still live', () => {
    const reply = prompt('t', 'OK', { sessionId: 's-b', role: 'reply', messageId: 'm-1' });
    expect(chatMessageStatus(message, [reply], null, false)).toEqual({ kind: 'answered' });
    expect(chatMessageStatusText(chatMessageStatus(message, [], null, false))).toBe('Delivery unconfirmed');
  });

  it('keeps a queued message queued while the other chat is out of sight', () => {
    expect(chatMessageStatus({ ...message, delivery: 'queued' }, [], null)).toEqual({ kind: 'queued', position: null });
  });

  it('says each status in words', () => {
    expect(chatMessageStatusText({ kind: 'sent' })).toBe('Sent');
    expect(chatMessageStatusText({ kind: 'queued', position: 2 })).toBe('Queued, 2nd');
    expect(chatMessageStatusText({ kind: 'queued', position: null })).toBe('Queued');
    expect(chatMessageStatusText({ kind: 'reading' })).toBe('Reading…');
    expect(chatMessageStatusText({ kind: 'needs-you' })).toBe('Needs you');
    expect(chatMessageStatusText({ kind: 'answered' })).toBe('Answered');
    expect(chatMessageStatusText({ kind: 'no-answer' })).toBe('Ended without an answer');
    expect(chatMessageStatusText({ kind: 'unread' })).toBe('Not read');
  });

  it('knows where an answer goes back: to the chat whose message started the turn', () => {
    const events = [
      prompt('t1', 'from the person'),
      prompt('t2', 'Which tests fail?', { sessionId: 's-a', role: 'request', messageId: 'm-1' }, 'Release planning'),
    ];
    expect(replyGoesBackTo(events, 't2')).toEqual({ chatId: 's-a', chatName: 'Release planning' });
    expect(replyGoesBackTo(events, 't1')).toBeNull();
  });
});
