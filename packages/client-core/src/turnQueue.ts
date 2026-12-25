/**
 * Sending a chat's turns: the one that goes out now and the queue behind it.
 * Shared by `useChat().send`, the bridge that drains the queue when a turn
 * ends, and the release of messages held while a chat was starting.
 */

import type { UserPromptAttachment } from '@moxxy/sdk';
import { api } from './transport.js';
import { chatStore, type QueuedTurn } from './chatStore.js';
import { toErrorMessage } from './errors.js';

/** What a turn carries, whether it was queued or not. */
export type TurnContent = Omit<QueuedTurn, 'id'>;

/** The runner works on a turn of this chat, so another one has to wait. */
export function isChatBusy(workspaceId: string): boolean {
  const chat = chatStore.getChat(workspaceId);
  return chat.activeTurnId !== null || chat.sending;
}

export function turnContent(
  prompt: string,
  attachments?: ReadonlyArray<{ path: string; name: string }>,
  inlineAttachments?: ReadonlyArray<UserPromptAttachment>,
): TurnContent {
  return {
    prompt,
    ...(attachments && attachments.length > 0 ? { attachments } : {}),
    ...(inlineAttachments && inlineAttachments.length > 0 ? { inlineAttachments } : {}),
  };
}

/** Nothing to send: no words and no files. */
export function isEmptyTurn(turn: TurnContent): boolean {
  return !turn.prompt && !turn.attachments && !turn.inlineAttachments;
}

/** Fire a turn against the runner; rejects when it was not taken. The runner
 *  echoes a `user_prompt` event back to every window, so no optimistic
 *  transcript block is added here — the event log is the single source of
 *  truth. */
export async function startTurn(workspaceId: string, turn: TurnContent): Promise<void> {
  const model = chatStore.getModel(workspaceId);
  const { turnId } = await api().invoke('session.runTurn', {
    workspaceId,
    prompt: turn.prompt,
    ...(model ? { model } : {}),
    ...(turn.attachments ? { attachments: turn.attachments } : {}),
    ...(turn.inlineAttachments ? { inlineAttachments: turn.inlineAttachments } : {}),
  });
  chatStore.dispatch(workspaceId, { type: 'send_started', turnId });
}

/** Send without queueing checks; a failure is said in the chat. */
export async function sendTurn(workspaceId: string, turn: TurnContent): Promise<void> {
  try {
    await startTurn(workspaceId, turn);
  } catch (e) {
    chatStore.dispatch(workspaceId, { type: 'send_failed', message: toErrorMessage(e) });
    // A failed send produces NO turn_complete, so the queue drainer would never
    // fire — keep the queue moving by sending the next item now. Otherwise every
    // remaining queued message strands behind the failure with no retry.
    drainQueue(workspaceId);
  }
}

/** Send the next queued turn of a chat. A held queue gives nothing away: only
 *  `releaseHeldMessages` starts it. */
export function drainQueue(workspaceId: string): void {
  if (chatStore.isQueueHeld(workspaceId)) return;
  const next = chatStore.shiftQueue(workspaceId);
  if (next) void sendTurn(workspaceId, next);
}
