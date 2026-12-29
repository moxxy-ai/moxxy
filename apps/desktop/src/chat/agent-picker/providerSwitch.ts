import { useSyncExternalStore } from 'react';
import { api } from '@moxxy/client-core';

/**
 * The chats switching to another provider. An agent first has to say that it is
 * signed in, which can take up to 30 seconds, and the chat can be left and
 * opened again meanwhile, so this is kept outside the components.
 */

/** A switch answered sooner than this shows nothing, so a quick one never flashes. */
const SHOW_WAIT_AFTER_MS = 200;

interface ProviderSwitch {
  readonly provider: string;
  shown: boolean;
}

/** The last switch asked for in each chat that is still waited for. */
const waiting = new Map<string, ProviderSwitch>();
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Whether a switch asked for in this chat still waits for its provider. */
export function isSwitchingProvider(workspaceId: string): boolean {
  return waiting.has(workspaceId);
}

/** The provider this chat waits for, or null. */
export function useAwaitedProvider(workspaceId: string): string | null {
  return useSyncExternalStore(subscribe, () => {
    const current = waiting.get(workspaceId);
    return current?.shown ? current.provider : null;
  });
}

/**
 * Switch the chat to `provider`. False when another one was picked while this
 * waited, which leaves nothing to do or say; throws when it was refused.
 */
export async function switchProvider(workspaceId: string, provider: string): Promise<boolean> {
  const mine: ProviderSwitch = { provider, shown: false };
  const isLast = (): boolean => waiting.get(workspaceId) === mine;
  waiting.set(workspaceId, mine);
  notify();
  const timer = setTimeout(() => {
    mine.shown = true;
    notify();
  }, SHOW_WAIT_AFTER_MS);
  try {
    await api().invoke('session.setProvider', { workspaceId, provider });
    return isLast();
  } catch (error) {
    if (!isLast()) return false;
    throw error;
  } finally {
    clearTimeout(timer);
    if (isLast()) {
      waiting.delete(workspaceId);
      notify();
    }
  }
}
