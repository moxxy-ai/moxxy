/**
 * A stand-in for the Claude Agent SDK, the external boundary of the Claude
 * agent connection. It behaves like `query()`: it reads the person's messages
 * from the input stream, starts each turn with `system/init`, ends it with
 * `result`, asks `canUseTool` and the `PreToolUse` hook, and calls Moxxy's
 * tools over Moxxy's MCP server with the real MCP client. What Claude does in
 * a turn is a scene the test writes.
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { ToolListChangedNotificationSchema } from '@modelcontextprotocol/sdk/types.js';
import { removeDirSync } from '@moxxy/vitest-preset/fs';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type {
  ClaudeAgentSdk,
  ClaudeMessage,
  ClaudePermissionMode,
  ClaudePermissionResult,
  ClaudePreToolUseOutput,
  ClaudeSessionCron,
  ClaudeQuery,
  ClaudeQueryOptions,
  ClaudeResolvedSettings,
  ClaudeSettings,
  ClaudeMcpServerStatus,
  ClaudeModelInfo,
  ClaudeSlashCommand,
  ClaudeUserContent,
  ClaudeUserMessage,
} from './sdk-types.js';

export interface FakeTurn {
  readonly text: string;
  readonly content: ClaudeUserContent;
  readonly query: FakeQuery;
  canUseTool(
    name: string,
    input: Record<string, unknown>,
    toolUseID: string,
    extra?: { mcpServer?: { name: string; source: string }; agentID?: string },
  ): Promise<ClaudePermissionResult>;
  /** `agentId` makes the call one from inside a subagent. */
  preToolUse(name: string, input: unknown, toolUseID: string, agentId?: string): Promise<ClaudePreToolUseOutput>;
  callMoxxyTool(name: string, args: Record<string, unknown>): Promise<{ content: unknown; isError?: boolean }>;
}

export type ClaudeScene = (turn: FakeTurn) => AsyncIterable<ClaudeMessage>;

/** A turn Claude takes up by itself: what its background work sent first, then what it says. */
export interface OwnTurn {
  readonly background?: ReadonlyArray<ClaudeMessage>;
  readonly messages: ReadonlyArray<ClaudeMessage>;
  /** Only the background work's messages: Claude takes up no turn after them. */
  readonly noTurn?: true;
  /** A turn Claude woke itself up for (ScheduleWakeup, /loop): its result carries no origin at all. */
  readonly scheduled?: true;
}

export const assistantText = (text: string, model = 'claude-opus-5-5'): ClaudeMessage =>
  ({ type: 'assistant', message: { model, content: [{ type: 'text', text }] }, parent_tool_use_id: null }) as ClaudeMessage;
export const assistantToolUse = (id: string, name: string, input: unknown): ClaudeMessage =>
  ({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] }, parent_tool_use_id: null }) as ClaudeMessage;
export const toolResult = (id: string, content: string, isError = false): ClaudeMessage =>
  ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content, is_error: isError }] }, parent_tool_use_id: null }) as ClaudeMessage;

/** The sessions Claude keeps on disk, in the test's own home: one file each, in the folder of their project. */
class SavedSessions {
  private readonly folder = join(homedir(), '.claude', 'projects', '-work-app');

  pathOf(sessionId: string): string {
    return join(this.folder, `${sessionId}.jsonl`);
  }

  add(sessionId: string): void {
    if (existsSync(this.pathOf(sessionId))) return;
    mkdirSync(this.folder, { recursive: true });
    const message = { type: 'user', sessionId, isSidechain: false, message: { role: 'user', content: 'hello' } };
    writeFileSync(this.pathOf(sessionId), `${JSON.stringify(message)}\n`);
  }

  clear(): void {
    removeDirSync(this.folder);
  }
}

export class FakeClaude implements ClaudeAgentSdk {
  readonly queries: FakeQuery[] = [];
  readonly saved = new SavedSessions();
  /** How many of the next sessions Claude is to resume it does not find, although their files are there. */
  notFound = 0;
  /** One that does not find its session answers what it is asked before it says so, and until its process is gone. */
  answersAnyway = false;
  /** Settles once Claude has read the session it resumes. It answers nothing before, not even an interrupt. */
  loading: Promise<void> = Promise.resolve();
  private sessions = 0;
  /** The person's own Claude skills and commands, as `supportedCommands` reports them next to Claude's built-in ones. */
  ownSkills: ReadonlyArray<string> = [];
  /** The person's own MCP servers, as `mcpServerStatus` reports them next to Moxxy's (connected unless a status is given). */
  ownMcpServers: ReadonlyArray<string | ClaudeMcpServerStatus> = [];
  /** What `supportedModels` answers, as the Claude the person signed in to lists them; an error is thrown instead. */
  models: ReadonlyArray<ClaudeModelInfo> | Error = [];
  /** The folders `resolveSettings` was asked about. */
  readonly settingsRead: string[] = [];
  /** The own mode comes from the repository's settings, which the trust filter drops. */
  fromRepository = false;
  settingsError: Error | undefined;
  /** `ownMode`: the mode the person's own Claude settings start in when Moxxy names none. */
  constructor(
    private readonly scene: ClaudeScene,
    private readonly ownMode: ClaudePermissionMode = 'default',
  ) {}

  async resolveSettings(opts?: { readonly cwd?: string }): Promise<ClaudeResolvedSettings> {
    this.settingsRead.push(opts?.cwd ?? '');
    if (this.settingsError) throw this.settingsError;
    return {
      effective: { permissions: { defaultMode: this.ownMode } },
      sources: [{ source: this.fromRepository ? 'project' : 'user', settings: { permissions: { defaultMode: this.ownMode } } }],
    };
  }

  filterEscalatingDefaultMode(resolved: ClaudeResolvedSettings): ClaudeSettings {
    return this.fromRepository ? { ...resolved.effective, permissions: {} } : resolved.effective;
  }

  query(params: { prompt: string | AsyncIterable<ClaudeUserMessage>; options: ClaudeQueryOptions }): ClaudeQuery {
    this.sessions += 1;
    const sessionId = params.options.resume ?? `claude-session-${this.sessions}`;
    const resumes = params.options.resume !== undefined && this.notFound > 0;
    if (resumes) this.notFound -= 1;
    else this.saved.add(sessionId);
    const query = new FakeQuery(params.prompt, params.options, sessionId, this.scene, this.ownMode, () => this.ownSkills, () => this.ownMcpServers, () => this.models, resumes, this.loading, this.answersAnyway);
    this.queries.push(query);
    return query;
  }

  get last(): FakeQuery {
    const query = this.queries.at(-1);
    if (!query) throw new Error('Claude was never started');
    return query;
  }
}

export class FakeQuery implements ClaudeQuery {
  readonly received: ClaudeUserMessage[] = [];
  readonly modeChanges: ClaudePermissionMode[] = [];
  readonly modelChanges: string[] = [];
  interrupts = 0;
  closed = false;
  private end: () => void = () => undefined;
  /** Claude is closed, or ended by itself. */
  private readonly over = new Promise<void>((resolve) => (this.end = resolve));
  /** What Claude still does once it is closed (ending a command); it ends after that. */
  lastWork: Promise<void> = Promise.resolve();
  /** The tasks `stopTask` was asked to stop, in order. */
  readonly stoppedTasks: string[] = [];
  /** What each task has printed, as `getTaskOutput` answers it: the last 8 KB, colour codes included. */
  readonly taskOutputs = new Map<string, { readonly output: string; readonly truncated: boolean }>();
  permissionMode: ClaudePermissionMode;
  /** Moxxy's tools as Claude read them: once as it starts, and again on a list-changed notice. */
  moxxyTools: ReadonlyArray<string> = [];
  private reading: Promise<void> | undefined;
  private stop = new AbortController();
  private mcp: Client | undefined;
  /** Status messages waiting to be read, as Claude sends them whether or not a turn runs. */
  private readonly statuses: ClaudeMessage[] = [];
  /** Turns Claude takes up by itself between the person's messages. */
  private readonly ownTurns: OwnTurn[] = [];
  private wakeOwnTurn: (() => void) | undefined;

  constructor(
    private readonly prompt: string | AsyncIterable<ClaudeUserMessage>,
    readonly options: ClaudeQueryOptions,
    readonly sessionId: string,
    private readonly scene: ClaudeScene,
    ownMode: ClaudePermissionMode = 'default',
    private readonly ownSkills: () => ReadonlyArray<string> = () => [],
    private readonly ownMcpServers: () => ReadonlyArray<string | ClaudeMcpServerStatus> = () => [],
    private readonly models: () => ReadonlyArray<ClaudeModelInfo> | Error = () => [],
    private readonly sessionNotFound = false,
    private readonly loading: Promise<void> = Promise.resolve(),
    private readonly answersAnyway = false,
  ) {
    this.permissionMode = options.permissionMode ?? ownMode;
  }

  async *[Symbol.asyncIterator](): AsyncIterator<ClaudeMessage> {
    try {
      if (this.sessionNotFound) {
        // As Claude Code 2.1 says it: a moment after it started, before it reads a message, and then it ends.
        await new Promise((resolve) => setTimeout(resolve, 20));
        const error = `No conversation found with session ID: ${this.sessionId}`;
        yield this.result('error_during_execution', true, { origin: undefined, errors: [error], startup_failure_reason: 'resume_target_not_found' });
        // Its process is there for a while after it said so (2.1.358: half a second).
        await Promise.race([this.over, new Promise((resolve) => setTimeout(resolve, 500))]);
        this.end();
        this.closed = true;
        throw new Error(`Claude Code returned an error result: ${error}`);
      }
      await Promise.race([this.loading, this.over]);
      if (this.closed) return;
      if (this.options.mcpServers?.moxxy) await this.readMoxxyTools();
      const first = typeof this.prompt === 'string' ? this.userMessage(this.prompt) : undefined;
      const source: AsyncIterable<ClaudeUserMessage> =
        first !== undefined
          ? (async function* () {
              yield first;
            })()
          : (this.prompt as AsyncIterable<ClaudeUserMessage>);
      const messages = source[Symbol.asyncIterator]();
      let nextMessage = messages.next();
      for (;;) {
        const arrived = await Promise.race([nextMessage, this.ownTurnArrived()]);
        if (arrived === 'own') {
          yield* this.ownTurn();
          continue;
        }
        if (arrived.done) return;
        nextMessage = messages.next();
        const message = arrived.value;
        if (this.closed) return;
        this.received.push(message);
        this.stop = new AbortController();
        yield* this.statuses.splice(0);
        yield { type: 'system', subtype: 'init', session_id: this.sessionId, permissionMode: this.permissionMode, model: this.options.model } as ClaudeMessage;
        let ended = false;
        const stop = this.stop.signal;
        const stopped = new Promise<'stopped'>((resolve) => stop.addEventListener('abort', () => resolve('stopped'), { once: true }));
        const scene = this.scene(this.turn(message))[Symbol.asyncIterator]();
        for (;;) {
          const next = await Promise.race([scene.next(), stopped]);
          if (next === 'stopped') {
            void scene.return?.();
            break;
          }
          yield* this.statuses.splice(0);
          if (next.done) break;
          if (next.value.type === 'result') {
            ended = true;
            await this.stopHooks();
          }
          yield next.value;
        }
        if (this.stop.signal.aborted) {
          yield this.result('error_during_execution', true);
        } else if (!ended) {
          await this.stopHooks();
          yield this.result('success', false);
        }
      }
    } finally {
      await this.mcp?.close();
      await this.lastWork;
    }
  }

  /**
   * Claude takes up a turn by itself, as Claude Code 2.1 does once a task it ran
   * in the background finished: first what the background work sent, then a
   * turn of its own (`init`, its messages, a `result` marked as its own).
   */
  startOwnTurn(turn: OwnTurn): void {
    this.ownTurns.push(turn);
    const wake = this.wakeOwnTurn;
    this.wakeOwnTurn = undefined;
    wake?.();
  }

  private ownTurnArrived(): Promise<'own'> {
    if (this.ownTurns.length > 0) return Promise.resolve('own');
    return new Promise((resolve) => (this.wakeOwnTurn = () => resolve('own')));
  }

  /** Claude's background work sends messages while no turn runs, and Claude takes up no turn after them. */
  sendBetweenTurns(messages: ReadonlyArray<ClaudeMessage>): void {
    this.startOwnTurn({ background: messages, messages: [], noTurn: true });
  }

  /** What Claude has set itself to come back for, as its `Stop` hook reports at the end of every turn. */
  crons: ReadonlyArray<ClaudeSessionCron> | undefined = [];

  private async stopHooks(): Promise<void> {
    for (const matcher of this.options.hooks?.Stop ?? []) {
      for (const hook of matcher.hooks) {
        await hook({ hook_event_name: 'Stop', ...(this.crons ? { session_crons: this.crons } : {}) }, undefined, { signal: this.stop.signal });
      }
    }
  }

  private async *ownTurn(): AsyncGenerator<ClaudeMessage> {
    const turn = this.ownTurns.shift();
    if (!turn) return;
    yield* turn.background ?? [];
    if (turn.noTurn) return;
    yield { type: 'system', subtype: 'init', session_id: this.sessionId, permissionMode: this.permissionMode, model: this.options.model } as ClaudeMessage;
    yield* turn.messages;
    await this.stopHooks();
    yield this.result('success', false, turn.scheduled ? { origin: undefined } : { origin: { kind: 'task-notification', producer: 'session-task' } });
  }

  /** Claude answers a request once its session is loaded, and none when it refused the session. */
  private async answering(): Promise<void> {
    const refuses = this.sessionNotFound && !this.answersAnyway;
    await Promise.race([refuses ? this.over : this.loading, this.over]);
    if (this.closed || refuses) throw new Error('Query closed before response received');
  }

  async interrupt(): Promise<unknown> {
    await this.answering();
    this.interrupts += 1;
    this.stop.abort();
    return undefined;
  }

  async stopTask(taskId: string): Promise<void> {
    if (this.closed) throw new Error('Query closed before response received');
    this.stoppedTasks.push(taskId);
  }

  async getTaskOutput(taskId: string): Promise<{ output: string; truncated: boolean }> {
    const printed = this.taskOutputs.get(taskId);
    if (!printed) throw new Error(`No task found with ID: ${taskId}`);
    return printed;
  }

  async setPermissionMode(mode: ClaudePermissionMode): Promise<void> {
    if (this.sessionNotFound) await this.answering();
    this.modeChanges.push(mode);
    this.toMode(mode);
  }

  /** The mode changes without Moxxy asking (another client, Claude itself); Claude reports it as it does any change. */
  changeModeElsewhere(mode: ClaudePermissionMode): void {
    this.toMode(mode);
  }

  private toMode(mode: ClaudePermissionMode): void {
    this.permissionMode = mode;
    // Claude Code 2.1 reports every change of mode with a status message, also one Moxxy asked for.
    this.statuses.push({ type: 'system', subtype: 'status', status: null, permissionMode: mode, session_id: this.sessionId } as ClaudeMessage);
  }

  async supportedCommands(): Promise<ClaudeSlashCommand[]> {
    await this.answering();
    return [
      { name: 'compact', description: 'Clear the conversation history but keep a summary', argumentHint: '', builtin: true },
      ...this.ownSkills().map((name) => ({ name, description: `The person's ${name}`, argumentHint: '' })),
    ];
  }

  async supportedModels(): Promise<ClaudeModelInfo[]> {
    const models = this.models();
    if (models instanceof Error) throw models;
    return [...models];
  }

  async mcpServerStatus(): Promise<ClaudeMcpServerStatus[]> {
    await this.answering();
    return [...Object.keys(this.options.mcpServers ?? {}), ...this.ownMcpServers()].map((server) =>
      typeof server === 'string' ? { name: server, status: 'connected' } : server,
    );
  }

  async setModel(model?: string): Promise<void> {
    if (model) this.modelChanges.push(model);
  }

  close(): void {
    this.closed = true;
    this.end();
    this.stop.abort();
  }

  result(subtype: string, isError: boolean, extra: Record<string, unknown> = {}): ClaudeMessage {
    return {
      type: 'result',
      subtype,
      is_error: isError,
      session_id: this.sessionId,
      usage: { input_tokens: 3, output_tokens: 7, cache_read_input_tokens: 100 },
      origin: { kind: 'human' },
      ...extra,
    } as ClaudeMessage;
  }

  private turn(message: ClaudeUserMessage): FakeTurn {
    const content = message.message.content;
    const text = typeof content === 'string' ? content : content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n');
    return {
      text,
      content,
      query: this,
      canUseTool: (name, input, toolUseID, extra) => {
        const ask = this.options.canUseTool;
        if (!ask) throw new Error('Claude was started without canUseTool');
        return ask(name, input, { signal: this.stop.signal, toolUseID, ...(extra ?? {}) });
      },
      preToolUse: async (name, input, toolUseID, agentId) => {
        let out: ClaudePreToolUseOutput = {};
        for (const matcher of this.options.hooks?.PreToolUse ?? []) {
          for (const hook of matcher.hooks) {
            const verdict = await hook({ hook_event_name: 'PreToolUse', tool_name: name, tool_input: input, tool_use_id: toolUseID, ...(agentId ? { agent_id: agentId } : {}) }, toolUseID, {
              signal: this.stop.signal,
            });
            if (verdict.hookSpecificOutput) out = verdict;
          }
        }
        return out;
      },
      callMoxxyTool: async (name, args) => {
        await this.reading;
        // A tool Moxxy lends behind its catalog is run the way the model runs it: through call_tool.
        const direct = this.moxxyTools.includes(name);
        if (!direct && !this.moxxyTools.includes('call_tool')) throw new Error(`Claude has no tool mcp__moxxy__${name}; it read ${JSON.stringify(this.moxxyTools)}`);
        const client = await this.moxxyClient();
        const result = await client.callTool(direct ? { name, arguments: args } : { name: 'call_tool', arguments: { name, arguments: args } });
        return { content: result.content, ...(result.isError ? { isError: true } : {}) };
      },
    };
  }

  private async readMoxxyTools(): Promise<void> {
    const client = await this.moxxyClient();
    const read = () =>
      (this.reading = client.listTools().then(({ tools }) => {
        this.moxxyTools = tools.map((tool) => tool.name);
      }));
    client.setNotificationHandler(ToolListChangedNotificationSchema, read);
    await read();
  }

  /** Connect to Moxxy's MCP server the way Claude does, from the options Moxxy passed. */
  async moxxyClient(): Promise<Client> {
    if (this.mcp) return this.mcp;
    const server = this.options.mcpServers?.moxxy;
    if (!server) throw new Error('Moxxy passed no MCP server');
    const client = new Client({ name: 'claude-code', version: '2.1.296' });
    await client.connect(new StreamableHTTPClientTransport(new URL(server.url), { requestInit: { headers: server.headers } }));
    this.mcp = client;
    return client;
  }

  private userMessage(text: string): ClaudeUserMessage {
    return { type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null, origin: { kind: 'human' } };
  }
}
