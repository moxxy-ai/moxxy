import type { AgentBackgroundWork, AgentStepEvent, AgentWorkEnd } from '@moxxy/sdk';
import { commandOutput } from '@moxxy/agent-connection-kit';
import type { OpenCodeEvent } from './opencode-api.js';
import type { FinishedWork, HelperNews, OpenCodeWork } from './opencode-helpers.js';
import { shownCall } from './translate.js';

type Ended = Exclude<FinishedWork['how'], 'goes on'>;

/** A subagent's session, at any depth under the conversation's. */
interface ChildSession {
  readonly parent: string;
  busy: boolean;
}

/** One task given to a subagent: a call of the conversation's `subagent` tool. */
interface Helper {
  /** The call: the id of its `subagent_*` events and of its background work. */
  readonly callId: string;
  readonly session: string;
  readonly label: string;
  background: boolean;
  /** Its last words, its answer once it ends. */
  said: string;
  error: string | undefined;
  interrupted: boolean;
  stopping: boolean;
  end: Ended | undefined;
}

interface Command {
  readonly id: string;
  readonly session: string;
  readonly label: string;
  /** Its call answered while it still ran. */
  background: boolean;
  stopping: boolean;
  end: Ended | undefined;
}

const HELPER_TOOL = 'subagent';
const WORK_END: Record<Ended, AgentWorkEnd> = { finished: 'completed', failed: 'failed', 'was stopped': 'stopped' };

const quiet: HelperNews = { steps: [], workChanged: false };

/**
 * What OpenCode 2 runs in the background of one conversation, read from the
 * events Moxxy's plugin passes on (`opencode-plugin.ts`): its subagents, each
 * in a session of its own under the conversation's, and the commands it left
 * running.
 */
export class OpenCode2Work implements OpenCodeWork {
  private readonly sessions = new Map<string, ChildSession>();
  /** The tool of each call whose input is not known yet, by call id. */
  private readonly tools = new Map<string, string>();
  /** What each `subagent` call asks for, until it says which session does it. */
  private readonly starting = new Map<string, string>();
  /** By call id, in the order they started. */
  private readonly helpers = new Map<string, Helper>();
  /** The task each subagent's session works on now, by session. */
  private readonly current = new Map<string, Helper>();
  private readonly commands = new Map<string, Command>();

  constructor(private readonly parent: () => string) {}

  take(event: OpenCodeEvent): HelperNews {
    const { type, properties } = event;
    if (type === 'shell.exited') return this.commandEnded(properties);
    const session = text(properties.sessionID);
    if (session === undefined) return quiet;
    if (type === 'session.created') {
      const parent = text(properties.parentID);
      if (parent !== undefined && this.isOurs(parent)) this.sessions.set(session, { parent, busy: false });
      return quiet;
    }
    if (!this.isOurs(session)) return quiet;
    switch (type) {
      case 'shell.created':
        return this.commandStarted(session, properties);
      case 'session.execution.started':
        return this.wentTo(session, 'busy');
      case 'session.execution.succeeded':
      case 'session.execution.failed':
      case 'session.execution.interrupted':
        return this.wentTo(session, 'idle', type, properties);
      case 'session.tool.input.started':
        this.tools.set(String(properties.id), String(properties.name));
        return quiet;
      case 'session.tool.called':
        return this.called(session, String(properties.id), record(properties.input));
      case 'session.tool.progress':
        this.named(String(properties.id), record(properties.metadata).sessionID);
        return quiet;
      case 'session.tool.success':
        return this.answered(String(properties.id), record(properties.metadata));
      case 'session.text.ended':
        return this.said(session, text(properties.text)?.trim());
      case 'session.inbox.enqueued':
        return session === this.parent() ? this.handedResult(record(properties.metadata)) : quiet;
      default:
        return quiet;
    }
  }

  running(): AgentBackgroundWork[] {
    const helpers = [...this.helpers.values()].filter((helper) => helper.background && !helper.end);
    const commands = [...this.commands.values()].filter((command) => command.background && !command.end);
    return [
      ...helpers.map(({ callId, label }) => ({ id: callId, kind: 'agent' as const, label })),
      ...commands.map(({ id, label }) => ({ id, kind: 'command' as const, label })),
    ];
  }

  busy(): boolean {
    return this.running().length > 0 || [...this.sessions.values()].some((session) => session.busy);
  }

  runs(workId: string): boolean {
    const command = this.commands.get(workId);
    return command !== undefined && command.background && !command.end;
  }

  knows(callId: string): boolean {
    return this.helpers.has(callId);
  }

  inBackground(callId: string): boolean {
    return this.helpers.get(callId)?.background ?? false;
  }

  stop(workId: string): string | undefined {
    const helper = this.helpers.get(workId);
    const work = helper ?? this.commands.get(workId);
    if (!work?.background || work.end) return undefined;
    work.stopping = true;
    return helper ? helper.session : workId;
  }

  unstop(workId: string): void {
    const work = this.helpers.get(workId) ?? this.commands.get(workId);
    if (work) work.stopping = false;
  }

  clear(): void {
    for (const known of [this.sessions, this.tools, this.starting, this.helpers, this.current, this.commands]) known.clear();
  }

  /** The conversation's session, or one of its subagents'. */
  private isOurs(session: string): boolean {
    return session === this.parent() || this.sessions.has(session);
  }

  private called(session: string, callId: string, input: Record<string, unknown>): HelperNews {
    const tool = this.tools.get(callId) ?? 'tool';
    this.tools.delete(callId);
    if (session === this.parent()) {
      if (tool !== HELPER_TOOL) return quiet;
      this.starting.set(callId, text(input.description) ?? 'subagent');
      // Another task for a subagent that worked before names its session at once.
      this.named(callId, input.sessionID);
      return quiet;
    }
    const helper = this.current.get(session);
    if (!helper || helper.end) return quiet;
    const shown = shownCall(tool, undefined, input);
    return { ...quiet, steps: [{ type: 'subagent_tool_call', id: helper.callId, name: shown.name, input: shown.input }] };
  }

  /** The conversation's `subagent` call says which session does it. */
  private named(callId: string, session: unknown): void {
    const label = this.starting.get(callId);
    if (label === undefined || typeof session !== 'string') return;
    this.starting.delete(callId);
    const helper: Helper = { callId, session, label, background: false, said: '', error: undefined, interrupted: false, stopping: false, end: undefined };
    this.helpers.set(callId, helper);
    this.current.set(session, helper);
    if (!this.sessions.has(session)) this.sessions.set(session, { parent: this.parent(), busy: false });
  }

  /** A call answered; what still runs for it works on in the background. */
  private answered(callId: string, { sessionID, shellID, status }: Record<string, unknown>): HelperNews {
    this.named(callId, sessionID);
    const work = this.helpers.get(callId) ?? this.commands.get(String(shellID));
    if (!work || work.end || status !== 'running') return quiet;
    work.background = true;
    return { ...quiet, workChanged: true };
  }

  private said(session: string, words: string | undefined): HelperNews {
    const helper = this.current.get(session);
    if (!helper || helper.end || !words) return quiet;
    helper.said = words;
    return { ...quiet, steps: [{ type: 'subagent_message', id: helper.callId, text: words }] };
  }

  private wentTo(session: string, status: 'busy' | 'idle', type = '', properties: Record<string, unknown> = {}): HelperNews {
    if (session === this.parent()) return { ...quiet, status };
    const child = this.sessions.get(session);
    if (child) child.busy = status === 'busy';
    const helper = this.current.get(session);
    if (!helper || status === 'busy') return quiet;
    if (type === 'session.execution.interrupted') helper.interrupted = true;
    if (type === 'session.execution.failed') helper.error = text(record(properties.error).message) ?? 'the subagent failed';
    return this.settled(helper);
  }

  /** The subagent's end, once nothing it left running will wake it again. */
  private settled(helper: Helper): HelperNews {
    const stopped = helper.stopping || helper.interrupted;
    if (!helper.background || helper.end || (!stopped && !helper.error && this.waits(helper.session))) return quiet;
    helper.end = stopped ? 'was stopped' : helper.error ? 'failed' : 'finished';
    const end: AgentStepEvent = {
      type: 'subagent_completed',
      id: helper.callId,
      text: helper.said,
      ...(stopped ? { stopped: true } : helper.error ? { error: helper.error } : {}),
    };
    return { ...quiet, steps: [end], workChanged: true };
  }

  /** Whether something works for the session in the background: OpenCode wakes it with the result. */
  private waits(session: string): boolean {
    return (
      [...this.commands.values()].some((command) => command.session === session && command.background && !command.end) ||
      [...this.sessions].some(([id, child]) => child.parent === session && (child.busy || this.waits(id)))
    );
  }

  private commandStarted(session: string, { id, command }: Record<string, unknown>): HelperNews {
    if (typeof id === 'string') this.commands.set(id, { id, session, label: text(command) ?? 'command', background: false, stopping: false, end: undefined });
    return quiet;
  }

  private commandEnded(properties: Record<string, unknown>): HelperNews {
    const command = this.commands.get(String(properties.id));
    if (!command || command.end) return quiet;
    if (!command.background) {
      this.commands.delete(command.id);
      return quiet;
    }
    // Without an exit code a signal ended it.
    const byItself = !command.stopping && typeof properties.exit === 'number';
    command.end = !byItself ? 'was stopped' : properties.exit === 0 ? 'finished' : 'failed';
    const output = commandOutput(text(properties.output) ?? '', properties.cut === true);
    const ended: AgentStepEvent = {
      type: 'background_work_ended',
      id: command.id,
      kind: 'command',
      label: command.label,
      status: WORK_END[command.end],
      ...(output ? { output } : {}),
    };
    return { ...quiet, steps: [ended], workChanged: true };
  }

  /** The conversation gets the result of a subagent (`childID`) or a command and goes on with it by itself. */
  private handedResult({ childID, shellID, state }: Record<string, unknown>): HelperNews {
    const helper = this.current.get(String(childID));
    if (helper) return { ...quiet, finished: { workId: helper.callId, label: helper.label, how: helper.end ?? (state === 'cancelled' ? 'was stopped' : 'goes on') } };
    const command = this.commands.get(String(shellID));
    return command?.end ? { ...quiet, finished: { workId: command.id, label: command.label, how: command.end } } : quiet;
  }
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value ? value : undefined;
}
