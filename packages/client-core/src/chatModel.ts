/**
 * Desktop chat model. Replaces the old flat-Block reducer with the
 * shared @moxxy/chat-model fold: the store keeps an append-only log of
 * the *committed* runner events, the in-flight assistant text lives in a
 * separate `streamingText` string (so a streaming chunk is O(1) and
 * never re-folds the log), and the render tree is derived by
 * `pairToolEvents` over a window of events — exactly how the TUI's
 * ChatView separates settled events from the live preview.
 *
 * Desktop-only timeline cards that are NOT runner events (slash-command
 * result cards, local notices) live in a small `extensions` array,
 * anchored by the event count at insertion so they render in order.
 * They are ephemeral — not part of the persisted event log.
 *
 * Kept React-free so the runtime can be driven directly by tests.
 */

import type { AssistantMessageEvent, MoxxyEvent, ReasoningMessageEvent, TurnActivity, TurnActivityPhase } from '@moxxy/sdk';
import { accountLimitOfEvent } from '@moxxy/sdk/agent-account-limit';
import { isAgentNoReplyEvent } from '@moxxy/sdk/agent-no-reply';
import { agentSessionReplacedNotice } from '@moxxy/sdk/agent-session-replaced';
import { QUESTION_PLUGIN_ID } from '@moxxy/sdk/questions';
import {
  ChunkedBlockLog,
  FILE_DIFF_TOOL_NAMES,
  isAgentWorkEvent,
  newBlockId,
  pairToolEvents,
  questionAnswerOf,
  type Block as FoldedBlock,
  type CompactToolMap,
  type IncrementalFold,
  type ToolCallBlockData,
} from '@moxxy/chat-model';

export type { FoldedBlock };

/** Slash-command result card or a locally-generated notice — desktop UI
 *  that has no corresponding runner event. `afterCount` anchors it after
 *  the Nth committed event so it renders in chronological order. */
export type Extension =
  | {
      readonly kind: 'action_result';
      readonly id: string;
      readonly afterCount: number;
      readonly commandName: string;
      readonly argsLine: string;
      readonly tone: 'info' | 'error' | 'notice';
      readonly text: string;
    }
  | {
      readonly kind: 'notice';
      readonly id: string;
      readonly afterCount: number;
      readonly tone: 'info' | 'error';
      readonly text: string;
    };

/** One node of the rendered transcript: a folded chat-model block, a desktop
 *  extension card, or a run of ≥2 consecutive standalone tool calls collapsed
 *  into one group (see {@link groupToolNodes}). */
export type RenderNode =
  | { readonly kind: 'block'; readonly block: FoldedBlock }
  | { readonly kind: 'ext'; readonly ext: Extension }
  | { readonly kind: 'tool-group'; readonly id: string; readonly tools: ReadonlyArray<ToolCallBlockData> }
  | { readonly kind: 'thinking'; readonly id: string; readonly events: ReadonlyArray<ReasoningMessageEvent> }
  | WorkNode;

/**
 * What an agent did on its way to an answer in one turn (thoughts,
 * tool runs, the comments in between), folded into one row: see `groupWorkNodes`.
 */
export interface WorkNode {
  readonly kind: 'work';
  /** A lone finished step can supply its own compact view while the disclosure is closed. */
  readonly compactStep?: RenderNode;
  /** Only the trailing work row of the turn receiving events. */
  readonly active?: true;
  /** This live section starts at the prompt and has no agent words yet. */
  readonly awaitingFirstWords?: true;
  /** Progress to show above this section until its answer arrives. All updates remain in nodes. */
  readonly comment?: AssistantMessageEvent;
  /** Identifies a replacement even while the new comment is still streaming. */
  readonly previousCommentId?: string;
  readonly id: string;
  readonly nodes: ReadonlyArray<RenderNode>;
  /** Tool calls, thoughts and comments the group holds. */
  readonly steps: number;
  /** From the turn's message (or the first step), to whatever came after the last step. */
  readonly startedAtMs: number | null;
  readonly endedAtMs: number | null;
}

function reasoningOf(node: RenderNode): ReasoningMessageEvent | null {
  if (node.kind !== 'block' || node.block.kind !== 'event') return null;
  return node.block.event.type === 'reasoning_message' ? node.block.event : null;
}

/**
 * Fold runs of ≥2 consecutive "Thinking" blocks into one `thinking` node: an
 * agent that thinks between every step would otherwise stack a row per
 * thought. Anything else, a tool included, breaks the run.
 */
export function groupThinkingNodes(nodes: ReadonlyArray<RenderNode>): RenderNode[] {
  const out: RenderNode[] = [];
  let run: RenderNode[] = [];
  const flush = (): void => {
    const first = run[0];
    if (first && run.length >= 2 && first.kind === 'block') {
      out.push({ kind: 'thinking', id: `thinking:${first.block.id}`, events: run.flatMap((node) => reasoningOf(node) ?? []) });
    } else {
      out.push(...run);
    }
    run = [];
  };
  for (const node of nodes) {
    if (reasoningOf(node)) {
      run.push(node);
    } else {
      flush();
      out.push(node);
    }
  }
  flush();
  return out;
}

function eventOf(node: RenderNode): MoxxyEvent | null {
  return node.kind === 'block' && node.block.kind === 'event' ? node.block.event : null;
}

/** A row that is part of an agent's work; anything else (errors, Stopped, notices, cards) stays in view. */
function isWorkStep(node: RenderNode): boolean {
  if (node.kind === 'thinking') return true;
  if (node.kind === 'tool-group') return !node.tools.some((tool) => questionAnswerOf(tool.outcome));
  if (node.kind !== 'block') return false;
  const block = node.block;
  if (block.kind === 'tool-call') return !questionAnswerOf(block.outcome);
  if (block.kind === 'event') return block.event.type === 'assistant_message' || block.event.type === 'reasoning_message';
  return block.kind === 'live-tools' || block.kind === 'skill-scope' || block.kind === 'subagent' || block.kind === 'subagent-group';
}

function stepsIn(node: RenderNode): number {
  if (node.kind === 'tool-group') return node.tools.length;
  if (node.kind === 'thinking') return node.events.length;
  if (node.kind === 'block' && node.block.kind === 'live-tools') return node.block.calls.length;
  if (node.kind === 'block' && node.block.kind === 'subagent-group') return node.block.agents.length;
  return 1;
}

function startOf(node: RenderNode): number | null {
  const ts = (() => {
    if (node.kind === 'tool-group') return node.tools[0]?.request.ts;
    if (node.kind === 'thinking') return node.events[0]?.ts;
    if (node.kind !== 'block') return undefined;
    const block = node.block;
    if (block.kind === 'event') return block.event.ts;
    if (block.kind === 'tool-call') return block.request.ts;
    if (block.kind === 'live-tools') return block.calls[0]?.request.ts;
    if (block.kind === 'skill-scope') return block.skillEvent.ts;
    if (block.kind === 'subagent') return block.startedAtMs;
    if (block.kind === 'subagent-group') return block.agents[0]?.startedAtMs;
    return undefined;
  })();
  return typeof ts === 'number' && Number.isFinite(ts) ? ts : null;
}

/** The latest moment a row records: its start, or the last result it got. */
function endOf(node: RenderNode): number | null {
  const calls =
    node.kind === 'tool-group' ? node.tools
    : node.kind === 'block' && node.block.kind === 'tool-call' ? [node.block]
    : node.kind === 'block' && node.block.kind === 'live-tools' ? node.block.calls
    : [];
  const ends = calls.flatMap((call) => (call.outcome && call.outcome.type !== 'denied' ? [call.outcome.ts] : []));
  if (node.kind === 'thinking') ends.push(...node.events.map((event) => event.ts));
  const start = startOf(node);
  if (start !== null) ends.push(start);
  const finite = ends.filter((ts) => Number.isFinite(ts));
  return finite.length > 0 ? Math.max(...finite) : null;
}

function startOfNextOrLastStep(next: RenderNode | undefined, run: ReadonlyArray<RenderNode>): number | null {
  const nextStart = next ? startOf(next) : null;
  if (nextStart !== null) return nextStart;
  return run.reduce<number | null>((latest, node) => {
    const end = endOf(node);
    return end === null ? latest : Math.max(end, latest ?? end);
  }, null);
}

export interface WorkGroupOptions {
  /** Keep the keyed work row around a lone finished step so its open details stay mounted. */
  readonly wrapSingleSteps?: boolean;
  /** The last turn is still receiving events. */
  readonly running?: boolean;
  /** The visible history can start partway through an older turn. */
  readonly hasOlder?: boolean;
  /** A row the surface draws as more than a step, such as a plan card: never folded. */
  readonly keep?: (node: RenderNode) => boolean;
}

/**
 * Fold what an agent does in each turn before its answer into one
 * `work` row, so a long piece of work reads as "worked 4m · 12 steps" over the
 * answer instead of a screen of comments, thoughts and tool runs.
 *
 * A turn runs from one person's (or agent-started) message to the next. Its
 * last message stays in view as the answer; errors, Stopped, notices, answered
 * questions, step lists and whatever `keep` names stay in view too, so the
 * work folds in runs between them, in order. A finished single step keeps its own row. A live run gets a
 * disclosure from its first step so it can grow in place, and what the agent writes during a live turn
 * stays in view above the steps of its current section.
 */
export function groupWorkNodes(nodes: ReadonlyArray<RenderNode>, options: WorkGroupOptions = {}): RenderNode[] {
  const keep = options.keep ?? (() => false);
  const prompts = nodes.flatMap((node, at) => (eventOf(node)?.type === 'user_prompt' ? [at] : []));
  // The first loaded page may begin inside a turn, even when later prompts are already visible.
  if (nodes.length > 0 && prompts[0] !== 0 && (options.hasOlder || (options.running && prompts.length === 0))) {
    prompts.unshift(0);
  }
  const out: RenderNode[] = [...nodes.slice(0, prompts[0] ?? nodes.length)];
  prompts.forEach((from, index) => {
    const to = prompts[index + 1] ?? nodes.length;
    const turn = nodes.slice(from, to);
    const running = index === prompts.length - 1 && options.running;
    const heading = nodes[from];
    if (!heading) return;
    const answerAt = running ? turn.length - 1 : turn.findLastIndex((node) => eventOf(node)?.type === 'assistant_message' && !keep(node));
    const answerNode = turn[answerAt];
    const finalEvent = answerNode && eventOf(answerNode);
    const completedAnswer = !running && finalEvent?.type === 'assistant_message' &&
      finalEvent.stopReason !== 'tool_use' && finalEvent.content.trim().length > 0;
    const hasPrompt = eventOf(heading)?.type === 'user_prompt';
    const turnStart = startOf(heading);
    let sectionStart = hasPrompt ? heading : undefined;
    let run: RenderNode[] = [];
    let comment: AssistantMessageEvent | undefined;
    let previousCommentId: string | undefined;
    const flush = (next: RenderNode | undefined, hasVisibleAnswer = false): void => {
      const first = run[0];
      const active = running && next === undefined;
      const afterPrompt = hasPrompt && sectionStart === heading;
      const partialHead = options.hasOlder && !hasPrompt && out.length === 0;
      const compactStep = !active && !comment && !partialHead && run.length === 1 && options.wrapSingleSteps ? first : undefined;
      if (comment || compactStep || (first && (run.length >= 2 || partialHead)) || (active && (first || afterPrompt))) {
        const lastTime = active ? null : startOfNextOrLastStep(next, run);
        out.push({
          kind: 'work',
          id: afterPrompt ? `work:turn:${keyOfNode(heading)}`
            : sectionStart ? `work:after:${keyOfNode(sectionStart)}` : `work:${firstStepId(first ?? heading)}`,
          ...(comment && !completedAnswer && !hasVisibleAnswer ? { comment, previousCommentId } : {}),
          ...(active && afterPrompt && !comment ? { awaitingFirstWords: true as const } : {}),
          ...(active ? { active: true as const } : {}),
          ...(compactStep ? { compactStep } : {}),
          nodes: run,
          steps: run.reduce((sum, node) => sum + stepsIn(node), 0),
          startedAtMs: afterPrompt ? turnStart : startOf(first ?? heading),
          endedAtMs: lastTime,
        });
      } else {
        out.push(...run);
      }
      run = [];
      comment = undefined;
      previousCommentId = undefined;
    };
    turn.forEach((node, at) => {
      if (at === 0 && hasPrompt) {
        out.push(heading);
        return;
      }
      const event = eventOf(node);
      const answer = at === answerAt && event?.type === 'assistant_message' && event.stopReason !== 'tool_use';
      if (!answer && isWorkStep(node) && !keep(node)) {
        if (event?.type === 'assistant_message' && event.stopReason === 'tool_use') {
          previousCommentId = comment?.id;
          comment = event;
        }
        run.push(node);
      } else {
        flush(node, answer && !keep(node) && event.content.trimStart().length > 0);
        out.push(node);
        sectionStart = node;
      }
    });
    flush(undefined);
  });
  return out;
}

/** Grouping adjacent thoughts or calls changes their container, but the first step stays the same. */
function firstStepId(node: RenderNode): string {
  if (node.kind === 'tool-group') return node.tools[0]?.id ?? node.id;
  if (node.kind === 'thinking') return node.events[0]?.id ?? node.id;
  return keyOfNode(node);
}

/** The id a row is known by, stable while the row stays the same. */
export function keyOfNode(node: RenderNode): string {
  if (node.kind === 'ext') return node.ext.id;
  if (node.kind === 'block') return node.block.id;
  return node.id;
}

/**
 * Collapse runs of ≥2 consecutive top-level `tool-call` nodes into a single
 * `tool-group` node so a burst of back-to-back Writes/fetches reads as one
 * collapsible "Tools (N)" block instead of N stacked rows. A lone tool keeps
 * its own top-level block; anything non-tool (assistant text, a skill scope,
 * an extension) breaks the run.
 */
export function groupToolNodes(nodes: ReadonlyArray<RenderNode>): RenderNode[] {
  const out: RenderNode[] = [];
  let run: ToolCallBlockData[] = [];
  const flush = (): void => {
    const first = run[0];
    if (first) {
      if (run.length >= 2) {
        out.push({ kind: 'tool-group', id: `toolgroup:${first.id}`, tools: run });
      } else {
        out.push({ kind: 'block', block: first });
      }
    }
    run = [];
  };
  for (const n of nodes) {
    // File edits (Write/Edit) render as their own diff card — never folded
    // into a "Tools · N" group — so the diff preview stays visible inline.
    if (
      n.kind === 'block' &&
      n.block.kind === 'tool-call' &&
      !FILE_DIFF_TOOL_NAMES.has(n.block.request.name)
    ) {
      run.push(n.block);
    } else {
      flush();
      out.push(n);
    }
  }
  flush();
  return out;
}

export type ChatAction =
  | { type: 'event'; event: MoxxyEvent }
  | { type: 'turn_activity'; activity: TurnActivity }
  | { type: 'send_started'; turnId: string; ts?: number }
  | { type: 'send_failed'; message: string }
  | { type: 'turn_reconciled_idle' }
  | { type: 'turn_complete'; turnId: string; error: string | null }
  | {
      type: 'action_result';
      commandName: string;
      argsLine: string;
      tone: 'info' | 'error' | 'notice';
      text: string;
    }
  | { type: 'dismiss_block'; blockId: string }
  | { type: 'clear' };

/** Ephemeral live progress and liveness timestamps for the currently running turn. */
export interface LiveTurnActivity {
  readonly turnId: string;
  readonly phase: TurnActivityPhase | null;
  readonly toolName: string | null;
  readonly detail: string | null;
  readonly startedAtMs: number;
  readonly lastActivityAtMs: number;
}

/**
 * Runner event types the chat surface renders. Everything else
 * (provider_request/response, mode_iteration, compaction, elision,
 * plugin_registered, …) is bookkeeping noise that would otherwise fold
 * into stray EventBlocks. `assistant_chunk` is handled separately (it
 * drives the live preview), so it is deliberately absent here.
 */
const RENDERED_EVENT_TYPES: ReadonlySet<MoxxyEvent['type']> = new Set([
  'user_prompt',
  'assistant_message',
  'tool_call_requested',
  'tool_result',
  'tool_call_approved',
  'tool_call_denied',
  'skill_invoked',
  'error',
  'abort',
  // Finalized per-call reasoning summary — committed + rendered as a collapsible
  // "Thinking" block. `reasoning_chunk` (the live delta) is handled separately.
  'reasoning_message',
]);

const TOOL_STEP_EVENTS = new Set<MoxxyEvent['type']>(['tool_call_requested', 'tool_call_approved', 'tool_call_denied', 'tool_result']);

const SUBAGENT_PLUGIN_ID = '@moxxy/subagents';

/**
 * Plugin ids whose `plugin_event`s are transcript-worthy. Seeded with the two
 * first-party plugins that emit rendered events; a plugin can opt its own events
 * in via {@link registerRenderablePlugin} instead of editing this module (an
 * open-for-extension seam, matching the rest of the registry-driven codebase).
 */
// Question records stay in the chat so its open Question can be read from it.
const renderablePluginIds = new Set<string>([SUBAGENT_PLUGIN_ID, QUESTION_PLUGIN_ID]);

/** Opt a plugin's `plugin_event`s into the rendered transcript. Idempotent. */
export function registerRenderablePlugin(pluginId: string): void {
  renderablePluginIds.add(pluginId);
}

/** Mutable per-workspace chat state. The log is append-only; the rest is
 *  small scalar/array state. `rev` bumps on every change for snapshot
 *  identity; `log.version` changes only when a committed event lands. */
export interface ChatRuntime {
  readonly log: ChunkedBlockLog<MoxxyEvent>;
  /**
   * Ids of every event already in the log — both appended (live / replay) and
   * prepended (pagination). The runner replays its FULL history on every attach
   * (and re-attach after a reconnect), and the renderer also seeds from the
   * durable display log, so the same event can arrive twice. This set makes
   * ingestion idempotent: a duplicate is dropped instead of re-rendered and
   * re-persisted. Kept in lockstep with the log by `applyEvent` and the store's
   * `prependFresh`.
   */
  readonly seenIds: Set<string>;
  extensions: Extension[];
  streamingText: string;
  /** The log positions of the first and last chunk in `streamingText`, so the
   *  start of a reply that streamed before this client loaded the chat can be
   *  put back in front of it and a chunk delivered twice is not written twice. */
  streamingSeqs: { first: number; last: number } | null;
  streamingCommentary: boolean;
  /** Live reasoning/thinking preview for the active turn (parallels
   *  `streamingText`); cleared on the matching reasoning_message / the turn's
   *  assistant_message / turn completion. Never committed to the log. */
  streamingReasoning: string;
  /** Ephemeral live progress and heartbeat state for the active turn (never persisted). */
  liveActivity: LiveTurnActivity | null;
  activeTurnId: string | null;
  sending: boolean;
  error: string | null;
  rev: number;
}

export function uniqueEventsById(events: ReadonlyArray<MoxxyEvent>): MoxxyEvent[] {
  const seen = new Set<string>();
  const unique: MoxxyEvent[] = [];
  for (const event of events) {
    if (seen.has(event.id)) continue;
    seen.add(event.id);
    unique.push(event);
  }
  return unique;
}

export function createRuntime(initialEvents: ReadonlyArray<MoxxyEvent> = []): ChatRuntime {
  const uniqueInitialEvents = uniqueEventsById(initialEvents);
  return {
    log: new ChunkedBlockLog<MoxxyEvent>(128, uniqueInitialEvents),
    seenIds: new Set(uniqueInitialEvents.map((e) => e.id)),
    extensions: [],
    streamingText: '',
    streamingSeqs: null,
    streamingCommentary: false,
    streamingReasoning: '',
    liveActivity: null,
    activeTurnId: null,
    sending: false,
    error: null,
    rev: 0,
  };
}

/** Should this runner event be committed to the rendered log? */
export function isRenderedEvent(event: MoxxyEvent): boolean {
  // An agent connection's account limit, its "finished without replying" and why it goes on in a new session show in the chat; its other records are bookkeeping.
  if (event.type === 'plugin_event') {
    return (
      renderablePluginIds.has(event.pluginId) ||
      accountLimitOfEvent(event) !== undefined ||
      isAgentNoReplyEvent(event) ||
      agentSessionReplacedNotice(event) !== undefined ||
      isAgentWorkEvent(event)
    );
  }
  return RENDERED_EVENT_TYPES.has(event.type);
}

/** Apply a runner event. Returns true if anything changed. */
export function applyEvent(rt: ChatRuntime, event: MoxxyEvent): boolean {
  const touchLiveActivity = (patch?: {
    readonly phase?: TurnActivityPhase | null;
    readonly toolName?: string | null;
    readonly detail?: string | null;
  }): boolean => {
    if (!rt.liveActivity || rt.liveActivity.turnId !== event.turnId) return false;
    const nextTs = Math.max(rt.liveActivity.lastActivityAtMs, event.ts);
    const nextPhase = patch && 'phase' in patch ? (patch.phase ?? null) : rt.liveActivity.phase;
    const nextToolName = patch && 'toolName' in patch ? (patch.toolName ?? null) : rt.liveActivity.toolName;
    const nextDetail = patch && 'detail' in patch ? (patch.detail ?? null) : rt.liveActivity.detail;
    if (
      nextTs === rt.liveActivity.lastActivityAtMs &&
      nextPhase === rt.liveActivity.phase &&
      nextToolName === rt.liveActivity.toolName &&
      nextDetail === rt.liveActivity.detail
    ) {
      return false;
    }
    rt.liveActivity = {
      ...rt.liveActivity,
      phase: nextPhase,
      toolName: nextToolName,
      detail: nextDetail,
      lastActivityAtMs: nextTs,
    };
    return true;
  };

  if (event.type === 'assistant_chunk') {
    const seq = typeof event.seq === 'number' ? event.seq : null;
    if (seq !== null && rt.streamingSeqs !== null && seq <= rt.streamingSeqs.last) return false;
    // O(1): accumulate into the live preview; never touches the log, so a
    // 200-chunk reply over a 2000-event log does zero array work.
    rt.streamingText += event.delta;
    if (seq !== null) rt.streamingSeqs = { first: rt.streamingSeqs?.first ?? seq, last: seq };
    rt.streamingCommentary = event.commentary === true;
    touchLiveActivity({ phase: 'writing', toolName: null, detail: null });
    rt.rev += 1;
    return true;
  }
  if (event.type === 'provider_request') {
    // A new request writes its reply from the start: words still unfinished are those of one that failed.
    if (rt.streamingText === '' && rt.streamingReasoning === '') return false;
    if (rt.streamingSeqs !== null && event.seq <= rt.streamingSeqs.last) return false;
    rt.streamingText = '';
    rt.streamingSeqs = null;
    rt.streamingCommentary = false;
    rt.streamingReasoning = '';
    rt.rev += 1;
    return true;
  }
  if (event.type === 'reasoning_chunk') {
    // Live thinking preview — accumulate ephemerally like assistant_chunk.
    rt.streamingReasoning += event.delta;
    touchLiveActivity({ phase: 'thinking', toolName: null, detail: null });
    rt.rev += 1;
    return true;
  }
  if (event.type === 'reasoning_message') {
    // Finalized reasoning summary: clear the live preview and commit it as a
    // rendered block. Drop a replayed/duplicate, still clearing any live preview.
    if (rt.seenIds.has(event.id)) {
      if (rt.streamingReasoning === '') return false;
      rt.streamingReasoning = '';
      rt.rev += 1;
      return true;
    }
    rt.log.append(event);
    rt.seenIds.add(event.id);
    rt.streamingReasoning = '';
    touchLiveActivity();
    rt.rev += 1;
    return true;
  }
  if (event.type === 'assistant_message') {
    // Drop a replayed/duplicate message, but still clear any live streaming
    // preview it corresponds to so a re-attach mid-reply doesn't strand it.
    if (rt.seenIds.has(event.id)) {
      if (rt.streamingText === '' && rt.streamingReasoning === '') return false;
      rt.streamingText = '';
      rt.streamingSeqs = null;
      rt.streamingCommentary = false;
      rt.streamingReasoning = '';
      rt.rev += 1;
      return true;
    }
    rt.log.append(event);
    rt.seenIds.add(event.id);
    rt.streamingText = '';
    rt.streamingSeqs = null;
    rt.streamingCommentary = false;
    rt.streamingReasoning = '';
    touchLiveActivity(event.stopReason === 'tool_use' ? { phase: null, toolName: null, detail: null } : undefined);
    rt.rev += 1;
    return true;
  }
  if (!isRenderedEvent(event)) return false;
  if (rt.seenIds.has(event.id)) return false; // idempotent replay/reconnect
  rt.log.append(event);
  rt.seenIds.add(event.id);
  // A tool step ends the stage before it; whatever is recorded after a wait for the person ends that wait.
  const endsStage = TOOL_STEP_EVENTS.has(event.type) || rt.liveActivity?.phase === 'waiting_approval';
  touchLiveActivity(endsStage ? { phase: null, toolName: null, detail: null } : undefined);
  rt.rev += 1;
  return true;
}

/** The reply a turn is still writing, as the log holds it: its chunks since the turn's last request. */
export interface StreamingRun {
  readonly turnId: string;
  readonly chunks: ReadonlyArray<{ readonly seq: number; readonly delta: string; readonly commentary: boolean }>;
}

function endsRun(e: MoxxyEvent): boolean {
  return e.type === 'assistant_message' || e.type === 'abort' || (e.type === 'error' && e.kind === 'fatal');
}

/**
 * The reply still being written at the end of a raw window, if the window
 * holds all of it: chunks after the turn's last provider request with no
 * message, abort or fatal error ending them. A window that starts inside the
 * reply has no run, since its start is not there to put back.
 */
export function streamingRunOf(raw: ReadonlyArray<MoxxyEvent>): StreamingRun | null {
  let run: { turnId: string; chunks: Array<StreamingRun['chunks'][number]> } | null = null;
  for (const e of raw) {
    if (e.type === 'provider_request') run = { turnId: e.turnId, chunks: [] };
    else if (e.type === 'assistant_chunk') {
      if (run?.turnId === e.turnId) run.chunks.push({ seq: e.seq, delta: e.delta, commentary: e.commentary === true });
    } else if (endsRun(e)) {
      if (run?.turnId === e.turnId) run = null;
    }
  }
  return run && run.chunks.length > 0 ? run : null;
}

/**
 * Put the start of a reply that was streaming before this client loaded the
 * chat in front of the chunks that arrived live since. Returns true if
 * anything changed.
 */
export function restoreStreamingRun(rt: ChatRuntime, run: StreamingRun): boolean {
  const first = rt.streamingSeqs?.first ?? null;
  const earlier = run.chunks.filter((chunk) => first === null || chunk.seq < first);
  const head = earlier[0];
  const tail = earlier.at(-1);
  if (!head || !tail) return false;
  // The reply can have ended live while the history was read.
  const ended = rt.log.toArray().some((e) => e.turnId === run.turnId && e.seq > tail.seq && endsRun(e));
  if (ended) return false;
  rt.streamingText = earlier.map((chunk) => chunk.delta).join('') + rt.streamingText;
  if (rt.streamingSeqs === null) rt.streamingCommentary = tail.commentary;
  rt.streamingSeqs = { first: head.seq, last: rt.streamingSeqs?.last ?? tail.seq };
  rt.rev += 1;
  return true;
}

/** Apply a desktop UI action. Returns true if anything changed. */
export function applyAction(rt: ChatRuntime, action: ChatAction): boolean {
  switch (action.type) {
    case 'event':
      return applyEvent(rt, action.event);
    case 'turn_activity': {
      const { activity } = action;
      const turnId = String(activity.turnId);
      if (!rt.sending || (rt.activeTurnId !== null && rt.activeTurnId !== turnId)) return false;
      const prev = rt.liveActivity && rt.liveActivity.turnId === turnId ? rt.liveActivity : null;
      const nextLast = Math.max(prev?.lastActivityAtMs ?? 0, activity.ts);
      const nextPhase = activity.phase !== undefined ? activity.phase : (prev?.phase ?? null);
      const nextToolName =
        activity.phase !== undefined
          ? (activity.toolName ?? null)
          : activity.toolName !== undefined
            ? activity.toolName
            : (prev?.toolName ?? null);
      const nextDetail =
        activity.phase !== undefined
          ? (activity.detail ?? null)
          : activity.detail !== undefined
            ? activity.detail
            : (prev?.detail ?? null);
      if (
        prev &&
        prev.lastActivityAtMs === nextLast &&
        prev.phase === nextPhase &&
        prev.toolName === nextToolName &&
        prev.detail === nextDetail
      ) {
        return false;
      }
      rt.liveActivity = {
        turnId,
        phase: nextPhase,
        toolName: nextToolName,
        detail: nextDetail,
        startedAtMs: prev?.startedAtMs ?? activity.ts,
        lastActivityAtMs: nextLast,
      };
      rt.rev += 1;
      return true;
    }
    case 'send_started': {
      if (rt.sending && rt.activeTurnId === action.turnId) return false;
      const ts = action.ts ?? Date.now();
      rt.activeTurnId = action.turnId;
      rt.sending = true;
      rt.error = null;
      rt.liveActivity = {
        turnId: action.turnId,
        phase: 'connecting',
        toolName: null,
        detail: null,
        startedAtMs: ts,
        lastActivityAtMs: ts,
      };
      rt.rev += 1;
      return true;
    }
    case 'send_failed':
      rt.sending = false;
      rt.liveActivity = null;
      rt.error = action.message;
      rt.rev += 1;
      return true;
    case 'turn_reconciled_idle':
      if (
        !rt.sending &&
        rt.activeTurnId === null &&
        rt.streamingText === '' &&
        rt.streamingReasoning === '' &&
        rt.liveActivity === null
      ) {
        return false;
      }
      // Runtime liveness is authoritative. Do not synthesize a terminal
      // message or error here: an interrupted pre-restart turn has no real
      // completion event, and its persisted history must remain untouched.
      rt.streamingText = '';
      rt.streamingSeqs = null;
      rt.streamingCommentary = false;
      rt.streamingReasoning = '';
      rt.liveActivity = null;
      rt.sending = false;
      rt.activeTurnId = null;
      rt.rev += 1;
      return true;
    case 'turn_complete': {
      // Commit any streamed text the provider never sealed with an
      // assistant_message, so the reply is never lost on turn end.
      if (rt.streamingText.trim()) {
        const synth = synthAssistantMessage(rt.streamingText, action.turnId);
        rt.log.append(synth);
        rt.seenIds.add(synth.id);
      }
      rt.streamingText = '';
      rt.streamingSeqs = null;
      rt.streamingCommentary = false;
      rt.streamingReasoning = '';
      rt.liveActivity = null;
      rt.sending = false;
      rt.activeTurnId = null;
      if (action.error) {
        rt.extensions = [
          ...rt.extensions,
          {
            kind: 'notice',
            id: newBlockId(),
            afterCount: rt.log.length,
            tone: 'error',
            text: action.error,
          },
        ];
      }
      rt.rev += 1;
      return true;
    }
    case 'action_result':
      rt.extensions = [
        ...rt.extensions,
        {
          kind: 'action_result',
          id: newBlockId(),
          afterCount: rt.log.length,
          commandName: action.commandName,
          argsLine: action.argsLine,
          tone: action.tone,
          text: action.text,
        },
      ];
      rt.rev += 1;
      return true;
    case 'dismiss_block': {
      const next = rt.extensions.filter((x) => x.id !== action.blockId);
      if (next.length === rt.extensions.length) return false;
      rt.extensions = next;
      rt.rev += 1;
      return true;
    }
    case 'clear':
      rt.log.clear();
      rt.seenIds.clear();
      rt.extensions = [];
      rt.streamingText = '';
      rt.streamingSeqs = null;
      rt.streamingCommentary = false;
      rt.streamingReasoning = '';
      rt.liveActivity = null;
      rt.activeTurnId = null;
      rt.sending = false;
      rt.error = null;
      rt.rev += 1;
      return true;
    default:
      return false;
  }
}

/**
 * Derive the ordered render tree from a window of committed events plus
 * the extension cards. Events are folded by `pairToolEvents`; extensions
 * split the fold at their anchor so they slot in chronologically.
 * Because an extension's `afterCount` is the log length when it was
 * added, a tool call and its result (same turn) are never split across a
 * boundary.
 */
export function buildRenderNodes(
  events: ReadonlyArray<MoxxyEvent>,
  extensions: ReadonlyArray<Extension>,
  /**
   * Optional incremental fold owned by the caller (the chat store / Transcript)
   * and reused across committed events. When supplied AND no extension splits
   * the event log, the fold is extended by only its unsettled tail instead of
   * re-folding the whole array from index 0 (the O(n²)/turn bug). The result is
   * byte-identical to the un-cached path — {@link IncrementalFold.syncTo} drives
   * the same `stepFold` over the same events — so it's a pure perf seam.
   *
   * When extensions split the log into 2+ independently-folded slices, the
   * whole-log fold would NOT match (each slice is its own fresh fold), so we
   * fall back to the exact slice path below. Extension cards (error notices /
   * slash-command results) are rare, so the fast path covers the common case.
   */
  fold?: IncrementalFold,
  /** Compact tool metadata from the live session. Desktop/remote clients get
   *  this through `session.info`; passing it here keeps their fold identical
   *  to the TUI's registry-backed fold, including grouped Read/Grep/Glob runs. */
  compactByName?: CompactToolMap,
): RenderNode[] {
  // Fast path: no extension cards → one contiguous fold over all events. Reuse
  // the caller's IncrementalFold so a freshly-committed event re-folds only the
  // open tail. (`syncTo` rebuilds from scratch if the prefix shifted.)
  if (extensions.length === 0 && fold) {
    const out: RenderNode[] = [];
    for (const block of fold.syncTo(events)) out.push({ kind: 'block', block });
    return out;
  }
  const out: RenderNode[] = [];
  const sorted = [...extensions].sort((a, b) => a.afterCount - b.afterCount);
  let cursor = 0;
  const foldSlice = (slice: ReadonlyArray<MoxxyEvent>): void => {
    if (slice.length === 0) return;
    for (const block of pairToolEvents(slice, compactByName)) out.push({ kind: 'block', block });
  };
  for (const ext of sorted) {
    const at = Math.min(Math.max(ext.afterCount, 0), events.length);
    if (at > cursor) {
      foldSlice(events.slice(cursor, at));
      cursor = at;
    }
    out.push({ kind: 'ext', ext });
  }
  foldSlice(events.slice(cursor));
  return out;
}

/** Synthesize an assistant_message event from streamed text (the
 *  turn-end fallback). Only the fields the fold + renderer read are
 *  meaningful; the rest satisfy the branded EventBase shape. */
function synthAssistantMessage(text: string, turnId: string): MoxxyEvent {
  return {
    type: 'assistant_message',
    content: text,
    stopReason: 'end_turn',
    id: newBlockId(),
    seq: -1,
    ts: Date.now(),
    sessionId: '',
    turnId,
    source: 'model',
  } as unknown as MoxxyEvent;
}
