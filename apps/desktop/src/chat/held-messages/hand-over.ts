import { useEffect } from 'react';
import { api, chatStore, composerDraftStore } from '@moxxy/client-core';
import type { UnsentMessage } from '@moxxy/desktop-ipc-contract';
import { unsentDrafts } from '../composer/sessionDrafts';

/**
 * Each window has its own queue and its own fields, so what was not sent in the
 * Mini Chat would end with it. On closing it hands that over to the main window,
 * which goes on with it as if it had been written there.
 */
export function useHandOverOnClose(): void {
  useEffect(() => {
    const handOver = (): void => {
      const waiting: UnsentMessage[] = [];
      const written: UnsentMessage[] = [];
      for (const workspaceId of chatStore.waitingChats()) {
        // One that is being edited is not finished, so it goes on in the field.
        const edited = chatStore.getEdit(workspaceId)?.id;
        for (const { id, ...turn } of chatStore.takeQueue(workspaceId)) {
          (id === edited ? written : waiting).push({ workspaceId, ...turn });
        }
      }
      written.push(
        ...unsentDrafts(),
        // Given back to a chat whose field was not on screen since.
        ...composerDraftStore.takeAll().map(
          ([workspaceId, { text, attachments }]): UnsentMessage => ({
            workspaceId,
            prompt: text,
            ...(attachments.length > 0 ? { attachments } : {}),
          }),
        ),
      );
      if (waiting.length + written.length > 0) void api().invoke('chat.handOver', { waiting, written });
    };
    window.addEventListener('pagehide', handOver);
    return () => window.removeEventListener('pagehide', handOver);
  }, []);
}

/** The main window's side: what waited lines up behind what waits here, what was written goes to its chat's field. */
export function useTakeOver(): void {
  useEffect(
    () =>
      api().subscribe('chat.handedOver', ({ waiting, written }) => {
        for (const { workspaceId, prompt, attachments, inlineAttachments } of waiting) {
          // Held, so that it goes out the way every held message does: once its chat can take it.
          chatStore.holdQueue(workspaceId);
          chatStore.enqueue(workspaceId, prompt, attachments, inlineAttachments);
        }
        for (const { workspaceId, ...turn } of written) composerDraftStore.giveBack(workspaceId, [turn]);
      }),
    [],
  );
}
