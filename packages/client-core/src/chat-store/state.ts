/**
 * Per-workspace chat state: the public {@link ChatSnapshot} view handed to
 * the renderer, the internal {@link Slot} the store mutates, their empty
 * defaults, and the pure snapshot builder.
 *
 * Each workspace owns a {@link ChatRuntime} — an append-only `ChunkedBlockLog`
 * of committed runner events plus the in-flight streaming text — wrapped in a
 * {@link Slot} that also tracks the queued turns, pagination cursor, loading
 * flags, token usage, and the compaction lock.
 *
 * A cached {@link ChatSnapshot} keeps `useSyncExternalStore` happy: it is
 * rebuilt only when `rev` changes, and its `events` array reference is
 * preserved across streaming-only ticks so the transcript never re-folds
 * while a chunk is arriving.
 */

import type { MoxxyEvent, UserPromptAttachment } from '@moxxy/sdk';
import { createRuntime, type ChatRuntime, type Extension, type LiveTurnActivity } from '../chatModel.js';
import { EMPTY_USAGE, type UsageSnapshot } from './usage.js';

/** What a turn carries, whether it was queued or not. */
export interface TurnContent {
  readonly prompt: string;
  readonly attachments?: ReadonlyArray<{ path: string; name: string }>;
  readonly inlineAttachments?: ReadonlyArray<UserPromptAttachment>;
}

/** One queued turn — the user hit Enter while a previous turn was in
 *  flight. Drained automatically when the active turn completes. */
export interface QueuedTurn extends TurnContent {
  readonly id: string;
}

/** A queued turn open for editing, as written so far. The queue keeps the turn
 *  as it was until the edit is saved. */
export interface QueuedEdit extends QueuedTurn {
  /** Its time to be sent came during the edit, so the queue waits for the edit to end. */
  readonly due: boolean;
}

export function turnContent(
  prompt: string,
  attachments?: ReadonlyArray<{ path: string; name: string }>,
  inlineAttachments?: ReadonlyArray<UserPromptAttachment>,
): TurnContent {
  return {
    prompt,
    ...(attachments && attachments.length > 0 ? { attachments } : {}),
    ...(inlineAttachments && inlineAttachments.length > 0 ? { inlineAttachments } : {}),
  };
}

/** Nothing to send: no words and no files. */
export function isEmptyTurn(turn: TurnContent): boolean {
  return !turn.prompt && !turn.attachments && !turn.inlineAttachments;
}

/** The queue with an edited turn in its place, or as it was when nothing is left of that turn. */
export function withEdit(
  queue: ReadonlyArray<QueuedTurn>,
  { id, prompt, attachments, inlineAttachments }: QueuedEdit,
): ReadonlyArray<QueuedTurn> {
  const turn = turnContent(prompt.trim(), attachments, inlineAttachments);
  return isEmptyTurn(turn) ? queue : queue.map((queued) => (queued.id === id ? { ...turn, id } : queued));
}

/** Immutable view handed to the renderer. `events` is reference-stable
 *  across chunk-only changes so `Transcript`'s fold memo holds. */
export interface ChatSnapshot {
  readonly rev: number;
  readonly eventsVersion: number;
  readonly events: ReadonlyArray<MoxxyEvent>;
  readonly extensions: ReadonlyArray<Extension>;
  readonly streamingText: string;
  readonly streamingCommentary?: boolean;
  /** Live reasoning/thinking preview for the active turn (empty when none). */
  readonly streamingReasoning: string;
  /** Ephemeral live progress and heartbeat timestamps for the active turn. */
  readonly liveActivity: LiveTurnActivity | null;
  readonly sending: boolean;
  readonly activeTurnId: string | null;
  readonly error: string | null;
  readonly isEmpty: boolean;
  /** More history exists on disk, fetchable via {@link ChatStore.loadOlder}. */
  readonly hasOlder: boolean;
  readonly oldestCursor: number | null;
  readonly loadingOlder: boolean;
  /** First on-open disk read is still in flight and nothing has rendered
   *  yet — the transcript shows an initial-loading spinner. */
  readonly loading: boolean;
  /** A manual compaction is in flight — lock the composer so the user can't
   *  send (or queue) while the runner is summarizing the context. */
  readonly compacting: boolean;
}

export interface Slot {
  readonly rt: ChatRuntime;
  snap: ChatSnapshot | null;
  model: string | null;
  modelContextWindow: number | null;
  lastSeenRev: number;
  queue: ReadonlyArray<QueuedTurn>;
  edit: QueuedEdit | null;
  /** Monotonic per-slot counter for queued-turn ids. NOT derived from
   *  `queue.length`/`rev` (both can repeat after a shift), so ids never
   *  collide — `dropFromQueue` and React keys stay unambiguous. */
  queueSeq: number;
  /** Runner `seq` cursor for the next-older page, or null at the start of
   *  history. */
  oldestCursor: number | null;
  hasOlder: boolean;
  /** Whether the initial window has been loaded from disk. */
  loaded: boolean;
  /** True while the first on-open disk read is in flight (drives the
   *  transcript's initial-loading spinner). */
  loadingInitial: boolean;
  loadingOlder: boolean;
  /** Token accounting folded from provider_response events (context meter). */
  usage: UsageSnapshot;
  /** Manual compaction in flight (composer lock). */
  compacting: boolean;
  /** Bumped whenever local history is reset so in-flight page loads are ignored. */
  resetEpoch: number;
}

export const EMPTY_QUEUE: ReadonlyArray<QueuedTurn> = Object.freeze([]);
const EMPTY_EVENTS: ReadonlyArray<MoxxyEvent> = Object.freeze([]);
const EMPTY_EXTENSIONS: ReadonlyArray<Extension> = Object.freeze([]);

export const EMPTY_SNAPSHOT: ChatSnapshot = Object.freeze({
  rev: 0,
  eventsVersion: 0,
  events: EMPTY_EVENTS,
  extensions: EMPTY_EXTENSIONS,
  streamingText: '',
  streamingReasoning: '',
  liveActivity: null,
  sending: false,
  activeTurnId: null,
  error: null,
  isEmpty: true,
  hasOlder: false,
  oldestCursor: null,
  loadingOlder: false,
  loading: false,
  compacting: false,
});

export const INITIAL_LOADING_SNAPSHOT: ChatSnapshot = Object.freeze({
  ...EMPTY_SNAPSHOT,
  loading: true,
});

/** A fresh, empty {@link Slot} for a newly-seen workspace. */
export function createSlot(): Slot {
  return {
    rt: createRuntime(),
    snap: null,
    model: null,
    modelContextWindow: null,
    lastSeenRev: 0,
    queue: EMPTY_QUEUE,
    edit: null,
    queueSeq: 0,
    oldestCursor: null,
    hasOlder: false,
    loaded: false,
    loadingInitial: false,
    loadingOlder: false,
    usage: EMPTY_USAGE,
    compacting: false,
    resetEpoch: 0,
  };
}

/**
 * Rebuild (and cache) a slot's renderer snapshot. Reuses the cached snapshot
 * across reads with the same revision, log and pagination state, and preserves the `events` array
 * reference across streaming-only ticks (when `log.version` is unchanged) so
 * the transcript never re-folds while a chunk is arriving.
 */
export function buildSnapshot(slot: Slot): ChatSnapshot {
  const { rt } = slot;
  if (slot.snap && slot.snap.rev === rt.rev && slot.snap.eventsVersion === rt.log.version
      && slot.snap.hasOlder === slot.hasOlder && slot.snap.loadingOlder === slot.loadingOlder
      && slot.snap.oldestCursor === slot.oldestCursor) {
    return slot.snap;
  }
  const eventsChanged = !slot.snap || slot.snap.eventsVersion !== rt.log.version;
  const events = eventsChanged || !slot.snap ? rt.log.toArray() : slot.snap.events;
  slot.snap = {
    rev: rt.rev,
    eventsVersion: rt.log.version,
    events,
    extensions: rt.extensions,
    streamingText: rt.streamingText,
    streamingCommentary: rt.streamingCommentary,
    streamingReasoning: rt.streamingReasoning,
    liveActivity: rt.liveActivity,
    sending: rt.sending,
    activeTurnId: rt.activeTurnId,
    error: rt.error,
    isEmpty: events.length === 0 && rt.extensions.length === 0 && rt.streamingText === '',
    hasOlder: slot.hasOlder,
    oldestCursor: slot.oldestCursor,
    loadingOlder: slot.loadingOlder,
    // Only "loading" while the first read is in flight AND nothing has
    // rendered yet — a turn that raced ahead of the load shows the
    // transcript, not the spinner.
    loading:
      slot.loadingInitial &&
      events.length === 0 &&
      rt.extensions.length === 0 &&
      rt.streamingText === '',
    compacting: slot.compacting,
  };
  return slot.snap;
}
