import { useEffect, useRef } from 'react';
import { api, CHAT_WRITTEN_AFTER_MS } from '@moxxy/client-core';
import type { Desk, IpcEvents } from '@moxxy/desktop-ipc-contract';
import { thumbnails } from './thumbnails';

/** The start belongs to the chat on the screen. */
const AFTER_START_MS = 10_000;
/** How often to look whether the chats have stopped working. */
const LOOK_AGAIN_MS = 5_000;
const RECENT_CHATS = 10;

/**
 * Keeps the Media gallery ready before it is opened: the small copies of a
 * chat's images are drawn when the chat is opened, soon after a new image
 * comes, and, once nothing works, for the chats used last.
 */
export function useThumbnailsAhead(desks: ReadonlyArray<Desk>, activeId: string | null): void {
  const working = useRef(new Set<string>());

  useEffect(() => {
    if (activeId) void prepareChat(activeId);
  }, [activeId]);

  useEffect(() => {
    const due = new Map<string, ReturnType<typeof setTimeout>>();
    /** A burst of screenshots asks once. */
    const soon = (workspaceId: string): void => {
      clearTimeout(due.get(workspaceId));
      const ask = (): void => {
        due.delete(workspaceId);
        void prepareChat(workspaceId);
      };
      due.set(workspaceId, setTimeout(ask, CHAT_WRITTEN_AFTER_MS));
    };
    const offs = [
      api().subscribe('runner.event', ({ workspaceId, event }) => {
        if (bringsPicture(event)) soon(workspaceId);
      }),
      api().subscribe('runner.turn.started', ({ turnId }) => void working.current.add(turnId)),
      api().subscribe('runner.turn.complete', ({ workspaceId, turnId }) => {
        working.current.delete(turnId);
        soon(workspaceId);
      }),
    ];
    return () => {
      offs.forEach((off) => off());
      due.forEach((timer) => clearTimeout(timer));
    };
  }, []);

  const now = useRef({ desks, activeId });
  now.current = { desks, activeId };
  const started = desks.length > 0;
  useEffect(() => {
    if (!started) return undefined;
    let live = true;
    const isBusy = (): boolean => working.current.size > 0;
    void (async () => {
      await wait(AFTER_START_MS);
      const recent = recentChats(now.current.desks).filter((id) => id !== now.current.activeId);
      for (const id of recent) {
        while (live && isBusy()) await wait(LOOK_AGAIN_MS);
        if (!live) return;
        await prepareChat(id);
      }
    })();
    return () => {
      live = false;
    };
  }, [started]);
}

/** Resolves when every image of the chat has its small copy. */
async function prepareChat(workspaceId: string): Promise<void> {
  const images = await api()
    .invoke('chat.mediaToDraw', { workspaceId })
    .catch(() => null);
  await thumbnails.prepare(workspaceId, images ?? []);
}

function bringsPicture(event: IpcEvents['runner.event']['event']): boolean {
  if (event.type === 'user_prompt') return (event.attachments ?? []).length > 0;
  return event.type === 'tool_result' && typeof event.output === 'object' && event.output !== null && 'mediaType' in event.output;
}

/** The chats used last, newest first, the one on the screen among them. */
function recentChats(desks: ReadonlyArray<Desk>): string[] {
  const used = desks.flatMap((desk) =>
    desk.sessions.flatMap(({ id, lastActivity }) => (lastActivity ? [{ id, at: Date.parse(lastActivity) }] : [])),
  );
  return used
    .sort((a, b) => b.at - a.at)
    .slice(0, RECENT_CHATS)
    .map(({ id }) => id);
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
