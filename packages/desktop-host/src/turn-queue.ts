import type { PromptAttachment, QueuedTurn } from '@moxxy/desktop-ipc-contract';
import type { UserPromptAttachment } from '@moxxy/sdk';

/** Everything needed to start a queued message as a turn later. */
export interface TurnRequest {
  readonly prompt: string;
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

  remove(id: string): void {
    const next = this.items.filter((item) => item.id !== id);
    if (next.length === this.items.length) return;
    this.items = next;
    this.emit();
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
      ...(request.attachments && request.attachments.length > 0 ? { attachments: request.attachments } : {}),
      ...(request.inlineAttachments && request.inlineAttachments.length > 0
        ? { inlineAttachments: request.inlineAttachments }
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
