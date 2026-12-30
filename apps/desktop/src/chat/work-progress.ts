import type { LiveTurnActivity, WorkNode } from '@moxxy/client-core';
import type { ConnectionPhase } from '@moxxy/desktop-ipc-contract';
import type { TurnActivityPhase } from '@moxxy/sdk';
import { oneLine, truncate } from '@moxxy/chat-model';
import { workSteps, workTrail, type TrailLine } from './work-trail';

/** Stream silence threshold before surfacing a calm "No update for Xm" hint. */
export const SILENCE_NOTICE_MS = 60_000;

export interface WorkProgressOptions {
  readonly liveActivity?: LiveTurnActivity | null;
  readonly waitingForApproval?: boolean;
  readonly connectionPhase?: ConnectionPhase['phase'];
  /** The words streaming now stopped coming, though the turn still runs. */
  readonly wordsPaused?: boolean;
}

export interface WorkProgressResult {
  /** What happens now. */
  readonly label: string;
  /** What was done just before it, since the agent's last words. */
  readonly trail: ReadonlyArray<TrailLine>;
  readonly failed: number;
  readonly disconnected: boolean;
  /** A tool or a helper runs, or the person is asked, and no connection is lost: no signal for minutes is then nothing to point out. */
  readonly quietExpected: boolean;
}

export interface LiveWorkMeta {
  readonly text: string | null;
  readonly silent: boolean;
  readonly title?: string;
}

/** Format an elapsed duration cleanly (e.g. `14s`, `1m 24s`, `4m`, `1h 5m`). */
export function formatElapsed(ms: number): string | null {
  const seconds = Math.floor(ms / 1000);
  if (!Number.isFinite(seconds) || seconds < 1) return null;
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return seconds % 60 > 0 ? `${minutes}m ${seconds % 60}s` : `${minutes}m`;
  return minutes % 60 > 0 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${Math.floor(minutes / 60)}h`;
}

function formatSilenceDuration(ms: number): string {
  const minutes = Math.max(1, Math.floor(ms / 60_000));
  if (minutes < 60) return `${minutes}m`;
  return minutes % 60 > 0 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${Math.floor(minutes / 60)}h`;
}

function formatToolPreparation(toolName: string): string {
  const leaf = toolName.split('__').at(-1)?.trim() ?? '';
  const lower = leaf.toLowerCase();
  if (!lower) return 'Preparing the next step…';
  if (lower === 'bash' || lower === 'shell' || lower === 'exec_command' || lower === 'terminal') {
    return 'Preparing a command…';
  }
  if (lower === 'web_search' || lower === 'websearch') return 'Searching the web…';
  if (lower === 'web_fetch' || lower === 'webfetch') return 'Opening a web page…';
  if (lower === 'write') return 'Drafting a file…';
  if (lower === 'edit' || lower === 'multiedit' || lower === 'apply_patch' || lower === 'patch') {
    return 'Drafting an edit…';
  }
  if (lower === 'read') return 'Picking a file to read…';
  if (lower === 'glob' || lower === 'grep') return 'Preparing a search…';
  const cleaned = truncate(oneLine(leaf.replace(/[_-]+/g, ' ')), 48);
  return cleaned ? `Preparing ${cleaned}…` : 'Preparing the next step…';
}

export function livePhaseCaption(phase: TurnActivityPhase, toolName?: string | null): string {
  switch (phase) {
    case 'connecting':
      return 'Waiting for model…';
    case 'thinking':
      return 'Thinking…';
    case 'preparing_tool':
      return toolName ? formatToolPreparation(toolName) : 'Preparing the next step…';
    case 'searching':
      return 'Searching the web…';
    case 'writing':
      return 'Writing…';
    case 'waiting_approval':
      return 'Waiting for your answer…';
    case 'reconnecting':
      return 'No connection to the model. Retrying…';
    case 'retrying':
      return 'Model request failed. Retrying…';
  }
}

function connectionNotice(phase: ConnectionPhase['phase'] | undefined): string | null {
  switch (phase) {
    case 'reconnecting':
    case 'spawning':
    case 'attaching':
    case 'adopting':
      return 'Reconnecting…';
    case 'failed':
    case 'cli-missing':
    case 'protocol-incompatible':
      return 'Connection lost';
    default:
      return null;
  }
}

/** The live row in words: what happens now, and the steps finished just before it. */
export function workProgress(
  group: WorkNode,
  thinking: boolean,
  writing: boolean,
  opts: WorkProgressOptions = {},
): WorkProgressResult {
  const steps = workSteps(group.nodes);
  const state = (label: string, over: Partial<WorkProgressResult> = {}): WorkProgressResult => ({
    label,
    trail: group.active ? workTrail(steps.done) : [],
    failed: steps.failed,
    disconnected: false,
    quietExpected: steps.running,
    ...over,
  });
  const between = thinking || steps.thinking ? 'Thinking…' : steps.done.length > 0 || group.comment ? 'Working out the next step…' : group.awaitingFirstWords && steps.failed === 0 ? 'Getting started…' : 'Working…';
  if (!group.active) return state(steps.now ?? (writing ? 'Writing…' : between));

  const disconnectedLabel = connectionNotice(opts.connectionPhase);
  if (disconnectedLabel) return state(disconnectedLabel, { disconnected: true, quietExpected: false });

  const stated = opts.liveActivity?.phase ?? null;
  // Words that stopped coming are not being written: the model is waited for.
  const livePhase = opts.wordsPaused && (stated === null || stated === 'writing') ? 'connecting' : stated;
  if (opts.waitingForApproval || livePhase === 'waiting_approval') {
    return state(livePhaseCaption('waiting_approval'), { quietExpected: true });
  }
  if (livePhase === 'reconnecting' || livePhase === 'retrying') {
    return state(livePhaseCaption(livePhase), { disconnected: livePhase === 'reconnecting', quietExpected: false });
  }
  if (steps.now) return state(steps.now);
  if (writing && !opts.wordsPaused) return state(livePhaseCaption('writing'));
  return state(livePhase ? livePhaseCaption(livePhase, opts.liveActivity?.toolName) : between);
}

/** The quiet right-hand live meta: elapsed time, or a silence nothing explains. */
export function formatLiveWorkMeta(opts: {
  readonly startedAtMs: number;
  readonly lastActivityAtMs: number;
  readonly nowMs: number;
  readonly quietExpected: boolean;
  readonly disconnected: boolean;
}): LiveWorkMeta {
  const elapsedText = formatElapsed(Math.max(0, opts.nowMs - opts.startedAtMs));
  const silentMs = Math.max(0, opts.nowMs - opts.lastActivityAtMs);
  const quiet = silentMs >= SILENCE_NOTICE_MS ? formatSilenceDuration(silentMs) : null;
  if (quiet && !opts.quietExpected) {
    const title = opts.disconnected
      ? `Connection interrupted — no update for ${quiet}`
      : elapsedText
        ? `Still running — no new signal for ${quiet} (${elapsedText} elapsed)`
        : `Still running — no new signal for ${quiet}`;
    return { text: `No update for ${quiet}`, silent: true, title };
  }
  return {
    text: elapsedText,
    silent: false,
    ...(quiet ? { title: `Last signal ${quiet} ago` } : {}),
  };
}
