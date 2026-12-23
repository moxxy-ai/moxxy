import type { LiveTurnActivity, WorkNode } from '@moxxy/client-core';
import type { ConnectionPhase } from '@moxxy/desktop-ipc-contract';
import type { TurnActivityPhase } from '@moxxy/sdk';
import { buildCompactSummary, oneLine, truncate, type Block, type LiveToolCall, type ToolCallBlockData } from '@moxxy/chat-model';
import { contextualToolCaption, currentToolActivity } from './current-tool-activity';
import { statusOf } from './SkillGroupView';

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
  readonly label: string;
  readonly secondaryPhase: string | null;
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
  if (!lower) return 'Preparing tool…';
  if (lower === 'bash' || lower === 'shell' || lower === 'exec_command' || lower === 'terminal') {
    return 'Preparing command…';
  }
  if (lower === 'web_search' || lower === 'websearch') return 'Searching the web…';
  if (lower === 'web_fetch' || lower === 'webfetch') return 'Preparing web request…';
  if (lower === 'write') return 'Preparing Write…';
  if (lower === 'edit' || lower === 'multiedit' || lower === 'apply_patch' || lower === 'patch') {
    return 'Preparing Edit…';
  }
  if (lower === 'read') return 'Preparing Read…';
  if (lower === 'glob' || lower === 'grep') return 'Preparing search…';
  const cleaned = truncate(oneLine(leaf.replace(/[_-]+/g, ' ')), 48);
  return cleaned ? `Preparing ${cleaned}…` : 'Preparing tool…';
}

export function livePhaseCaption(phase: TurnActivityPhase, toolName?: string | null): string {
  switch (phase) {
    case 'connecting':
      return 'Waiting for model…';
    case 'thinking':
      return 'Thinking…';
    case 'preparing_tool':
      return toolName ? formatToolPreparation(toolName) : 'Preparing tool…';
    case 'searching':
      return 'Searching the web…';
    case 'writing':
      return 'Writing…';
    case 'waiting_approval':
      return 'Waiting for approval…';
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

/** A turn can interleave the agent's outer execute call, a browser action and a thought. */
export function workProgress(
  group: WorkNode,
  thinking: boolean,
  writing: boolean,
  opts: WorkProgressOptions = {},
): WorkProgressResult {
  let failed = 0;
  let working = false;
  let label = '';
  let pending = '';
  let fallback = group.awaitingFirstWords ? 'Getting started…' : 'Working…';
  if (thinking) fallback = 'Thinking…';

  function tool(call: ToolCallBlockData | LiveToolCall): void {
    const status = statusOf(call.outcome);
    if (status === 'error') {
      failed++;
      if (fallback === 'Getting started…') fallback = 'Working…';
      return;
    }
    if (!group.active) return;
    const running = status === 'running';
    if (running) working = true;
    const { name, input } = call.request;
    if (name === 'execute' || name === 'functions.exec') return;
    const caption = contextualToolCaption(name, input, !running);
    if (caption) label = caption;
    else if ('compact' in call) label = buildCompactSummary([call], running);
    else {
      const activity = currentToolActivity(name, input);
      label = running ? activity : `Last step · ${activity}`;
    }
    if (running) pending = label;
  }

  function block(step: Block): void {
    switch (step.kind) {
      case 'event':
        if (step.event.type === 'reasoning_message') fallback = 'Thinking…';
        if (step.event.type === 'assistant_message' && step.event.stopReason === 'tool_use') {
          const comment = oneLine(step.event.content).trim();
          if (comment) label = truncate(comment, 96);
        }
        break;
      case 'tool-call':
        tool(step);
        break;
      case 'live-tools':
      case 'step-list':
        step.calls.forEach(tool);
        break;
      case 'skill-scope':
        fallback = `Using skill ${step.skillEvent.name}`;
        step.children.forEach(block);
        break;
      case 'subagent-group':
        step.agents.forEach(block);
        break;
      case 'subagent':
        if (step.error) {
          failed++;
          break;
        }
        if (step.completedAtMs === null) working = true;
        label = step.completedAtMs === null ? 'Working with a helper…' : 'Helper finished';
        break;
    }
  }
  for (const node of group.nodes) {
    if (node.kind === 'thinking') fallback = 'Thinking…';
    else if (node.kind === 'tool-group') node.tools.forEach(tool);
    else if (node.kind === 'block') {
      if (group.comment && node.block.kind === 'event' && node.block.event.type === 'assistant_message') continue;
      block(node.block);
    }
  }

  const state = (caption: string, over: Partial<WorkProgressResult> = {}): WorkProgressResult => ({
    label: caption,
    secondaryPhase: null,
    failed,
    disconnected: false,
    quietExpected: working,
    ...over,
  });
  if (!group.active) return state(pending || (writing ? 'Writing…' : label || fallback));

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
  if (pending) return state(pending);
  if (writing && !opts.wordsPaused) return state(livePhaseCaption('writing'));
  if (livePhase === 'thinking' || livePhase === 'connecting') {
    return label
      ? state(label, { secondaryPhase: livePhase === 'thinking' ? 'Thinking' : 'Waiting for model' })
      : state(livePhaseCaption(livePhase));
  }
  if (livePhase) return state(livePhaseCaption(livePhase, opts.liveActivity?.toolName));
  return state(label || fallback);
}

/** The quiet right-hand live meta: elapsed time with an optional secondary phase, or a silence nothing explains. */
export function formatLiveWorkMeta(opts: {
  readonly startedAtMs: number;
  readonly lastActivityAtMs: number;
  readonly nowMs: number;
  readonly secondaryPhase: string | null;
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
    text: [opts.secondaryPhase, elapsedText].filter(Boolean).join(' · ') || null,
    silent: false,
    ...(quiet ? { title: `Last signal ${quiet} ago` } : {}),
  };
}
