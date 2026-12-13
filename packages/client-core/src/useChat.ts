import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { chatContextsStore } from './chatContexts.js';
import { chatMentionsStore } from './chatMentions.js';
import { api, getTransportRevision, subscribeTransport } from './transport.js';
import type { MoxxyEvent, UserPromptAttachment } from '@moxxy/sdk';
import { chatStore, EMPTY_SNAPSHOT } from './chatStore.js';
import { createIpcPersistence } from './chatPersistence.js';
import { connectionStore } from './useConnection.js';
import { wireAskBridge } from './askStore.js';
import { toErrorMessage } from './errors.js';
import { desksStore } from './useDesks.js';
import type { Extension } from './chatModel.js';
import type { QueuedTurn } from '@moxxy/desktop-ipc-contract';

export type { Extension, RenderNode, FoldedBlock } from './chatModel.js';
export { buildRenderNodes, groupToolNodes } from './chatModel.js';

export interface UseChat {
  /** Committed runner events (reference-stable across streaming-only ticks). */
  readonly events: ReadonlyArray<MoxxyEvent>;
  /** Desktop-only timeline cards (slash-command results, notices). */
  readonly extensions: ReadonlyArray<Extension>;
  /** In-flight assistant text, rendered as a live preview at the tail. */
  readonly streamingText: string;
  readonly streamingCommentary?: boolean;
  /** In-flight reasoning/thinking text, rendered as a dim live preview. */
  readonly streamingReasoning: string;
  readonly sending: boolean;
  readonly activeTurnId: string | null;
  readonly error: string | null;
  readonly isEmpty: boolean;
  /** First on-open disk read is still loading; show a transcript spinner. */
  readonly loading: boolean;
  /** A manual compaction is in flight — composer is locked. */
  readonly compacting: boolean;
  readonly send: (
    prompt: string,
    attachments?: ReadonlyArray<{ path: string; name: string }>,
    inlineAttachments?: ReadonlyArray<UserPromptAttachment>,
  ) => Promise<void>;
  readonly abort: () => Promise<void>;
  readonly clear: () => void;
  /** More history exists on disk; call {@link loadOlder} to page it in. */
  readonly hasOlder: boolean;
  readonly oldestCursor: number | null;
  readonly loadingOlder: boolean;
  /** Fetch the page of events preceding the in-memory window (scroll-up). */
  readonly loadOlder: () => void;
}

/** Send a message to the chat. The host runs it now when the chat is free and
 *  otherwise queues it; it also starts every queued message when the chat
 *  frees up, so the window never starts one itself. The runner echoes the
 *  `user_prompt` back to every window, so nothing is added optimistically. */
async function sendToHost(
  workspaceId: string,
  prompt: string,
  attachments?: ReadonlyArray<{ path: string; name: string }>,
  inlineAttachments?: ReadonlyArray<UserPromptAttachment>,
): Promise<void> {
  const model = chatStore.getModel(workspaceId);
  const chats = chatMentionsStore.take(workspaceId, prompt);
  const contexts = chatContextsStore.take(workspaceId);
  try {
    const result = await api().invoke('session.enqueueTurn', {
      workspaceId,
      prompt,
      ...(model ? { model } : {}),
      ...(chats.length > 0 ? { chats } : {}),
      ...(contexts.length > 0 ? { contexts } : {}),
      ...(attachments && attachments.length > 0 ? { attachments } : {}),
      ...(inlineAttachments && inlineAttachments.length > 0 ? { inlineAttachments } : {}),
    });
    if ('turnId' in result) chatStore.dispatch(workspaceId, { type: 'send_started', turnId: result.turnId });
  } catch (e) {
    chatStore.dispatch(workspaceId, { type: 'send_failed', message: toErrorMessage(e) });
  }
}

/** Take one waiting message out of the chat's queue (shown gone at once). */
export function dropQueuedTurn(workspaceId: string, id: string): void {
  chatStore.dropFromQueue(workspaceId, id);
  void api().invoke('session.queue.remove', { workspaceId, id }).catch(() => undefined);
}

/** Move one waiting message to the front so it runs next (shown at once). */
export function sendQueuedTurnNext(workspaceId: string, id: string): void {
  chatStore.forceSendNext(workspaceId, id);
  void api().invoke('session.queue.sendNext', { workspaceId, id }).catch(() => undefined);
}

/** Sessions the desk registry auto-named — the ones whose sidebar title is
 *  derived from the first prompt (host-side, at desks.list time). */
const AUTO_SESSION_NAME = /^(?:Session \d+|New session)$/;
let titleRefreshTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * A `user_prompt` landing on a still-auto-named session means its derived
 * title (the prompt itself) just came into existence — refresh the desk
 * list so the sidebar picks it up live. Delayed past the runner's 250ms
 * meta-sidecar debounce, and at most one refresh in flight. Once a session
 * carries a derived (or user-set) name the auto-pattern no longer matches,
 * so steady-state chatter never re-triggers this.
 */
function scheduleSessionTitleRefresh(workspaceId: string): void {
  const stillAutoNamed = desksStore
    .getSnapshot()
    .desks.some((d) =>
      d.sessions.some((s) => s.id === workspaceId && AUTO_SESSION_NAME.test(s.name)),
    );
  if (!stillAutoNamed || titleRefreshTimer) return;
  titleRefreshTimer = setTimeout(() => {
    titleRefreshTimer = null;
    void desksStore.refresh();
  }, 1000);
}

/**
 * Bridge component — forwards `runner.event` / `runner.turn.complete`
 * and the host's queue from the main process into the workspace-keyed
 * {@link chatStore}, and rehydrates persisted transcripts on first mount.
 */
export function ChatStoreBridge(): null {
  const transportRevision = useSyncExternalStore(subscribeTransport, getTransportRevision);

  useEffect(() => {
    // Wire the runner-history backend (the renderer pages transcript history
    // from the runner's authoritative log).
    chatStore.setPersistence(createIpcPersistence());
    const offEvent = api().subscribe(
      'runner.event',
      ({ workspaceId, event }: { workspaceId: string; event: MoxxyEvent }) => {
        chatStore.dispatch(workspaceId, { type: 'event', event });
        if (event.type === 'user_prompt') scheduleSessionTitleRefresh(workspaceId);
      },
    );
    const offStarted = api().subscribe(
      'runner.turn.started',
      ({ workspaceId, turnId, visibility }) => {
        if (visibility === 'background') return;
        chatStore.dispatch(workspaceId, { type: 'send_started', turnId });
      },
    );
    const offComplete = api().subscribe(
      'runner.turn.complete',
      ({
        workspaceId,
        turnId,
        error,
      }: {
        workspaceId: string;
        turnId: string;
        error: string | null;
      }) => {
        // The host starts the next queued message itself.
        chatStore.dispatch(workspaceId, { type: 'turn_complete', turnId, error });
      },
    );
    const offQueue = api().subscribe(
      'session.queue.changed',
      ({ workspaceId, items }: { workspaceId: string; items: ReadonlyArray<QueuedTurn> }) => {
        chatStore.setQueue(workspaceId, items);
      },
    );
    const offModel = api().subscribe(
      'session.model.changed',
      ({ workspaceId, model, contextWindow }: {
        workspaceId: string;
        model: string | null;
        contextWindow?: number;
      }) => {
        chatStore.setModel(workspaceId, model, contextWindow ?? null);
      },
    );
    const offAutoApprove = api().subscribe(
      'session.autoApprove.changed',
      ({ workspaceId, enabled }: { workspaceId: string; enabled: boolean }) => {
        chatStore.setAutoApprove(workspaceId, enabled);
      },
    );
    const offChatCleared = api().subscribe(
      'chat.cleared',
      ({ workspaceId }: { workspaceId: string }) => {
        chatStore.clearLocal(workspaceId);
      },
    );
    const offAsk = wireAskBridge();
    return () => {
      offEvent();
      offStarted();
      offComplete();
      offQueue();
      offModel();
      offAutoApprove();
      offChatCleared();
      offAsk();
      // Cancel a pending title-refresh so it can't fire an IPC round-trip after
      // the bridge (and the view) has torn down.
      if (titleRefreshTimer) {
        clearTimeout(titleRefreshTimer);
        titleRefreshTimer = null;
      }
    };
  }, [transportRevision]);
  return null;
}

const EMPTY_QUEUE_SNAPSHOT: ReadonlyArray<QueuedTurn> = Object.freeze([]);

/** The messages waiting in a chat's queue (composer pending-sends preview).
 *  Read from the host when shown, then kept current by `session.queue.changed`. */
export function useQueuedTurns(workspaceId: string | null): ReadonlyArray<QueuedTurn> {
  useEffect(() => {
    if (!workspaceId) return;
    let cancelled = false;
    void api()
      .invoke('session.queue', { workspaceId })
      .then((items) => {
        if (!cancelled) chatStore.setQueue(workspaceId, items);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [workspaceId]);
  return useSyncExternalStore(chatStore.subscribe, () =>
    workspaceId ? chatStore.getQueue(workspaceId) : EMPTY_QUEUE_SNAPSHOT,
  );
}

/**
 * Per-workspace chat handle. Send/abort/clear are bound to the workspace
 * so the UI can target background workspaces too.
 */
export function useChat(workspaceId: string | null): UseChat {
  const snap = useSyncExternalStore(chatStore.subscribe, () =>
    workspaceId ? chatStore.getChat(workspaceId) : EMPTY_SNAPSHOT,
  );

  // Whether this workspace's runner has reached the `connected` phase. History
  // can load from the host's validated JSONL before this flips; the transition
  // is still important because it triggers a live-tail reconciliation.
  const runnerConnected = useSyncExternalStore(connectionStore.subscribe, () =>
    workspaceId ? connectionStore.get(workspaceId)?.phase.phase === 'connected' : false,
  );

  // Load the most-recent window immediately. A connected surface then reconciles
  // that cache-first page with the runner's live tail. This is required even
  // when the runner was already connected before this hook mounted: secondary
  // windows (Focus Mode) may have missed the ephemeral turn-start push while
  // they were closed, and only the live log can restore that active turn safely.
  // When disconnected we keep the cache-first page read-only — an old on-disk
  // log may end mid-turn after a crash and must not manufacture a stuck spinner.
  useEffect(() => {
    if (!workspaceId) return;
    let cancelled = false;
    void chatStore
      .loadInitial(workspaceId)
      .then(async () => {
        if (cancelled || !runnerConnected) return;
        const live = await api().invoke('session.activeTurn', { workspaceId });
        if (cancelled) return;
        await chatStore.refreshLatest(workspaceId, live.turnId);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [workspaceId, runnerConnected]);

  const loadOlder = useCallback((): void => {
    if (workspaceId) void chatStore.loadOlder(workspaceId);
  }, [workspaceId]);

  const send = useCallback(
    async (
      prompt: string,
      attachments?: ReadonlyArray<{ path: string; name: string }>,
      inlineAttachments?: ReadonlyArray<UserPromptAttachment>,
    ): Promise<void> => {
      if (!workspaceId) return;
      const trimmed = prompt.trim();
      if (
        !trimmed &&
        (!attachments || attachments.length === 0) &&
        (!inlineAttachments || inlineAttachments.length === 0)
      ) {
        return;
      }
      const cur = chatStore.getChat(workspaceId);
      // Locked while the runner is compacting — don't send or even queue.
      if (cur.compacting) return;
      await sendToHost(workspaceId, trimmed, attachments, inlineAttachments);
    },
    [workspaceId],
  );

  const abort = useCallback(async (): Promise<void> => {
    if (!workspaceId || !snap.activeTurnId) return;
    try {
      await api().invoke('session.abortTurn', { workspaceId, turnId: snap.activeTurnId });
    } catch {
      /* best-effort */
    }
  }, [workspaceId, snap.activeTurnId]);

  const clear = useCallback((): void => {
    if (!workspaceId) return;
    chatStore.clear(workspaceId);
  }, [workspaceId]);

  return {
    events: snap.events,
    extensions: snap.extensions,
    streamingText: snap.streamingText,
    streamingCommentary: snap.streamingCommentary,
    streamingReasoning: snap.streamingReasoning,
    sending: snap.sending,
    activeTurnId: snap.activeTurnId,
    error: snap.error,
    isEmpty: snap.isEmpty,
    loading: snap.loading,
    compacting: snap.compacting,
    send,
    abort,
    clear,
    hasOlder: snap.hasOlder,
    oldestCursor: snap.oldestCursor,
    loadingOlder: snap.loadingOlder,
    loadOlder,
  };
}

/** Snapshot of workspace ids that currently carry unread activity. */
export function useUnreadWorkspaces(): ReadonlyArray<string> {
  return useSyncExternalStore(chatStore.subscribe, () => chatStore.unreadWorkspaces());
}
