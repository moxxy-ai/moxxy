import type { SessionId, TurnId } from './ids.js';

/**
 * Ephemeral live phase of an in-flight turn. Carried beside the event log
 * (never persisted to session JSONL) so UIs can show concrete progress during
 * long thinking, tool-preparation, and search spans and distinguish active
 * model work from true stream silence.
 */
export type TurnActivityPhase =
  | 'connecting'
  | 'thinking'
  | 'preparing_tool'
  | 'searching'
  | 'writing'
  | 'waiting_approval';

/**
 * Progress or liveness signal emitted by a provider or runtime while a turn is
 * running. Omitting `phase` marks a pure heartbeat that refreshes liveness
 * without overwriting a more specific phase already shown by the UI.
 */
export interface TurnActivitySignal {
  readonly phase?: TurnActivityPhase;
  /** Tool name while preparing or awaiting approval (e.g. `Write`, `Bash`). */
  readonly toolName?: string;
  /** Short human-safe detail; never raw secrets, file bodies, or URL queries. */
  readonly detail?: string;
}

/** Wire-safe live activity frame for one turn (ephemeral, never logged). */
export interface TurnActivity extends TurnActivitySignal {
  readonly sessionId: SessionId;
  readonly turnId: TurnId;
  /** Epoch-ms timestamp when the runtime observed this signal. */
  readonly ts: number;
}

/** Minimum interval between identical repeat heartbeat frames on one turn. */
export const ACTIVITY_HEARTBEAT_INTERVAL_MS = 1_000;

export interface ActivityReporterOptions {
  readonly emit: (signal: TurnActivitySignal, ts: number) => void;
  readonly now?: () => number;
  readonly minIntervalMs?: number;
}

export interface ActivityReporter {
  report(signal: TurnActivitySignal): void;
  /** Clear deduplication state after a committed log event lands on this turn. */
  reset(): void;
}

/**
 * Coalesces noisy stream frames (e.g. dozens of empty `thinking_delta` or
 * `input_json_delta` chunks per second) into immediate phase/tool transitions
 * plus bounded liveness heartbeats.
 */
export function createActivityReporter(opts: ActivityReporterOptions): ActivityReporter {
  const now = opts.now ?? Date.now;
  const minIntervalMs = opts.minIntervalMs ?? ACTIVITY_HEARTBEAT_INTERVAL_MS;
  let lastKey: string | null = null;
  let lastTs = Number.NEGATIVE_INFINITY;

  return {
    report(signal: TurnActivitySignal): void {
      const ts = now();
      const key = `${signal.phase ?? ''}\0${signal.toolName ?? ''}\0${signal.detail ?? ''}`;
      if (key === lastKey && ts - lastTs < minIntervalMs) return;
      lastKey = key;
      lastTs = ts;
      opts.emit(signal, ts);
    },
    reset(): void {
      lastKey = null;
      lastTs = Number.NEGATIVE_INFINITY;
    },
  };
}
