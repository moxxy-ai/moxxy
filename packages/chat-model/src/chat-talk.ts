/**
 * Messages between the chats of one workspace, read from the event log the
 * same way on every surface. A chat's own message to another chat is its
 * `message_chat` call (the result carries a `chat-message` display); a message
 * from another chat, or its answer, is a user prompt whose origin is `chat`.
 * The status of a sent message joins three things: the answer in this chat
 * (which carries the message's id), the other chat's queue, and what the other
 * chat is doing now.
 */
import type { MoxxyEvent } from '@moxxy/sdk';
import {
  isChatMessageDisplay,
  isSharedWorkDisplay,
  type ChatMessageDisplay,
  type SharedWorkDisplay,
} from '@moxxy/sdk/tool-display';
import type { ToolCallBlockData } from './types.js';

/** Calls drawn as talk between chats (a sent message, a shared work), not as tool steps. */
const TALK_TOOLS = ['message_chat', 'share_work'];

/** A call drawn as talk between chats, also under the name an agent connection gives it (`mcp__moxxy__…`). */
export function isChatTalkCallName(name: string): boolean {
  return TALK_TOOLS.some((tool) => name === tool || name.endsWith(`__${tool}`));
}

/** The message a settled `message_chat` call sent; null while it runs or when nothing went out. */
export function chatMessageOfCall(call: Pick<ToolCallBlockData, 'outcome'>): ChatMessageDisplay | null {
  const display = displayOf(call);
  return isChatMessageDisplay(display) ? display : null;
}

/** The work a settled `share_work` call started; null while it runs or when nothing started. */
export function sharedWorkOfCall(call: Pick<ToolCallBlockData, 'outcome'>): SharedWorkDisplay | null {
  const display = displayOf(call);
  return isSharedWorkDisplay(display) ? display : null;
}

function displayOf(call: Pick<ToolCallBlockData, 'outcome'>): unknown {
  const outcome = call.outcome;
  if (outcome === null || outcome.type !== 'tool_result' || !outcome.ok) return undefined;
  return (outcome.output as { display?: unknown } | undefined)?.display;
}

/** A message another chat wrote to this one, or its answer to this chat's message. */
export interface IncomingChatMessage {
  readonly chatId: string;
  readonly chatName: string;
  readonly role: 'request' | 'reply';
  readonly messageId: string;
  readonly outcome?: 'answered' | 'no-answer' | 'unread';
  /** Set when the message is a step of a shared work: that work's id. */
  readonly workId?: string;
}

export function incomingChatMessage(event: MoxxyEvent): IncomingChatMessage | null {
  if (event.type !== 'user_prompt' || event.origin?.kind !== 'chat' || !event.origin.chat) return null;
  const { sessionId, role, messageId, outcome } = event.origin.chat;
  return {
    chatId: sessionId,
    chatName: event.origin.name,
    role,
    messageId,
    ...(outcome ? { outcome } : {}),
    ...(event.origin.workId ? { workId: event.origin.workId } : {}),
  };
}

export interface ChatReplyPreview {
  readonly role: IncomingChatMessage['role'];
  readonly chatName: string;
  readonly text: string;
}

export interface ChatExchangeIndex {
  readonly previews: ReadonlyMap<string, ChatReplyPreview>;
  readonly sentTurns: ReadonlySet<string>;
}

/** Match both sides from the loaded transcript alone. A name or row position is never an address. */
export function chatExchangeIndex(events: readonly MoxxyEvent[]): ChatExchangeIndex {
  const sent = new Map<string, ChatMessageDisplay>();
  const previews = new Map<string, ChatReplyPreview>();
  const sentTurns = new Set<string>();
  for (const event of events) {
    if (event.type === 'tool_result') {
      const message = chatMessageOfCall({ outcome: event });
      if (message) {
        sent.set(message.messageId, message);
        sentTurns.add(event.turnId);
      }
      continue;
    }
    if (event.type !== 'user_prompt') continue;
    const incoming = incomingChatMessage(event);
    if (!incoming || incoming.workId) continue;
    const { role, chatName, messageId, outcome } = incoming;
    if (role === 'request') {
      previews.set(event.turnId, { role, chatName, text: event.text });
    } else if (!outcome || outcome === 'answered') {
      const question = sent.get(messageId);
      if (question?.chatId === incoming.chatId) previews.set(event.turnId, { role, chatName, text: question.message });
    }
  }
  return { previews, sentTurns };
}

export type ChatMessageStatus =
  | { readonly kind: 'unconfirmed' }
  | { readonly kind: 'sent' }
  /** `position` counts from 1; null when the other chat's queue is out of sight. */
  | { readonly kind: 'queued'; readonly position: number | null }
  | { readonly kind: 'reading' }
  | { readonly kind: 'needs-you' }
  | { readonly kind: 'answered' }
  | { readonly kind: 'no-answer' }
  | { readonly kind: 'unread' };

/** What this window knows of the chat a message went to. */
export interface OtherChatState {
  readonly events: ReadonlyArray<MoxxyEvent>;
  readonly activeTurnId: string | null;
  readonly queue: ReadonlyArray<{ readonly from?: { readonly messageId: string } }>;
  /** True while that chat waits for the person (a permission or a question). */
  readonly asking: boolean;
}

export function chatMessageStatus(
  message: ChatMessageDisplay,
  ownEvents: ReadonlyArray<MoxxyEvent>,
  other: OtherChatState | null,
  pending?: boolean,
): ChatMessageStatus {
  const reply = ownEvents
    .map(incomingChatMessage)
    .find((m) => m?.role === 'reply' && m.messageId === message.messageId);
  if (reply) {
    if (reply.outcome === 'unread') return { kind: 'unread' };
    if (reply.outcome === 'no-answer') return { kind: 'no-answer' };
    return { kind: 'answered' };
  }
  if (pending === false) return { kind: 'unconfirmed' };
  if (other) {
    const waiting = other.queue.findIndex((item) => item.from?.messageId === message.messageId);
    if (waiting >= 0) return { kind: 'queued', position: waiting + 1 };
    const read = other.events.find((event) => {
      const incoming = incomingChatMessage(event);
      return incoming?.role === 'request' && incoming.messageId === message.messageId;
    });
    if (read) {
      return read.turnId === other.activeTurnId && other.asking ? { kind: 'needs-you' } : { kind: 'reading' };
    }
  }
  return message.delivery === 'queued' ? { kind: 'queued', position: null } : { kind: 'sent' };
}

export function chatMessageStatusText(status: ChatMessageStatus): string {
  switch (status.kind) {
    case 'unconfirmed':
      return 'Delivery unconfirmed';
    case 'sent':
      return 'Sent';
    case 'queued':
      return status.position === null ? 'Queued' : `Queued, ${ordinal(status.position)}`;
    case 'reading':
      return 'Reading…';
    case 'needs-you':
      return 'Needs you';
    case 'answered':
      return 'Answered';
    case 'no-answer':
      return 'Ended without an answer';
    case 'unread':
      return 'Not read';
  }
}

function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`;
}

/** The chat a turn's final answer goes back to: the one whose message started the turn. */
export function replyGoesBackTo(
  events: ReadonlyArray<MoxxyEvent>,
  turnId: string,
): { readonly chatId: string; readonly chatName: string } | null {
  const started = events.find((event) => event.type === 'user_prompt' && event.turnId === turnId);
  const incoming = started ? incomingChatMessage(started) : null;
  return incoming?.role === 'request' ? { chatId: incoming.chatId, chatName: incoming.chatName } : null;
}
