/**
 * Chats of one workspace writing to each other, as colleagues do. The runner
 * of a chat sees only that chat, so its `message_chat` / `list_chats` tools
 * come here: the host checks the workspace again at every message (a chat may
 * have moved), queues the message in the other chat like a message from the
 * person, and when that chat's turn ends sends its final answer back by itself.
 * Chats are addressed by id; a name works only when one chat has it.
 */
import { randomUUID } from 'node:crypto';
import type { EnqueueTurnResult, QueuedTurn } from '@moxxy/desktop-ipc-contract';
import type { ChatsAnswer, ChatsListParams, ChatsMessageParams } from '@moxxy/runner';
import type { ChatOrigin, TriggerOrigin } from '@moxxy/sdk';
import type { WorkspaceRegistry } from '@moxxy/workspace-registry';
import type { TurnOutcome, TurnRequest } from '../turn-queue.js';

/** Messages between chats one message of the person may lead to. */
export const DEFAULT_MAX_CHAT_HOPS = 10;

/** What the messenger needs to know about a chat's live driver. */
export interface ChatDriverView {
  activeForegroundTurnId(): string | null;
  turnOrigin(turnId: string): TriggerOrigin | undefined;
  queuedTurns(): ReadonlyArray<QueuedTurn>;
  dropQueuedTurn(id: string): void;
  abortTurn(turnId: string): void;
}

export interface ChatMessengerDeps {
  readonly registry: Pick<WorkspaceRegistry, 'deskForSession'>;
  /** Queue a message in a chat, starting its runner when it has none. */
  readonly deliver: (sessionId: string, request: TurnRequest) => Promise<EnqueueTurnResult>;
  readonly driverOf: (sessionId: string) => ChatDriverView | undefined;
  readonly maxHops?: number;
  readonly onPending?: (fromId: string, messageIds: readonly string[]) => void;
}

export interface ChatEntry {
  readonly id: string;
  readonly name: string;
}

type Resolved = { readonly chat: ChatEntry } | { readonly refusal: string };

export class ChatMessenger {
  private readonly maxHops: number;
  private readonly live = new Map<string, { fromId: string; toId: string; deskId: string; conversationId: string }>();

  constructor(private readonly deps: ChatMessengerDeps) {
    this.maxHops = deps.maxHops ?? DEFAULT_MAX_CHAT_HOPS;
  }

  /** Only messages whose request or reply this host can still deliver. */
  pending(fromId: string): string[] {
    return [...this.live].filter(([, item]) => item.fromId === fromId).map(([id]) => id);
  }

  async endExchange(fromId: string, messageId: string): Promise<void> {
    const item = this.live.get(messageId);
    if (!item || item.fromId !== fromId) return;
    const desk = await this.deps.registry.deskForSession(fromId);
    if (desk?.id !== item.deskId) return;
    for (const [id, current] of this.live) {
      if (current.deskId !== desk.id || current.conversationId !== item.conversationId) continue;
      this.finish(id);
      for (const chatId of [current.fromId, current.toId]) {
        if (desk.sessions.some((s) => s.id === chatId)) cancelChatMessage(this.deps.driverOf(chatId), id);
      }
    }
  }

  private finish(messageId: string): void {
    const item = this.live.get(messageId);
    if (!item) return;
    this.live.delete(messageId);
    this.deps.onPending?.(item.fromId, this.pending(item.fromId));
  }

  async list(fromId: string, _request: ChatsListParams): Promise<ChatsAnswer> {
    const others = (await this.workspaceOf(fromId)).filter((c) => c.id !== fromId);
    if (others.length === 0) return { text: 'There are no other chats in this workspace.' };
    const lines = others.map((c) => `- ${c.name} (id ${c.id})${this.isBusy(c.id) ? ', working now' : ''}`);
    return { text: `Chats in this workspace you can write to with message_chat:\n${lines.join('\n')}` };
  }

  async message(fromId: string, request: ChatsMessageParams): Promise<ChatsAnswer> {
    const desk = await this.deps.registry.deskForSession(fromId);
    if (!desk) return { text: 'This chat is not in a workspace.' };
    const chats = desk.sessions;
    const from = chats.find((c) => c.id === fromId);
    if (!from) return { text: 'This chat is not in a workspace, so it cannot write to other chats.' };
    const resolved = resolveChat(chats, fromId, request.chat);
    if ('refusal' in resolved) return { text: resolved.refusal };
    const target = resolved.chat;

    const exchange = this.exchangeOf(fromId, request.turnId);
    if (!exchange) return { text: 'The person ended this exchange. Do not send further messages.' };
    if (exchange.hop > this.maxHops) {
      return {
        text:
          `This exchange between chats has reached its limit of ${this.maxHops} messages. ` +
          'Do not write to another chat now; answer the person with what you have.',
      };
    }

    const busy = this.isBusy(target.id);
    const message = { ...exchange, messageId: randomUUID() };
    const { messageId, conversationId } = message;
    this.live.set(messageId, { fromId, toId: target.id, deskId: desk.id, conversationId });
    this.deps.onPending?.(fromId, this.pending(fromId));
    const beforeStart = async () => {
      const current = await this.deps.registry.deskForSession(fromId);
      if (!this.live.has(messageId)) throw new Error('This exchange has ended.');
      if (current?.id !== desk.id || !current.sessions.some((s) => s.id === target.id)) {
        throw new Error('The chats are no longer in this workspace.');
      }
    };
    let result: EnqueueTurnResult;
    try {
      result = await this.deps.deliver(target.id, {
        beforeStart,
        prompt: request.message,
        origin: chatOrigin(from.name, { sessionId: fromId, role: 'request', ...message }),
        onSettled: (outcome) => {
          if (this.live.has(messageId)) {
            void this.sendBack(target, fromId, message, outcome, beforeStart).catch(() => this.finish(messageId));
          }
        },
      });
    } catch (error) {
      this.finish(messageId);
      throw error;
    }
    const queued = 'queuedId' in result || busy;
    const delivered = { messageId: message.messageId, chatId: target.id, chatName: target.name, queued };
    if (queued) {
      return {
        text:
          `Sent to #${target.name}. It is busy, so your message waits until it is free; ` +
          'its answer comes back to you as a new message. You can end your turn.',
        delivered,
      };
    }
    return {
      text: `Sent to #${target.name}. Its answer comes back to you as a new message, so you can end your turn.`,
      delivered,
    };
  }

  /** The other chat's final answer goes back to the chat that wrote, as a new message. */
  private async sendBack(
    target: ChatEntry,
    toId: string,
    message: Pick<ChatOrigin, 'conversationId' | 'hop' | 'messageId'>,
    outcome: TurnOutcome,
    beforeStart: () => Promise<void>,
  ): Promise<void> {
    await beforeStart();
    const current = (await this.workspaceOf(target.id)).find((c) => c.id === target.id) ?? target;
    const prompt =
      outcome.answer ??
      (outcome.error
        ? `#${current.name} could not answer: ${outcome.error}`
        : `#${current.name} ended its turn without an answer.`);
    await this.deps.deliver(toId, {
      beforeStart,
      prompt,
      origin: chatOrigin(current.name, {
        sessionId: target.id,
        role: 'reply',
        ...message,
        outcome: outcome.unread ? 'unread' : outcome.answer !== null ? 'answered' : 'no-answer',
      }),
      onSettled: () => this.finish(message.messageId),
    });
  }

  /** Where the sending turn sits in an exchange: the person's message starts one. */
  private exchangeOf(fromId: string, turnId: string): Pick<ChatOrigin, 'conversationId' | 'hop'> | null {
    const origin = this.deps.driverOf(fromId)?.turnOrigin(turnId);
    const previous = origin?.kind === 'chat' ? origin.chat : undefined;
    if (previous && !origin?.workId && !this.live.has(previous.messageId)) return null;
    return previous
      ? { conversationId: previous.conversationId, hop: previous.hop + 1 }
      : { conversationId: turnId, hop: 1 };
  }

  private isBusy(sessionId: string): boolean {
    return this.deps.driverOf(sessionId)?.activeForegroundTurnId() != null;
  }

  /** The chats of the workspace this chat belongs to now, read fresh. */
  private async workspaceOf(sessionId: string): Promise<ReadonlyArray<ChatEntry>> {
    const desk = await this.deps.registry.deskForSession(sessionId);
    return desk ? desk.sessions.map((s) => ({ id: s.id, name: s.name })) : [];
  }
}

export function cancelChatMessage(driver: ChatDriverView | undefined, messageId: string): void {
  if (!driver) return;
  for (const item of driver.queuedTurns()) if (item.from?.messageId === messageId) driver.dropQueuedTurn(item.id);
  const active = driver.activeForegroundTurnId();
  const origin = active ? driver.turnOrigin(active) : undefined;
  if (active && origin?.chat && origin.chat.messageId === messageId) driver.abortTurn(active);
}

function chatOrigin(name: string, chat: ChatOrigin): TriggerOrigin {
  return { kind: 'chat', name, chat };
}

/** Find the chat a tool call means: by id, or by a name only one chat has. */
export function resolveChat(chats: ReadonlyArray<ChatEntry>, fromId: string, ref: string): Resolved {
  const wanted = ref.trim().replace(/^#/, '');
  const byId = chats.find((c) => c.id === wanted);
  if (byId) {
    return byId.id === fromId ? { refusal: 'That is this chat. Write to another one.' } : { chat: byId };
  }
  const others = chats.filter((c) => c.id !== fromId);
  const named = others.filter((c) => c.name.trim().toLowerCase() === wanted.toLowerCase());
  if (named.length === 1 && named[0]) return { chat: named[0] };
  if (named.length > 1) {
    const list = named.map((c) => `- ${c.name} (id ${c.id})`).join('\n');
    return { refusal: `Several chats are named ${wanted}. Write again with the id of the one you mean:\n${list}` };
  }
  const list = others.map((c) => `- ${c.name} (id ${c.id})`).join('\n') || '(none)';
  return {
    refusal: `${wanted} is not a chat of this workspace, so nothing was sent. The chats you can write to:\n${list}`,
  };
}
