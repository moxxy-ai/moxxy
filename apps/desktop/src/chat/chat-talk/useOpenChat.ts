import { useCallback } from 'react';
import { closeSharedWorkView } from '../../shell/shared-work/shared-work-view';
import { requestSourceTurn } from './useSourceTurn';
import { desksStore } from '@moxxy/client-core';

/** Brings another chat of the workspace on screen. */
export function useOpenChat(): (chatId: string, turnId?: string) => void {
  return useCallback((chatId: string, turnId?: string) => {
    closeSharedWorkView();
    requestSourceTurn(chatId, turnId);
    void desksStore.setActiveSession(chatId).catch(() => requestSourceTurn(chatId));
  }, []);
}
