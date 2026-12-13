import { useCallback } from 'react';
import { desksStore } from '@moxxy/client-core';

/** Brings another chat of the workspace on screen. */
export function useOpenChat(): (chatId: string) => void {
  return useCallback((chatId: string) => {
    void desksStore.setActiveSession(chatId).catch(() => undefined);
  }, []);
}
