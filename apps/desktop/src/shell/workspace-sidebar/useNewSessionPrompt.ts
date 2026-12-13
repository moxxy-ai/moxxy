import { useCallback, useRef } from 'react';
import { useDesks } from '@moxxy/client-core';
import { closeNewSessionPrompt, useNewSessionPromptDeskId } from './new-session-prompt';

export interface NewSessionPrompt {
  /** The workspace the dialog is open for; null when it is closed. */
  readonly deskId: string | null;
  readonly cancel: () => void;
  /** Creates one session with the name and opens it. */
  readonly confirm: (name: string) => Promise<void>;
}

export function useNewSessionPrompt(): NewSessionPrompt {
  const desks = useDesks();
  const deskId = useNewSessionPromptDeskId();
  // A second Enter while the first create is in flight must not add a twin.
  const creating = useRef(false);

  const confirm = useCallback(
    async (name: string): Promise<void> => {
      const trimmed = name.trim();
      if (!deskId || !trimmed || creating.current) return;
      creating.current = true;
      closeNewSessionPrompt();
      try {
        const session = await desks.createSession(deskId, trimmed);
        if (session) await desks.setActiveSession(session.id);
      } finally {
        creating.current = false;
      }
    },
    [deskId, desks],
  );

  return { deskId, cancel: closeNewSessionPrompt, confirm };
}
