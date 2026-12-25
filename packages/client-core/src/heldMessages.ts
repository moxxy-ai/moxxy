/**
 * Messages written while a chat is still starting. They wait in the chat's own
 * queue, which is held until whoever knows the chat is ready releases it. The
 * queue lives in the window: closing Moxxy drops what still waits, on purpose.
 */

import { useSyncExternalStore } from 'react';
import { api } from './transport.js';
import { chatStore } from './chatStore.js';
import { decodeError, toErrorMessage } from './errors.js';
import { drainQueue, isChatBusy, startTurn } from './turnQueue.js';

const releasing = new Map<string, Promise<void>>();

/**
 * Let the held messages of a chat that can now take a turn go out, one after
 * another. Calls that overlap share one release, and a chat that holds nothing
 * is left alone, so a message cannot go out twice.
 */
export function releaseHeldMessages(workspaceId: string): Promise<void> {
  const running = releasing.get(workspaceId);
  if (running) return running;
  const release = releaseOnce(workspaceId).finally(() => releasing.delete(workspaceId));
  releasing.set(workspaceId, release);
  return release;
}

async function releaseOnce(workspaceId: string): Promise<void> {
  if (!chatStore.isQueueHeld(workspaceId)) return;
  if (!(await noteRunningTurn(workspaceId))) return;
  // The queue stays held until the first message is taken, so one written
  // meanwhile lines up behind it instead of overtaking it.
  if (!isChatBusy(workspaceId) && !(await sendFirst(workspaceId))) return;
  chatStore.resumeQueue(workspaceId);
  if (!isChatBusy(workspaceId)) drainQueue(workspaceId);
}

/** The runner may already work for this chat (a schedule, another client). False when the chat cannot be asked. */
async function noteRunningTurn(workspaceId: string): Promise<boolean> {
  try {
    const { turnId } = await api().invoke('session.activeTurn', { workspaceId });
    if (turnId !== null) chatStore.dispatch(workspaceId, { type: 'send_started', turnId });
    return true;
  } catch {
    return false;
  }
}

/** False when the chat went away before it took the message: it waits again, first in line. */
async function sendFirst(workspaceId: string): Promise<boolean> {
  const first = chatStore.shiftQueue(workspaceId);
  if (!first) return true;
  try {
    await startTurn(workspaceId, first);
  } catch (e) {
    if (decodeError(e).code === 'not-connected') {
      chatStore.returnToQueue(workspaceId, first);
      return false;
    }
    chatStore.dispatch(workspaceId, { type: 'send_failed', message: toErrorMessage(e) });
  }
  return true;
}

/** The chats that hold messages back, in the order they began to. */
export function useChatsHoldingMessages(): ReadonlyArray<string> {
  return useSyncExternalStore(chatStore.subscribe, chatStore.heldQueues);
}

/** Whether this chat's queued messages wait for it to be ready. */
export function useHoldsMessages(workspaceId: string): boolean {
  return useSyncExternalStore(chatStore.subscribe, () => chatStore.isQueueHeld(workspaceId));
}
