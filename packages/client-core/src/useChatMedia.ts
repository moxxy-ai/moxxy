import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChatMediaItem } from '@moxxy/desktop-ipc-contract';
import { api } from './transport.js';
import { toErrorMessage } from './errors.js';

/** Events after which the library can hold something new. */
const CHANGING_EVENTS = new Set(['user_prompt', 'assistant_message', 'tool_result']);
/** An event is announced before the chat writes it down, with its pictures; this long after, it is in the log. */
export const CHAT_WRITTEN_AFTER_MS = 200;

export interface ChatMediaState {
  /** Newest first; empty until the chat's library is read. */
  readonly items: ReadonlyArray<ChatMediaItem>;
  readonly loading: boolean;
  readonly error: string | null;
  /** Read the library again: it changed in a way no event of the chat tells. */
  readonly reload: () => void;
}

/** Libraries as last read, by chat, the one read longest ago first: a pane opened again draws at once. */
const lastRead = new Map<string, ReadonlyArray<ChatMediaItem>>();
const MAX_KEPT_LIBRARIES = 10;

function keep(workspaceId: string, items: ReadonlyArray<ChatMediaItem>): void {
  lastRead.delete(workspaceId);
  lastRead.set(workspaceId, items);
  const [oldest] = lastRead.keys();
  if (lastRead.size > MAX_KEPT_LIBRARIES && oldest !== undefined) lastRead.delete(oldest);
}

/** Test seam: forget the libraries read so far. */
export function __forgetChatMedia(): void {
  lastRead.clear();
}

/**
 * One chat's photos, files and links, read from its whole log by the host. It
 * is read again when the chat records something that can add to it (a prompt,
 * an answer, a tool's result, a finished turn, a cleared chat); a burst of
 * those makes one more read. A library read before shows while it is read
 * again.
 */
export function useChatMedia(workspaceId: string | null): ChatMediaState {
  const [snapshot, setSnapshot] = useState<{
    readonly workspaceId: string | null;
    readonly items: ReadonlyArray<ChatMediaItem>;
    readonly error: string | null;
    readonly loaded: boolean;
  }>({ workspaceId: null, items: [], error: null, loaded: false });
  const readNow = useRef<() => void>(() => undefined);
  useEffect(() => {
    if (!workspaceId) return undefined;
    let live = true;
    let inFlight = false;
    let again = false;
    let due: ReturnType<typeof setTimeout> | undefined;
    const read = async (): Promise<void> => {
      if (inFlight) {
        again = true;
        return;
      }
      inFlight = true;
      try {
        do {
          again = false;
          try {
            const library = await api().invoke('chat.media', { workspaceId });
            if (!live) return;
            const items = library?.items ?? [];
            keep(workspaceId, items);
            setSnapshot({ workspaceId, items, error: null, loaded: true });
          } catch (e) {
            if (!live) return;
            setSnapshot((prev) => ({
              workspaceId,
              items: prev.workspaceId === workspaceId ? prev.items : (lastRead.get(workspaceId) ?? []),
              error: toErrorMessage(e),
              loaded: true,
            }));
          }
        } while (again && live);
      } finally {
        inFlight = false;
      }
    };
    const mine = (payload: { workspaceId: string }): boolean => payload.workspaceId === workspaceId;
    const offs = [
      api().subscribe('runner.event', (payload) => {
        if (!mine(payload) || !CHANGING_EVENTS.has(payload.event.type)) return;
        clearTimeout(due);
        due = setTimeout(() => void read(), CHAT_WRITTEN_AFTER_MS);
      }),
      api().subscribe('runner.turn.complete', (payload) => {
        if (mine(payload)) void read();
      }),
      api().subscribe('chat.cleared', (payload) => {
        if (!mine(payload)) return;
        lastRead.delete(workspaceId);
        setSnapshot({ workspaceId, items: [], error: null, loaded: false });
        void read();
      }),
    ];
    readNow.current = () => void read();
    void read();
    return () => {
      live = false;
      clearTimeout(due);
      readNow.current = () => undefined;
      offs.forEach((off) => off());
    };
  }, [workspaceId]);

  const reload = useCallback(() => readNow.current(), []);
  if (snapshot.workspaceId === workspaceId) {
    return { items: snapshot.items, loading: Boolean(workspaceId) && !snapshot.loaded, error: snapshot.error, reload };
  }
  const known = workspaceId ? lastRead.get(workspaceId) : undefined;
  return { items: known ?? [], loading: Boolean(workspaceId) && !known, error: null, reload };
}
