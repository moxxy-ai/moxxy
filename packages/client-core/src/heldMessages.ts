/**
 * Messages for a chat that cannot take them yet: it is still starting, or its
 * process went away. They wait in the chat's own queue, which is held until
 * whoever knows the chat is ready releases it. The queue lives in the window:
 * closing Moxxy drops what still waits, on purpose.
 */

import { useSyncExternalStore } from 'react';
import { api } from './transport.js';
import { chatStore } from './chatStore.js';
import { drainQueue, isChatBusy, sendTurn } from './turnQueue.js';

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

/** False when the chat did not take the message. */
async function sendFirst(workspaceId: string): Promise<boolean> {
  const first = chatStore.shiftQueue(workspaceId);
  return !first || (await sendTurn(workspaceId, first));
}

/** The chats that hold messages back, in the order they began to. */
export function useChatsHoldingMessages(): ReadonlyArray<string> {
  return useSyncExternalStore(chatStore.subscribe, chatStore.heldQueues);
}

/** Whether this chat's queued messages wait for it to be ready. */
export function useHoldsMessages(workspaceId: string): boolean {
  return useSyncExternalStore(chatStore.subscribe, () => chatStore.isQueueHeld(workspaceId));
}
