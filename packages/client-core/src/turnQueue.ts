/**
 * Sending a chat's turns: the one that goes out now and the queue behind it.
 * Shared by `useChat().send`, the bridge that drains the queue when a turn
 * ends, and the release of messages held while a chat was starting.
 */

import { api } from './transport.js';
import { chatStore, type TurnContent } from './chatStore.js';
import { composerDraftStore } from './composerDraftStore.js';
import { decodeError, toErrorMessage } from './errors.js';

/** Messages handed over whose turn has not shown them in the conversation yet, by turn id. */
const onTheWay = new Map<string, TurnContent>();

/** What is heard of turns while a message waits for the answer that names its
 *  own: that turn can be shown, or over, before the window knows its id. */
interface EarlyNews {
  readonly shown: Set<string>;
  /** The error of each turn that ended, null for one that ended well. */
  readonly ended: Map<string, string | null>;
}
const listening = new Set<EarlyNews>();

/** The runner works on a turn of this chat, so another one has to wait. */
export function isChatBusy(workspaceId: string): boolean {
  const chat = chatStore.getChat(workspaceId);
  return chat.activeTurnId !== null || chat.sending;
}

/** Fire a turn against the runner; rejects when it was not taken. The runner
 *  echoes a `user_prompt` event back to every window, so no optimistic
 *  transcript block is added here — the event log is the single source of
 *  truth. */
async function startTurn(workspaceId: string, turn: TurnContent): Promise<void> {
  const model = chatStore.getModel(workspaceId);
  const news: EarlyNews = { shown: new Set(), ended: new Map() };
  listening.add(news);
  try {
    const { turnId } = await api().invoke('session.runTurn', {
      workspaceId,
      prompt: turn.prompt,
      ...(model ? { model } : {}),
      ...(turn.attachments ? { attachments: turn.attachments } : {}),
      ...(turn.inlineAttachments ? { inlineAttachments: turn.inlineAttachments } : {}),
    });
    if (!news.shown.has(turnId)) onTheWay.set(turnId, turn);
    const error = news.ended.get(turnId);
    if (error === undefined) chatStore.dispatch(workspaceId, { type: 'send_started', turnId });
    else noteTurnEnd(workspaceId, turnId, error);
  } finally {
    listening.delete(news);
  }
}

/**
 * Send without queueing checks. False when the chat did not take the message,
 * which is never dropped: while the chat's process is gone it waits, first in
 * line, for the next one; refused for any other reason it goes back to the
 * field, with what waited behind it, because asking again by itself would only
 * be refused again.
 */
export async function sendTurn(workspaceId: string, turn: TurnContent): Promise<boolean> {
  try {
    await startTurn(workspaceId, turn);
    return true;
  } catch (e) {
    if (decodeError(e).code === 'not-connected') {
      chatStore.holdQueue(workspaceId);
      chatStore.returnToQueue(workspaceId, turn);
    } else {
      chatStore.dispatch(workspaceId, { type: 'send_failed', message: toErrorMessage(e) });
      giveBack(workspaceId, [turn]);
    }
    return false;
  }
}

/** The conversation shows the prompt of this turn, so its message arrived. */
export function noteTurnPrompt(turnId: string): void {
  onTheWay.delete(turnId);
  for (const news of listening) news.shown.add(turnId);
}

/** A turn that failed before the conversation showed its message gives the
 *  message back. It is not sent again by itself: the chat may have had it. */
export function noteTurnEnd(workspaceId: string, turnId: string, error: string | null): void {
  for (const news of listening) news.ended.set(turnId, error);
  const unheard = onTheWay.get(turnId);
  onTheWay.delete(turnId);
  if (unheard && error !== null) giveBack(workspaceId, [unheard]);
}

/** Put the messages that still wait back in the field: the conversation they were written for ends. */
export function giveBackWaiting(workspaceId: string): void {
  giveBack(workspaceId, []);
}

function giveBack(workspaceId: string, unsent: ReadonlyArray<TurnContent>): void {
  composerDraftStore.giveBack(workspaceId, [...unsent, ...chatStore.takeQueue(workspaceId)]);
}

/** Send the next queued turn of a chat. A held queue gives nothing away: only
 *  `releaseHeldMessages` starts it. */
export function drainQueue(workspaceId: string): void {
  if (chatStore.isQueueHeld(workspaceId)) return;
  const next = chatStore.shiftQueue(workspaceId);
  if (next) void sendTurn(workspaceId, next);
}

/** End the edit of a waiting message: `save` puts the words written in its place, `cancel` leaves it as it was. */
export function endQueuedEdit(workspaceId: string, outcome: 'save' | 'cancel'): void {
  moveOnAfter(workspaceId, () => chatStore.endEdit(workspaceId, outcome));
}

/** Take one waiting message out of a chat's queue, also one that is being edited. */
export function dropQueuedMessage(workspaceId: string, id: string): void {
  moveOnAfter(workspaceId, () => chatStore.dropFromQueue(workspaceId, id));
}

/** The queue stops at a message that is being edited when its turn comes. Nothing
 *  else starts it again, so whatever ends that edit does. */
function moveOnAfter(workspaceId: string, change: () => void): void {
  const waited = chatStore.waitsForEdit(workspaceId);
  change();
  if (waited && !chatStore.waitsForEdit(workspaceId) && !isChatBusy(workspaceId)) drainQueue(workspaceId);
}
