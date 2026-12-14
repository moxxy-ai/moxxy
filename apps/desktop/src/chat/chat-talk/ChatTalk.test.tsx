/**
 * Chats of a workspace talk like people on a messenger. What this chat's agent
 * sent to another chat is an outgoing message with that chat's avatar and name
 * and a status that follows it (sent, queued, reading, needs you, answered);
 * a message from another chat, or its answer, comes in the same way. The real
 * chat and ask stores feed the status; only the IPC boundary is replaced.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { __setApiOverride, askStore, chatStore } from '@moxxy/client-core';
import type { ToolCallBlockData } from '@moxxy/chat-model';
import type { ChatMessageDisplay, MoxxyEvent } from '@moxxy/sdk';
import { BlockView } from '../blocks/BlockView';
import { AssistantMessageEntry, EventBlockView } from '../blocks/EventBlockView';
import { ChatTalkProvider } from './ChatTalkContext';

const A = 'chat-a';
const B = 'chat-b';
let calls: Array<[string, unknown]>;

beforeEach(() => {
  calls = [];
  __setApiOverride({
    invoke: async (name: string, args: unknown) => {
      calls.push([name, args]);
      if (name === 'chat.pending') return ['m-1'];
      return name === 'session.queue' ? [] : undefined;
    },
    subscribe: () => () => {},
  } as never);
});

afterEach(() => {
  cleanup();
  for (const ask of askStore.getAll()) act(() => askStore.resolve(ask.requestId));
  act(() => {
    chatStore.clearLocal(A);
    chatStore.clearLocal(B);
  });
  __setApiOverride(null);
});

let seq = 0;
function event(turnId: string, body: Record<string, unknown>): MoxxyEvent {
  seq += 1;
  return { id: `e-${seq}`, seq, ts: Date.UTC(2026, 11, 13, 10, 0, seq), sessionId: 's', turnId, ...body } as unknown as MoxxyEvent;
}

function chatPrompt(turnId: string, text: string, chat: Record<string, unknown>, name: string): MoxxyEvent {
  return event(turnId, {
    type: 'user_prompt',
    source: 'user',
    text,
    origin: { kind: 'chat', name, chat: { conversationId: 'c', hop: 1, ...chat } },
  });
}

const sent: ChatMessageDisplay = {
  kind: 'chat-message',
  messageId: 'm-1',
  chatId: B,
  chatName: 'Test review',
  message: 'Which tests fail?',
  delivery: 'sent',
};

function sentCall(display: ChatMessageDisplay = sent): ToolCallBlockData {
  return {
    kind: 'tool-call',
    id: 'call-1',
    request: { type: 'tool_call_requested', name: 'message_chat', callId: 'call-1', input: {} } as never,
    outcome: { type: 'tool_result', ok: true, callId: 'call-1', output: { forModel: 'Sent', display } } as never,
  };
}

function inChatA(node: JSX.Element, events: ReadonlyArray<MoxxyEvent> = []): void {
  render(
    <ChatTalkProvider workspaceId={A} events={events}>
      {node}
    </ChatTalkProvider>,
  );
}

describe('a message this chat sent to another chat', () => {
  it('distinguishes a progress update after sending from the final answer in the next turn', () => {
    const request = event('send', { type: 'tool_result', ok: true, output: { display: sent } });
    const update = event('send', { type: 'assistant_message', content: 'Checking with Review.', stopReason: 'end_turn' });
    const reply = chatPrompt('result', 'Two fail.', { sessionId: B, role: 'reply', messageId: sent.messageId }, 'Test review');
    const final = event('result', { type: 'assistant_message', content: 'Here are the results.', stopReason: 'end_turn' });
    inChatA(<><EventBlockView event={update} /><EventBlockView event={final} /></>, [request, update, reply, final]);
    expect(screen.getByText('Checking with Review.').closest('.tr')).toHaveAttribute('data-kind', 'commentary');
    expect(screen.getByText('Here are the results.').closest('.tr')).toHaveAttribute('data-kind', 'agent');
    expect(screen.queryByRole('blockquote')).toBeNull();
  });

  it('ends the live exchange from the sent message without stopping the whole chat', async () => {
    inChatA(<BlockView block={sentCall()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'End exchange' }));
    expect(calls).toContainEqual(['chat.endExchange', { workspaceId: A, messageId: 'm-1' }]);
  });

  it('does not present a lost queue entry as still waiting after a restart', async () => {
    inChatA(<BlockView block={sentCall({ ...sent, messageId: 'old', delivery: 'queued' })} />);
    expect(await screen.findByText('Delivery unconfirmed')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'End exchange' })).toBeNull();
  });

  it('is an outgoing message to that chat, with its avatar, its name and the whole text', () => {
    inChatA(<BlockView block={sentCall()} />);
    const bubble = screen.getByTestId('chat-message');
    expect(bubble).toHaveAttribute('data-direction', 'out');
    expect(bubble).toHaveTextContent('To');
    expect(bubble).toHaveTextContent('#Test review');
    expect(bubble).toHaveTextContent('Which tests fail?');
    expect(bubble.querySelector('[data-testid="session-avatar"]')).not.toBeNull();
    expect(screen.queryByTestId('block-tool')).toBeNull();
    expect(screen.getByTestId('chat-message-status')).toHaveTextContent('Sent');
    expect(screen.getByRole('status')).toHaveTextContent('Sent');
    expect(bubble.querySelector('.chat-talk__head')).toHaveTextContent('Sent');
  });

  it('follows the other chat: queued, reading, needs you', () => {
    inChatA(<BlockView block={sentCall()} />);
    const status = (): string => screen.getByTestId('chat-message-status').textContent ?? '';

    act(() => chatStore.setQueue(B, [
      { id: 'q-1', prompt: 'earlier' },
      { id: 'q-2', prompt: 'Which tests fail?', from: { chatId: A, chatName: 'Release planning', messageId: 'm-1', role: 'request' } },
    ]));
    expect(status()).toBe('Queued, 2nd');

    act(() => {
      chatStore.setQueue(B, []);
      chatStore.dispatch(B, { type: 'send_started', turnId: 'tb' });
      chatStore.dispatch(B, { type: 'event', event: chatPrompt('tb', 'Which tests fail?', { sessionId: A, role: 'request', messageId: 'm-1' }, 'Release planning') });
    });
    expect(status()).toBe('Reading…');

    act(() => askStore.add({ requestId: 'r-1', workspaceId: B, kind: 'permission', tool: { name: 'Bash', input: {} } }));
    expect(status()).toBe('Needs you');
    expect(screen.getByTestId('chat-message-status')).toHaveAttribute('data-tone', 'warn');
  });

  it('says it was answered once the answer is in this chat', () => {
    const answer = chatPrompt('ta', 'Two fail.', { sessionId: B, role: 'reply', messageId: 'm-1', outcome: 'answered' }, 'Test review');
    inChatA(<BlockView block={sentCall()} />, [answer]);
    expect(screen.getByTestId('chat-message-status')).toHaveTextContent('Answered');
  });

  it('opens the other chat from the avatar in its named button', () => {
    inChatA(<BlockView block={sentCall()} />);
    fireEvent.click(screen.getByTestId('session-avatar'));
    expect(calls).toContainEqual(['sessions.setActive', { id: B }]);
  });
});

describe('a message from another chat', () => {
  it('shows the specific question inside its reply, with no extra action or dialog', () => {
    const answer = chatPrompt('ta', 'Two fail.', { sessionId: B, role: 'reply', messageId: sent.messageId }, 'Test review');
    const first = event('tx', { type: 'tool_result', ok: true, output: { display: sent } });
    const next = event('tx', { type: 'tool_result', ok: true, output: {
      display: { ...sent, messageId: 'm-2', message: 'Who is on call?' },
    } });
    inChatA(<EventBlockView event={answer} />, [first, next, answer]);
    const bubble = screen.getByTestId('chat-message');
    expect(bubble.querySelector('blockquote')).toHaveTextContent('Which tests fail?');
    expect(bubble).not.toHaveTextContent('Who is on call?');
    expect(bubble).toHaveTextContent('Two fail.');
    const quote = screen.getByLabelText('In reply to');
    const toggle = screen.getByText('Which tests fail?');
    expect(quote.querySelector('details')).not.toHaveAttribute('open');
    fireEvent.click(toggle);
    expect(quote.querySelector('details')).toHaveAttribute('open');
    expect(bubble.querySelector('.chat-talk__head time')).toHaveTextContent(/\d\d:\d\d/);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows an undelivered request as a delivery issue rather than a reply', () => {
    const failed = chatPrompt('ta', 'Chat closed.', {
      sessionId: B, role: 'reply', messageId: sent.messageId, outcome: 'unread',
    }, 'Test review');
    inChatA(<EventBlockView event={failed} />, [failed]);
    expect(screen.getByTestId('chat-message')).toHaveTextContent('Not read');
    expect(screen.getByTestId('chat-message')).not.toHaveTextContent('Answer from');
  });

  it('comes in with the writer’s avatar and name, and its whole text in view', () => {
    inChatA(
      <EventBlockView
        event={chatPrompt('t', 'Which tests fail?', { sessionId: B, role: 'request', messageId: 'm-9' }, 'Test review')}
      />,
    );
    const bubble = screen.getByTestId('chat-message');
    expect(bubble).toHaveAttribute('data-direction', 'in');
    expect(bubble).toHaveTextContent('#Test review');
    expect(bubble).toHaveTextContent('Which tests fail?');
    expect(screen.queryByTestId('block-trigger')).toBeNull();
  });

  it('marks an answer to this chat’s message as an answer', () => {
    inChatA(
      <EventBlockView
        event={chatPrompt('t', 'Two fail.', { sessionId: B, role: 'reply', messageId: 'm-1', outcome: 'answered' }, 'Test review')}
      />,
    );
    expect(screen.getByTestId('chat-message')).toHaveTextContent('Answer from');
  });

  it('marks a step of a shared work as a step from the leading chat', () => {
    const step = chatPrompt('t', 'Your step', { sessionId: B, role: 'request', messageId: 'a-1' }, 'Release planning');
    inChatA(<EventBlockView event={{ ...step, origin: { ...(step as { origin: object }).origin, workId: 'w-1' } } as never} />);
    expect(screen.getByTestId('chat-message')).toHaveTextContent('Step from');
  });

  it('says where this chat’s answer goes back to', () => {
    const asked = chatPrompt('t2', 'Which tests fail?', { sessionId: B, role: 'request', messageId: 'm-9' }, 'Release planning');
    const reply = event('t2', { type: 'assistant_message', content: 'Two fail.', stopReason: 'end_turn' });
    inChatA(<AssistantMessageEntry text="Two fail." event={reply as never} />, [asked, reply]);
    const answer = screen.getByTestId('block-assistant');
    expect(answer.querySelector('blockquote')).toHaveTextContent('Which tests fail?');
    expect(answer).toHaveTextContent('Reply to #Release planning');
    expect(answer).toHaveTextContent('Two fail.');
  });
});
