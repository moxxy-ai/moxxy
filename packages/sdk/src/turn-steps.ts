import { activeCompactionRanges, type CompactionRange } from './compaction-state.js';
import { eventChars, exceedsBudget } from './compactor-helpers.js';
import { summarizeWithProvider } from './compactor-summary.js';
import type { CompactContext } from './compactor.js';
import type { CompactionEvent, EventBase, MoxxyEvent } from './events.js';

/**
 * Compaction of the finished steps of the turn that is still running.
 *
 * Every compactor keeps the running turn whole, which is right until one
 * request's own steps fill the window: then there is no earlier turn left to
 * summarize, and the agent could only stop and wait for "continue". This module
 * finds the steps that are safe to summarize (after the request, before any
 * tool call still waiting for its result), asks the model for a hand-off note
 * without tools, and returns the compaction only when that note came back. The
 * request itself stays verbatim; executed tools are never run again, because the
 * loop only ever re-sends the model call.
 */

export interface TurnStepsWindow {
  /** Inclusive seq range the summary will replace. */
  readonly from: number;
  readonly to: number;
  /** Events in the range not already covered by a live summary, oldest first. */
  readonly events: ReadonlyArray<MoxxyEvent>;
  /** Earlier summaries of this turn's steps that the range swallows, oldest first. */
  readonly summaries: ReadonlyArray<string>;
  /** Context chars the range costs today. */
  readonly originalChars: number;
}

const PROJECTED = new Set(['user_prompt', 'assistant_message', 'reasoning_message', 'tool_call_requested', 'tool_result']);
const isProjected = (e: MoxxyEvent): boolean => PROJECTED.has(e.type);

/**
 * The finished steps of the running turn, or null when there are none new to
 * summarize. The running turn is the turn of the latest event; its request is
 * its last `user_prompt`.
 */
export function finishedStepsOfRunningTurn(events: ReadonlyArray<MoxxyEvent>): TurnStepsWindow | null {
  const last = events[events.length - 1];
  if (!last) return null;
  const turnId = last.turnId;
  let promptIndex = -1;
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i];
    if (e && e.type === 'user_prompt' && e.turnId === turnId) {
      promptIndex = i;
      break;
    }
  }
  if (promptIndex < 0) return null;

  const resolved = new Set<string>();
  for (const e of events) {
    if (e.type === 'tool_result' || e.type === 'tool_call_denied') resolved.add(e.callId);
  }

  // Walk forward from the request; stop at the first call still waiting for its
  // result and at the first event another turn sent to the model.
  const after = events.slice(promptIndex + 1);
  const first = after[0];
  if (!first) return null;
  let to = -1;
  for (const e of after) {
    if (e.turnId !== turnId && isProjected(e)) break;
    if (e.type === 'tool_call_requested' && !resolved.has(e.callId)) break;
    to = e.seq;
  }
  to = beforeSplitToolCall(events, first.seq, to);
  if (to < first.seq) return null;

  const live = activeCompactionRanges(events);
  const covering = (seq: number): CompactionRange | undefined => live.find((r) => seq >= r.from && seq <= r.to);
  const inside = live.filter((r) => r.from >= first.seq && r.to <= to);
  const windowEvents = events.filter((e) => e.seq >= first.seq && e.seq <= to && !covering(e.seq));
  if (!windowEvents.some(isProjected)) return null;

  const summaries = inside.map((r) => r.summary);
  const originalChars =
    windowEvents.reduce((n, e) => n + eventChars(e), 0) + summaries.reduce((n, s) => n + s.length, 0);
  return { from: first.seq, to, events: windowEvents, summaries, originalChars };
}

/** Pull `to` back so no tool call in the range has its result after it. */
function beforeSplitToolCall(events: ReadonlyArray<MoxxyEvent>, from: number, to: number): number {
  const resultSeq = new Map<string, number>();
  for (const e of events) if (e.type === 'tool_result') resultSeq.set(e.callId, e.seq);
  let end = to;
  for (;;) {
    const split = events.find((e) => {
      if (e.type !== 'tool_call_requested' || e.seq < from || e.seq > end) return false;
      const answeredAt = resultSeq.get(e.callId);
      return answeredAt !== undefined && answeredAt > end;
    });
    if (!split) return end;
    end = split.seq - 1;
  }
}

export const TURN_STEPS_SYSTEM_PROMPT =
  'You write a hand-off note so an AI agent can continue the SAME request in its next call without the transcript ' +
  'of the steps it already took. The request itself stays in front of the agent verbatim; do not restate it at length. ' +
  'Write exactly these lines, each on one line, no preamble and no markdown headers:\n' +
  'Constraints: every limit or preference the user set that later steps must keep. Omit the line if there are none.\n' +
  'Done: every change already made (files created or edited, commands run, messages sent), each marked as done. ' +
  'These must NOT be repeated.\n' +
  'Results: the outputs later steps need: exact paths, identifiers, numbers, test results and errors.\n' +
  'Next: the next step toward finishing the request.\n' +
  'Be dense and factual. Never invent anything that is not in the steps.';

const STEPS_MAX_TOKENS = 900;
/**
 * Steps shorter than this are not worth a model call: the hand-off note would
 * be about as long as what it replaces. Matches the segments compactor's floor
 * for recording a turn.
 */
const MIN_STEPS_CHARS = 2_000;
/** Longest summary kept, whatever the steps it replaces cost. */
const STEPS_MAX_SUMMARY_CHARS = 6_000;
const SUMMARY_INPUT_CEILING = 48_000;

/** One line per step; tool output keeps its head and tail, where results and errors usually are. */
export function turnStepsDigest(window: TurnStepsWindow): string {
  const lines = window.summaries.map((s) => `[earlier steps, summarized] ${s}`);
  for (const e of window.events) {
    const line = describeStep(e);
    if (line) lines.push(line);
  }
  return lines.join('\n');
}

function describeStep(e: MoxxyEvent): string | null {
  switch (e.type) {
    case 'assistant_message':
      return e.content.trim() ? `[assistant] ${e.content.slice(0, 1_500)}` : null;
    case 'tool_call_requested':
      return `[tool_use] ${e.name}(${safeJson(e.input).slice(0, 400)})`;
    case 'tool_result': {
      if (e.error) return `[tool_result err] ${e.error.message.slice(0, 400)}`;
      const text = typeof e.output === 'string' ? e.output : safeJson(e.output);
      const body = text.length <= 2_000 ? text : `${text.slice(0, 1_200)}\n[… ${text.length - 2_000} chars …]\n${text.slice(-800)}`;
      return `[tool_result ${e.ok ? 'ok' : 'err'}] ${body}`;
    }
    default:
      return null;
  }
}

function safeJson(v: unknown): string {
  try {
    return JSON.stringify(v ?? {}) ?? '{}';
  } catch {
    return '[unserializable]';
  }
}

/** Digest chars a summary request may carry for this window, leaving room for the instructions and the reply. */
export function summaryInputChars(ctx: CompactContext | undefined): number {
  const budget = ctx?.budget;
  if (!budget || budget.contextWindow >= Number.MAX_SAFE_INTEGER) return SUMMARY_INPUT_CEILING;
  const room = budget.contextWindow - budget.reserveForOutput - STEPS_MAX_TOKENS - 500;
  // Two characters per token: a dense tokenizer (code, Polish) on a local model.
  return Math.min(SUMMARY_INPUT_CEILING, Math.max(2_000, room * 2));
}

export type TurnStepsCompaction = Omit<CompactionEvent, keyof EventBase> & { readonly withinTurn: true };

export interface TurnStepsOptions {
  /** Name recorded on the compaction event. */
  readonly compactor: string;
  /** Custom summarizer (tests, offline hosts); otherwise the session's own model writes it. */
  readonly summary?: (digest: string) => Promise<string> | string;
}

/**
 * Summarize the finished steps of the running turn when the next request does
 * not fit. Null when the request fits, when the steps are too short to be worth
 * a summary call, or when no usable summary came back: the history is only replaced by a real
 * summary, never by a truncated copy of the steps.
 */
export async function compactFinishedTurnSteps(
  events: ReadonlyArray<MoxxyEvent>,
  ctx: CompactContext | undefined,
  opts: TurnStepsOptions,
): Promise<TurnStepsCompaction | null> {
  if (!ctx || !exceedsBudget(ctx.budget)) return null;
  const window = finishedStepsOfRunningTurn(events);
  if (!window || window.originalChars < MIN_STEPS_CHARS) return null;
  const digest = turnStepsDigest(window);
  const written = opts.summary
    ? await opts.summary(digest)
    : await summarizeWithProvider(digest, {
        system: TURN_STEPS_SYSTEM_PROMPT,
        prompt: (d) => `Steps already taken for the request:\n\n${d}`,
        maxInputChars: summaryInputChars(ctx),
        maxTokens: STEPS_MAX_TOKENS,
        ...(ctx.provider ? { provider: ctx.provider } : {}),
        ...(ctx.model ? { model: ctx.model } : {}),
        signal: ctx.signal,
      });
  if (ctx.signal.aborted) {
    const abort = new Error(`${opts.compactor}: compaction aborted`);
    abort.name = 'AbortError';
    throw abort;
  }
  const body = written?.trim();
  if (!body) return null;
  const header = `[steps of this request · seq ${window.from}-${window.to}]`;
  const limit = Math.min(STEPS_MAX_SUMMARY_CHARS, Math.max(200, Math.floor(window.originalChars * 0.6) - header.length - 1));
  const clamped = body.length <= limit ? body : `${body.slice(0, limit - 24).trimEnd()}\n[… note truncated …]`;
  const summary = `${header}\n${clamped}`;
  const tokensSaved = Math.max(0, Math.ceil((window.originalChars - summary.length) / 4));
  if (tokensSaved <= 0) return null;
  const lastEvent = events[events.length - 1];
  return {
    type: 'compaction',
    ...(lastEvent ? { sessionId: lastEvent.sessionId, turnId: lastEvent.turnId } : {}),
    source: 'compactor',
    compactor: opts.compactor,
    replacedRange: [window.from, window.to],
    summary,
    tokensSaved,
    withinTurn: true,
  } as TurnStepsCompaction;
}
