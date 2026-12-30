import type { AgentBackgroundWork, AgentStepEvent, AgentWorkEnd } from '@moxxy/sdk';
import { commandOutput } from '@moxxy/agent-connection-kit';
import type { AgentWork, FinishedWork } from './opencode-helpers.js';
import type { AcpSessionUpdate, AcpToolCall } from './protocol.js';

/** A command the agent left running, as far as it takes to find it on this computer. */
export interface LeftCommand {
  /** The agent's session that runs it: the conversation's, or a helper's. */
  readonly session: string;
  readonly command: string;
  /** Where the agent started it. */
  readonly folder: string;
  /** It began between these two moments, in ms: once its call was shown, before the agent went on without it. */
  readonly since: number;
  readonly until: number;
  /** The agent said how it ended. */
  readonly ended: boolean;
}

/**
 * A way to the commands an agent left running, which ACP does not offer. `all`:
 * every command the agent left running so far in the order it started them,
 * those that ended too, to tell the one asked about from the others.
 */
export interface CommandAccess {
  /** What the command printed last; `null` when that cannot be told. */
  output(command: LeftCommand, all: ReadonlyArray<LeftCommand>): Promise<string | null>;
  /** Ends the command and what it started. False when it is not certain which process it is, or it is gone. */
  stop(command: LeftCommand, all: ReadonlyArray<LeftCommand>): Promise<boolean>;
}

interface Entry {
  readonly command: LeftCommand & { ended: boolean };
  stopping: boolean;
}

/** What an update of a call left running meant. */
export interface LeftCommandNews {
  readonly steps: AgentStepEvent[];
  /** The command, when the agent goes on with what came of it: not after a signal, which Windows does not have. */
  readonly finished?: FinishedWork;
}

const HOW: Record<AgentWorkEnd, FinishedWork['how']> = { completed: 'finished', failed: 'failed', stopped: 'was stopped' };
/** What agy writes above the output of a command; above a long one also that it was cut. */
const ABOVE_OUTPUT = /^(?:The tool's output was truncated[^\n]*\n\n[^\n]*\n)?(?:Duration: [^\n]*\n)?(Command [^\n]*)\n\nCommand output:\n/;
const ENDED_BY_SIGNAL = /^Command was terminated by signal or canceled/;

/**
 * The commands an agent left running in one conversation, for an agent that
 * says how each ends with a later update of its call (`saysHowCommandsEnd`).
 * A command is known by the id of that call.
 */
export class LeftCommands implements AgentWork {
  private readonly commands = new Map<string, Entry>();

  leave(callId: string, command: Omit<LeftCommand, 'ended'>): void {
    this.commands.set(callId, { command: { ...command, ended: false }, stopping: false });
  }

  /** What an update says of a command left running; `undefined` when it is about anything else. */
  take(update: AcpSessionUpdate): LeftCommandNews | undefined {
    if (update.sessionUpdate !== 'tool_call_update') return undefined;
    const { toolCallId: id, status, rawOutput, content } = update as AcpToolCall;
    const entry = this.commands.get(id);
    if (!entry) return undefined;
    if (entry.command.ended || (status !== 'completed' && status !== 'failed')) return { steps: [] };
    const told = (content ?? []).flatMap((part) => (part.type === 'content' && part.content.text ? [part.content.text] : [])).join('\n');
    const [above = '', how = ''] = ABOVE_OUTPUT.exec(told) ?? [];
    const { exit_code: code } = (rawOutput ?? {}) as { exit_code?: unknown };
    const bySignal = status === 'failed' && ENDED_BY_SIGNAL.test(how);
    const end: AgentWorkEnd =
      entry.stopping || bySignal ? 'stopped'
      : status === 'failed' || (typeof code === 'number' && code !== 0) ? 'failed'
      : 'completed';
    entry.command.ended = true;
    const { command: label } = entry.command;
    const output = commandOutput(told.slice(above.length));
    return {
      steps: [{ type: 'background_work_ended', id, kind: 'command', label, status: end, ...(output ? { output } : {}) }],
      ...(bySignal ? {} : { finished: { workId: id, label, how: HOW[end] } }),
    };
  }

  /** The command `workId`, while it runs. */
  find(workId: string): LeftCommand | undefined {
    const entry = this.commands.get(workId);
    return entry && !entry.command.ended ? entry.command : undefined;
  }

  /** Every command left running so far, in the order they were started. */
  all(): LeftCommand[] {
    return [...this.commands.values()].map(({ command }) => command);
  }

  running(): AgentBackgroundWork[] {
    return [...this.commands].flatMap(([id, { command }]) => (command.ended ? [] : [{ id, kind: 'command' as const, label: command.command }]));
  }

  busy(): boolean {
    return this.running().length > 0;
  }

  knows(callId: string): boolean {
    return this.commands.has(callId);
  }

  inBackground(callId: string): boolean {
    return this.commands.has(callId);
  }

  runs(workId: string): boolean {
    return this.find(workId) !== undefined;
  }

  stop(workId: string): string | undefined {
    const entry = this.commands.get(workId);
    if (!entry || entry.command.ended) return undefined;
    entry.stopping = true;
    return workId;
  }

  unstop(workId: string): void {
    const entry = this.commands.get(workId);
    if (entry) entry.stopping = false;
  }

  clear(): void {
    this.commands.clear();
  }
}
