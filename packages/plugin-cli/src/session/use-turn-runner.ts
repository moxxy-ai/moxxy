import { useRef, useState } from 'react';
import type React from 'react';
import type { ClientSession as Session, UserPromptAttachment } from '@moxxy/sdk';
import type { EventStreamHandle } from './use-event-stream.js';

export interface QueuedMessage {
  text: string;
  attachments: UserPromptAttachment[];
}

export interface TurnRunnerOptions {
  session: Session;
  /** Resolved model id at turn-start time (override > prop > default). */
  resolveModel: () => string | undefined;
  stream: EventStreamHandle;
  /** Optional notice sink — used to warn the user when a large queue drain is
   *  split across turns rather than merged into one oversized prompt. */
  onNotice?: (msg: string) => void;
  /**
   * Fired once per turn that completes WITHOUT being aborted — the seam where
   * the final assistant reply is known (mirrors the telegram/discord
   * turn-runners' `onFinalReply`, but TUI-side). Powers auto-speak: the handler
   * reads the final reply from `session.log` and speaks it. Best-effort — a
   * throwing handler never breaks the turn lifecycle.
   */
  onTurnComplete?: () => void;
}

/** Cap how many queued messages merge into one follow-up turn, and the joined
 *  character length, so a flood of queued (or large) messages can't be
 *  concatenated into a single prompt that blows past the model context window
 *  in one shot. The remainder stays queued and drains on the next turn. */
const MAX_DRAIN_MESSAGES = 50;
const MAX_DRAIN_CHARS = 200_000;

export interface TurnRunnerHandle {
  busy: boolean;
  busyRef: React.MutableRefObject<boolean>;
  busyStartedAt: number | null;
  setBusy: React.Dispatch<React.SetStateAction<boolean>>;
  setBusyStartedAt: React.Dispatch<React.SetStateAction<number | null>>;
  queueRef: React.MutableRefObject<QueuedMessage[]>;
  queueCount: number;
  setQueueCount: React.Dispatch<React.SetStateAction<number>>;
  turnControllerRef: React.MutableRefObject<AbortController | null>;
  runTurnWith: (text: string, attachments: UserPromptAttachment[]) => Promise<void>;
  /** Single-slot "next-up" message. When set, drain logic runs it ALONE
   *  before merging the rest of the queue. Surfaced as state so the UI
   *  can render it distinctly. */
  priorityMessage: QueuedMessage | null;
  /** Pop the head of the queue and mark it as the priority next-turn.
   *  A message that is already next stays it. Returns whether one is next. */
  forceSendFirst: () => boolean;
  /** Remove the first message that waits, the one that is next included.
   *  Returns whether there was one. */
  dropFirst: () => boolean;
  /** Remove every message that waits. Returns how many there were. */
  dropAll: () => number;
  /** Every message that waits, in the order it will be sent. */
  waiting: () => ReadonlyArray<QueuedMessage>;
  /** The waiting message that is being edited. Neither it nor any behind it is
   *  sent until the edit ends or moves on. */
  editing: QueuedMessage | null;
  editingRef: React.MutableRefObject<QueuedMessage | null>;
  /** Start an edit, move it to another message, or end it with null. What was
   *  held by it and is ready goes out at once. */
  edit: (message: QueuedMessage | null) => void;
}

export function useTurnRunner(opts: TurnRunnerOptions): TurnRunnerHandle {
  const [busy, setBusy] = useState(false);
  // Wall-clock start of the active turn (epoch ms). Powers the spinner +
  // elapsed-time readout in the status bar. `null` between turns.
  const [busyStartedAt, setBusyStartedAt] = useState<number | null>(null);
  const queueRef = useRef<QueuedMessage[]>([]);
  const [queueCount, setQueueCount] = useState(0);
  // Single "send this next, alone" slot. Held in state (not just a ref)
  // so the QueueView re-renders when the user force-sends. Mirrored into a
  // ref so the (unmemoized) runTurnWith drain block reads the LATEST value
  // rather than the value captured by the closure that started the in-flight
  // turn — otherwise a mid-turn force-send is stranded (it was already
  // shifted out of queueRef, so the stale `priorityMessage===null` branch
  // never runs it). Mirrors the busy/busyRef pattern.
  const [priorityMessage, setPriorityMessage] = useState<QueuedMessage | null>(null);
  const priorityRef = useRef<QueuedMessage | null>(null);
  const setPriority = (value: QueuedMessage | null): void => {
    priorityRef.current = value;
    setPriorityMessage(value);
  };
  // Mirrored into a ref for the same reason: the drain reads the latest value.
  const [editing, setEditing] = useState<QueuedMessage | null>(null);
  const editingRef = useRef<QueuedMessage | null>(null);
  const busyRef = useRef(false);
  // Per-turn abort controller. Esc while busy aborts THIS turn without
  // poisoning the session's own controller, so the next prompt still
  // runs normally.
  const turnControllerRef = useRef<AbortController | null>(null);

  const runTurnWith = async (text: string, attachments: UserPromptAttachment[]): Promise<void> => {
    setBusy(true);
    busyRef.current = true;
    setBusyStartedAt(Date.now());
    opts.stream.cancelStreamFlush();
    opts.stream.streamingBufferRef.current = '';
    opts.stream.setStreamingDelta('');
    const effectiveModel = opts.resolveModel();
    // Fresh controller per turn so Esc cancels just this turn, not the
    // session.
    const controller = new AbortController();
    turnControllerRef.current = controller;
    try {
      for await (const _event of opts.session.runTurn(text, {
        ...(effectiveModel ? { model: effectiveModel } : {}),
        signal: controller.signal,
        ...(attachments.length > 0 ? { attachments } : {}),
      })) {
        void _event;
      }
      // Turn finished without an abort/throw: fire the completion seam (the
      // final assistant reply is now in session.log). Isolated in its own
      // try/catch so an auto-speak failure can never break the turn — and
      // skipped on abort so an interrupted turn is never spoken.
      if (!controller.signal.aborted) {
        try {
          opts.onTurnComplete?.();
        } catch {
          /* read-aloud is best-effort; never surface into the turn */
        }
      }
    } catch (err) {
      // surfaced via error events; nothing extra to do
      void err;
    } finally {
      turnControllerRef.current = null;
      setBusy(false);
      busyRef.current = false;
      setBusyStartedAt(null);
      await sendWaiting();
    }
  };

  // Drain order:
  //   1. Priority slot (force-sent) runs ALONE so the user can land
  //      a single targeted follow-up without it merging with whatever
  //      else they typed.
  //   2. Remaining queue concatenates into one follow-up turn — the
  //      model sees accumulated input as one coherent prompt rather
  //      than N micro-turns.
  // Either stops at the message that is being edited.
  const sendWaiting = async (): Promise<void> => {
    const held = editingRef.current;
    if (priorityRef.current) {
      const p = priorityRef.current;
      if (p === held) return;
      setPriority(null);
      await runTurnWith(p.text, p.attachments);
      return;
    }
    // Take a bounded batch: at most MAX_DRAIN_MESSAGES messages and
    // MAX_DRAIN_CHARS of joined text, leaving the rest queued for the next
    // drain (which auto-runs because the queue stays non-empty). Always
    // take at least one message so the queue can't stall.
    const batch: QueuedMessage[] = [];
    let chars = 0;
    while (queueRef.current.length > 0 && batch.length < MAX_DRAIN_MESSAGES) {
      const next = queueRef.current[0]!;
      if (next === held) break;
      const projected = chars + next.text.length;
      if (batch.length > 0 && projected > MAX_DRAIN_CHARS) break;
      batch.push(queueRef.current.shift()!);
      chars = projected;
    }
    if (batch.length === 0) return;
    const remaining = queueRef.current.length;
    setQueueCount(remaining);
    if (remaining > 0 && queueRef.current[0] !== held) {
      opts.onNotice?.(
        `queued input is large — sending ${batch.length} message${batch.length === 1 ? '' : 's'} now, ${remaining} will follow`,
      );
    }
    const joinedText = batch.map((b) => b.text).join('\n\n');
    const joinedAtts = batch.flatMap((b) => b.attachments);
    await runTurnWith(joinedText, joinedAtts);
  };

  const waiting = (): ReadonlyArray<QueuedMessage> =>
    priorityRef.current ? [priorityRef.current, ...queueRef.current] : queueRef.current;

  const edit = (message: QueuedMessage | null): void => {
    editingRef.current = message;
    setEditing(message);
    if (!busyRef.current) void sendWaiting();
  };

  const forceSendFirst = (): boolean => {
    if (priorityRef.current) return true;
    if (queueRef.current.length === 0) return false;
    const first = queueRef.current.shift()!;
    setQueueCount(queueRef.current.length);
    setPriority(first);
    return true;
  };

  const dropFirst = (): boolean => {
    if (priorityRef.current) {
      setPriority(null);
      return true;
    }
    if (queueRef.current.length === 0) return false;
    queueRef.current.shift();
    setQueueCount(queueRef.current.length);
    return true;
  };

  const dropAll = (): number => {
    const dropped = waiting().length;
    setPriority(null);
    queueRef.current = [];
    setQueueCount(0);
    return dropped;
  };

  return {
    busy,
    busyRef,
    busyStartedAt,
    setBusy,
    setBusyStartedAt,
    queueRef,
    queueCount,
    setQueueCount,
    turnControllerRef,
    runTurnWith,
    priorityMessage,
    forceSendFirst,
    dropFirst,
    dropAll,
    waiting,
    editing,
    editingRef,
    edit,
  };
}
