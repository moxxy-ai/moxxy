import { useCallback } from 'react';
import type { Desk, DeskSession } from '@moxxy/desktop-ipc-contract';
import { matchHashToken, routeToSession } from './crossChatRouting';

/**
 * The composer's send, with cross-chat routing: a `#` token in the draft that
 * names another session in the same desk sends the message to that session
 * instead of the current one. No token (or one that matches nothing) sends
 * normally.
 */
export function useCrossChatSend<TArgs extends unknown[]>(
  workspaceId: string,
  desks: ReadonlyArray<Desk>,
  send: (prompt: string, ...args: TArgs) => void,
): (prompt: string, ...args: TArgs) => void {
  return useCallback(
    (prompt: string, ...args: TArgs): void => {
      const sessions = desks.flatMap((d) => d.sessions);
      const target = matchHashToken(prompt, sessions, workspaceId);
      if (target !== null) {
        const sender = findSessionName(workspaceId, desks);
        void routeToSession(workspaceId, sender ?? workspaceId, target.sessionId, prompt);
        return;
      }
      send(prompt, ...args);
    },
    [workspaceId, desks, send],
  );
}

/** The current session's name, for attributing a routed message. */
function findSessionName(
  workspaceId: string,
  desks: ReadonlyArray<Desk>,
): string | null {
  for (const desk of desks) {
    for (const s of desk.sessions) {
      if (s.id === workspaceId) return s.name;
    }
  }
  return null;
}