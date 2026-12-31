import type { AgentBackgroundWork, AgentStepEvent } from '@moxxy/sdk';
import { openCodeAskOf, type OpenCodeAsk, type OpenCodeEvent } from './opencode-api.js';
import { shownCall, type AcpShownCall } from './translate.js';

/** What a subagent asks permission for, and waits. */
export interface HelperAsk {
  readonly id: string;
  /** The subagent's call it is about. */
  readonly callId: string;
  readonly call: AcpShownCall;
  /** What OpenCode says it is about, as it does over ACP. */
  readonly rawInput: Record<string, unknown>;
  /** Aborted once the subagent works no more: nobody waits for the answer. */
  readonly over: AbortSignal;
}

/** Background work whose result OpenCode gave the conversation. */
export interface FinishedWork {
  readonly workId: string;
  readonly label: string;
  /** `goes on`: a result for now, of a subagent that waits for more. */
  readonly how: 'finished' | 'failed' | 'was stopped' | 'goes on';
}

/** What one OpenCode event meant for the conversation. */
export interface HelperNews {
  /** What subagents did: their tools, what they said, how they ended. */
  readonly steps: AgentStepEvent[];
  /** The background work list changed. */
  readonly workChanged: boolean;
  /** OpenCode prompted the conversation's session itself with the result of background work: it starts a turn of its own. */
  readonly finished?: FinishedWork;
  /** The conversation's session started or stopped working. */
  readonly status?: 'busy' | 'idle';
  /** The model's service failed a request and OpenCode tries it again. */
  readonly retrying?: true;
  /** OpenCode waits for the person's account limit (its free tier, its Go plan) to reset before it tries again. */
  readonly limitReached?: true;
  /** A subagent asks permission. */
  readonly ask?: HelperAsk;
}

/** What an agent runs in the background of one conversation. */
export interface AgentWork {
  /** What runs in the background now. */
  running(): AgentBackgroundWork[];
  /** Whether anything works beside the conversation's turns, listed or not. */
  busy(): boolean;
  /** Whether the agent named what works for the call `callId`, so its end is heard. */
  knows(callId: string): boolean;
  /** Whether what the call `callId` started works in the background. */
  inBackground(callId: string): boolean;
  /** Whether `workId` is a command that runs in the background. */
  runs(workId: string): boolean;
  /** What the agent runs the work `workId` as, while it runs, marked as being stopped by the person. */
  stop(workId: string): string | undefined;
  /** Stopping it failed: its end is reported as it comes. */
  unstop(workId: string): void;
  /** The agent running it is gone, and all of it too. */
  clear(): void;
}

/** What an OpenCode runs in the background of one conversation, followed from its events. */
export interface OpenCodeWork extends AgentWork {
  take(event: OpenCodeEvent): HelperNews;
}

interface Helper {
  /** The `task` call that started it: the id of its `subagent_*` events and of its background work. */
  readonly callId: string;
  readonly label: string;
  readonly background: boolean;
  /** Its last finished text, its answer once it ends. */
  said: string;
  error: string | undefined;
  stopping: boolean;
  done: boolean;
  /** Its tool parts already shown. */
  readonly shownTools: Set<string>;
  readonly shownTexts: Set<string>;
}

/** Events of a subagent session OpenCode reported before the `task` call naming it; kept until it does. */
const MAX_EARLY_EVENTS = 64;
const TASK_TOOL = 'task';
const ABORTED = 'MessageAbortedError';
const TASK_RESULT = /^<task id="([^"]+)" state="([a-z]+)">/;
/** Why OpenCode 1.19 retries when an account limit, not the provider, holds it up. */
const LIMIT_REASONS = new Set(['free_tier_limit', 'account_rate_limit']);

const quiet: HelperNews = { steps: [], workChanged: false };

/**
 * The subagents OpenCode runs in one conversation's session, read from its
 * HTTP API's events: ACP reports a `task` call and its answer, not what the
 * subagent does or asks, nor the end of one working in the background
 * (OpenCode 1.19, `task` with `background: true`). Each subagent works in a
 * session of its own, named by the conversation's `task` tool part.
 */
export class OpenCodeHelpers implements OpenCodeWork {
  /** By the subagent's session id. */
  private readonly helpers = new Map<string, Helper>();
  private readonly early = new Map<string, OpenCodeEvent[]>();
  /** The tool calls that run in any subagent, a subagent's own subagent too, by call id: an ask names only its call. */
  private readonly calls = new Map<string, { readonly tool: string; readonly input: Record<string, unknown> }>();
  /** What subagents asked, by the ask's id, answered or not. */
  private readonly asks = new Map<string, { readonly session: string; readonly over: AbortController }>();

  constructor(private readonly parent: () => string) {}

  take(event: OpenCodeEvent): HelperNews {
    const session = sessionOf(event);
    if (!session) return quiet;
    if (session === this.parent()) return this.fromParent(event);
    this.noteCall(event);
    if (event.type === 'permission.asked') {
      const asked = openCodeAskOf(event.properties);
      const ask = asked && this.asked(asked);
      return ask ? { ...quiet, ask } : quiet;
    }
    if (event.type === 'session.status' && record(event.properties.status).type === 'idle') this.endAsks(session);
    if (event.type === 'session.created') {
      const info = record(event.properties.info);
      if (info.parentID === this.parent() && !this.helpers.has(session)) this.early.set(session, []);
      return quiet;
    }
    const helper = this.helpers.get(session);
    if (!helper) {
      const kept = this.early.get(session);
      if (kept && kept.length < MAX_EARLY_EVENTS) kept.push(event);
      return quiet;
    }
    return this.fromHelper(helper, event);
  }

  /** What a subagent asks; `undefined` for the conversation's own asks, which come over ACP, and for one heard before. */
  asked(ask: OpenCodeAsk): HelperAsk | undefined {
    if (ask.sessionId === this.parent() || this.asks.has(ask.id)) return undefined;
    const over = new AbortController();
    this.asks.set(ask.id, { session: ask.sessionId, over });
    const call = ask.callId === undefined ? undefined : this.calls.get(ask.callId);
    // About a change OpenCode gives the file and its diff, which say it all.
    const input = typeof ask.metadata.diff === 'string' ? ask.metadata : { ...call?.input, ...ask.metadata };
    return { id: ask.id, callId: ask.callId ?? ask.id, call: shownCall(call?.tool ?? ask.permission, undefined, input), rawInput: ask.metadata, over: over.signal };
  }

  running(): AgentBackgroundWork[] {
    return [...this.helpers.values()].flatMap((helper) => (helper.background && !helper.done ? [{ id: helper.callId, kind: 'agent' as const, label: helper.label }] : []));
  }

  busy(): boolean {
    return this.running().length > 0;
  }

  knows(callId: string): boolean {
    return [...this.helpers.values()].some((helper) => helper.callId === callId);
  }

  inBackground(callId: string): boolean {
    for (const helper of this.helpers.values()) if (helper.callId === callId) return helper.background;
    return false;
  }

  /** OpenCode 1 leaves no command running. */
  runs(): boolean {
    return false;
  }

  stop(workId: string): string | undefined {
    for (const [session, helper] of this.helpers) {
      if (helper.callId !== workId || !helper.background || helper.done) continue;
      helper.stopping = true;
      return session;
    }
    return undefined;
  }

  unstop(workId: string): void {
    for (const helper of this.helpers.values()) if (helper.callId === workId) helper.stopping = false;
  }

  clear(): void {
    this.helpers.clear();
    this.early.clear();
    this.calls.clear();
    this.endAsks();
    this.asks.clear();
  }

  /** Nobody waits for the answers to what a subagent asked any more; without a `session`, to what all of them asked. */
  private endAsks(session?: string): void {
    for (const ask of this.asks.values()) if (session === undefined || ask.session === session) ask.over.abort();
  }

  private noteCall(event: OpenCodeEvent): void {
    if (event.type !== 'message.part.updated') return;
    const { type, tool, callID, state } = record(event.properties.part);
    if (type !== 'tool' || typeof tool !== 'string' || typeof callID !== 'string') return;
    const { status, input } = record(state);
    if (status === 'completed' || status === 'error') this.calls.delete(callID);
    else this.calls.set(callID, { tool, input: record(input) });
  }

  private fromParent(event: OpenCodeEvent): HelperNews {
    if (event.type === 'session.status') {
      const status = record(event.properties.status);
      if (status.type === 'retry') return { ...quiet, status: 'busy', retrying: true, ...(LIMIT_REASONS.has(String(record(status.action).reason)) ? { limitReached: true as const } : {}) };
      return status.type === 'idle' || status.type === 'busy' ? { ...quiet, status: status.type } : quiet;
    }
    if (event.type !== 'message.part.updated') return quiet;
    const part = record(event.properties.part);
    if (part.type === 'tool' && part.tool === TASK_TOOL && typeof part.callID === 'string') return this.named(part.callID, record(part.state));
    if (part.type === 'text' && part.synthetic === true && typeof part.text === 'string') {
      const result = TASK_RESULT.exec(part.text);
      const helper = result?.[1] ? this.helpers.get(result[1]) : undefined;
      if (helper?.background) return { ...quiet, finished: { workId: helper.callId, label: helper.label, how: result?.[2] === 'completed' ? 'finished' : 'failed' } };
    }
    return quiet;
  }

  /** The conversation's `task` call names its subagent's session once it runs. */
  private named(callId: string, state: Record<string, unknown>): HelperNews {
    const metadata = record(state.metadata);
    const session = typeof metadata.sessionId === 'string' ? metadata.sessionId : undefined;
    if (!session || this.helpers.has(session)) return quiet;
    const input = record(state.input);
    const label = text(input.description) ?? text(state.title) ?? 'subagent';
    const background = metadata.background === true || input.background === true;
    const helper: Helper = { callId, label, background, said: '', error: undefined, stopping: false, done: false, shownTools: new Set(), shownTexts: new Set() };
    this.helpers.set(session, helper);
    const early = this.early.get(session) ?? [];
    this.early.delete(session);
    const steps = early.flatMap((event) => this.fromHelper(helper, event).steps);
    return { ...quiet, steps, workChanged: background };
  }

  private fromHelper(helper: Helper, event: OpenCodeEvent): HelperNews {
    if (helper.done) return quiet;
    if (event.type === 'session.error') {
      const error = record(event.properties.error);
      if (error.name === ABORTED) helper.stopping = true;
      else helper.error = text(record(error.data).message) ?? text(error.name) ?? 'the subagent failed';
      return quiet;
    }
    if (event.type === 'session.status') {
      // A subagent the turn waits for ends with its `task` call, which ACP reports.
      if (record(event.properties.status).type !== 'idle' || !helper.background) return quiet;
      helper.done = true;
      const end: AgentStepEvent = helper.stopping
        ? { type: 'subagent_completed', id: helper.callId, text: helper.said, stopped: true }
        : { type: 'subagent_completed', id: helper.callId, text: helper.said, ...(helper.error ? { error: helper.error } : {}) };
      return { ...quiet, steps: [end], workChanged: true };
    }
    if (event.type !== 'message.part.updated') return quiet;
    const part = record(event.properties.part);
    const partId = text(part.id);
    if (!partId) return quiet;
    if (part.type === 'tool' && typeof part.tool === 'string') {
      const state = record(part.state);
      const input = record(state.input);
      if (helper.shownTools.has(partId) || state.status === 'pending' || Object.keys(input).length === 0) return quiet;
      helper.shownTools.add(partId);
      const shown = shownCall(part.tool, undefined, input);
      return { ...quiet, steps: [{ type: 'subagent_tool_call', id: helper.callId, name: shown.name, input: shown.input }] };
    }
    // What the subagent said, once a part of it is finished; its task, the first message of its session, has no time.
    if (part.type === 'text' && part.synthetic !== true && record(part.time).end !== undefined) {
      const said = text(part.text)?.trim();
      if (!said || helper.shownTexts.has(partId)) return quiet;
      helper.shownTexts.add(partId);
      helper.said = said;
      return { ...quiet, steps: [{ type: 'subagent_message', id: helper.callId, text: said }] };
    }
    return quiet;
  }
}

function sessionOf(event: OpenCodeEvent): string | undefined {
  const { sessionID } = event.properties;
  if (typeof sessionID === 'string') return sessionID;
  const fromPart = record(event.properties.part).sessionID;
  return typeof fromPart === 'string' ? fromPart : undefined;
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value ? value : undefined;
}
