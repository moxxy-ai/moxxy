import { useRef } from 'react';
import type { UserPromptAttachment } from '@moxxy/sdk';
import type { PromptField } from '../components/prompt/prompt-field.js';
import type { ImageAttachmentsHandle, PendingImages } from './use-image-attachments.js';
import type { QueuedMessage, TurnRunnerHandle } from './use-turn-runner.js';

export interface QueueEditOptions {
  readonly turn: Pick<TurnRunnerHandle, 'waiting' | 'editingRef' | 'edit'>;
  readonly field: PromptField;
  readonly images: Pick<ImageAttachmentsHandle, 'pendingOf' | 'swapPending'>;
  /** The images a text names, or why the model cannot take them. */
  readonly resolveImages: (text: string) => Promise<UserPromptAttachment[] | { error: string }>;
  readonly setNotice: (message: string | null) => void;
}

export interface QueueEditHandle {
  /** Open the first message that waits; in an edit, keep its words and open the next one. */
  readonly openNext: () => Promise<void>;
  /** Put the words in the message's place and end the edit. */
  readonly save: (text: string) => Promise<void>;
  /** End the edit and leave the message as it was. */
  readonly cancel: () => void;
}

/**
 * Editing a message that waits, in the message field. What was in the field is
 * put aside and comes back when the edit ends. The message keeps its place, and
 * the turn runner holds it until then.
 */
export function useQueueEdit(opts: QueueEditOptions): QueueEditHandle {
  const { turn, field, images } = opts;
  const draftRef = useRef<{ text: string; cursor: number; images: PendingImages } | null>(null);

  const write = (text: string, cursor = text.length): void =>
    field.dispatch({ type: 'set', buffer: text, cursor });

  /** False when the words cannot be sent as they are: the edit goes on. */
  const keep = async (message: QueuedMessage, text: string): Promise<boolean> => {
    opts.setNotice(null);
    if (!text || text === message.text) return true;
    const resolved = await opts.resolveImages(text);
    if (!Array.isArray(resolved)) {
      opts.setNotice(resolved.error);
      return false;
    }
    message.text = text;
    message.attachments = resolved;
    return true;
  };

  const end = (): void => {
    const draft = draftRef.current;
    draftRef.current = null;
    if (draft) {
      images.swapPending(draft.images);
      write(draft.text, draft.cursor);
    }
    turn.edit(null);
  };

  return {
    openNext: async () => {
      const editing = turn.editingRef.current;
      if (editing && turn.waiting().length < 2) return;
      if (editing && !(await keep(editing, field.get().buffer.trim()))) return;
      const waiting = turn.waiting();
      const next = waiting[((editing ? waiting.indexOf(editing) : -1) + 1) % waiting.length];
      if (!next) return;
      const before = images.swapPending(images.pendingOf(next));
      if (!editing) {
        const { buffer, cursor } = field.get();
        draftRef.current = { text: buffer, cursor, images: before };
      }
      write(next.text);
      turn.edit(next);
    },
    save: async (text) => {
      const editing = turn.editingRef.current;
      if (editing && !(await keep(editing, text))) write(text);
      else end();
    },
    cancel: end,
  };
}
