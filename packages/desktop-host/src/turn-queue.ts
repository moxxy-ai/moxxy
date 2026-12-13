import type { PromptAttachment, QueuedTurn } from '@moxxy/desktop-ipc-contract';
import type { ChatContext, MentionedChat, TriggerOrigin, UserPromptAttachment } from '@moxxy/sdk';

/** How a turn ended, for whoever sent its message. */
export interface TurnOutcome {
  readonly turnId: string;
  readonly error: string | null;
  /** The agent's final answer in that turn, when it gave one. */
  readonly answer: string | null;
  /** True when the message never ran: it left the queue unread. */
  readonly unread?: boolean;
}

/** Everything needed to start a queued message as a turn later. */
export interface TurnRequest {
  readonly prompt: string;
  /** Check again just before the runner sees the message, even after a long queue. */
  readonly beforeStart?: () => Promise<void>;
  /** Where the message came from; absent when the person wrote it. */
  readonly origin?: TriggerOrigin;
  /** Chats of the workspace the person pointed to in it. */
  readonly chats?: ReadonlyArray<MentionedChat>;
  /** Parts of other chats the person took into it. */
  readonly contexts?: ReadonlyArray<ChatContext>;
  /** Told once the message's turn has ended (another chat waits for the answer). */
  readonly onSettled?: (outcome: TurnOutcome) => void;
  readonly model?: string;
  readonly contextWindow?: number;
  readonly attachments?: ReadonlyArray<PromptAttachment>;
  readonly inlineAttachments?: ReadonlyArray<UserPromptAttachment>;
}

export interface QueuedRequest {
  readonly id: string;
  readonly request: TurnRequest;
}

/**
 * One chat's waiting messages, oldest first. Kept in the host per chat (not
 * per driver), so a recreated driver finds the messages still waiting.
 */
export class TurnQueue {
  private items: QueuedRequest[] = [];
  private seq = 0;
  private readonly listeners = new Set<() => void>();

  add(request: TurnRequest): QueuedRequest {
    this.seq += 1;
    const item = { id: `q-${this.seq}`, request };
    this.items = [...this.items, item];
    this.emit();
    return item;
  }

  takeNext(): QueuedRequest | null {
    const [head, ...rest] = this.items;
    if (!head) return null;
    this.items = rest;
    this.emit();
    return head;
  }

  /** The person took a message out; whoever sent it hears it was not read. */
  remove(id: string): void {
    const dropped = this.items.find((item) => item.id === id);
    if (!dropped) return;
    this.items = this.items.filter((item) => item !== dropped);
    this.emit();
    settleUnread(dropped, 'the message was taken out of the queue before it was read');
  }

  /** Drop every waiting message (the chat is gone), telling each sender why. */
  clear(reason: string): void {
    const dropped = this.items;
    if (dropped.length === 0) return;
    this.items = [];
    this.emit();
    for (const item of dropped) settleUnread(item, reason);
  }

  moveToFront(id: string): void {
    const index = this.items.findIndex((item) => item.id === id);
    if (index <= 0) return;
    const chosen = this.items[index];
    if (!chosen) return;
    this.items = [chosen, ...this.items.slice(0, index), ...this.items.slice(index + 1)];
    this.emit();
  }

  list(): ReadonlyArray<QueuedRequest> {
    return this.items;
  }

  get size(): number {
    return this.items.length;
  }

  /** The queue as the window shows it. */
  snapshot(): ReadonlyArray<QueuedTurn> {
    return this.items.map(({ id, request }) => ({
      id,
      prompt: request.prompt,
      ...(request.origin?.workId ? { workId: request.origin.workId } : {}),
      ...(request.attachments && request.attachments.length > 0 ? { attachments: request.attachments } : {}),
      ...(request.inlineAttachments && request.inlineAttachments.length > 0
        ? { inlineAttachments: request.inlineAttachments }
        : {}),
      ...(request.origin?.kind === 'chat' && request.origin.chat
        ? {
            from: {
              chatId: request.origin.chat.sessionId,
              chatName: request.origin.name,
              messageId: request.origin.chat.messageId,
              role: request.origin.chat.role,
            },
          }
        : {}),
    }));
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }
}

function settleUnread(item: QueuedRequest, reason: string): void {
  item.request.onSettled?.({ turnId: item.id, error: reason, answer: null, unread: true });
}
