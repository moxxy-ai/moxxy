import { useEffect, useSyncExternalStore } from 'react';
import { api, chatStore, useActiveWorkspaceId } from '@moxxy/client-core';
import type { WindowChats } from '@moxxy/desktop-ipc-contract';

/**
 * Tells the host which chat this window shows and which ones have messages waiting in
 * it. Only the window knows, and the host takes the processes of chats nobody uses.
 */
export function useReportChats(window: WindowChats['window']): void {
  const shown = useActiveWorkspaceId();
  // As text, so that only another set of chats is a change.
  const waiting = useSyncExternalStore(chatStore.subscribe, () => JSON.stringify(chatStore.waitingChats()));
  useEffect(() => {
    void api()
      .invoke('window.chats', { window, shown, waiting: JSON.parse(waiting) as string[] })
      .catch(() => undefined);
  }, [window, shown, waiting]);
}
