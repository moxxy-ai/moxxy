import { useEffect } from 'react';
import { releaseHeldMessages, useConnection } from '@moxxy/client-core';
import { useSessionInfoReady } from '../../app-session-readiness';
import { applyChatSettings } from './apply-chat-settings';

/** Releases a chat's held messages once it is connected and has told about
 *  itself. Every report of the connection is another try: the window can hear
 *  that a chat is connected before the main process hands it turns. */
export function useReleaseWhenReady(workspaceId: string): void {
  const { snapshot } = useConnection(workspaceId);
  const ready = useSessionInfoReady(workspaceId, snapshot?.phase);

  useEffect(() => {
    if (!ready) return undefined;
    let left = false;
    void applyChatSettings(workspaceId).then((applied) => {
      // Not applied, or the chat was lost meanwhile: the messages wait for the next report.
      if (applied && !left) void releaseHeldMessages(workspaceId);
    });
    return () => {
      left = true;
    };
  }, [workspaceId, ready, snapshot]);
}
