/**
 * A stand-in for `codex app-server`, the external boundary of the Codex agent
 * connection. It speaks the same newline JSON-RPC over the same two streams,
 * shaped after recorded 0.155.1 sessions: `thread/start` answers with the
 * thread as the person's config runs it, `turn/start` answers and then streams
 * `turn/started`, items and `turn/completed`, approvals are requests to Moxxy,
 * a goal starts its own turns until it is met, and Moxxy's tools are called
 * over Moxxy's MCP server with the real MCP client. What Codex does in a turn
 * is a scene the test writes.
 */
import { PassThrough } from 'node:stream';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { Inbox, readLines } from '@moxxy/agent-connection-kit';
import type { CodexConnection } from './codex-session.js';
import type { CodexApprovalPolicy, CodexApprovalsReviewer, CodexGoal, CodexGoalStatus, CodexSandboxPolicy, CodexUserInput } from './protocol.js';

/** Codex is a process of its own: it ends an interrupted turn a moment after Moxxy asked (0.180.0 took 6 ms). */
const ENDS_TURN_AFTER_MS = 6;

export interface FakeCodexTurn {
  readonly id: string;
  readonly threadId: string;
  readonly input: ReadonlyArray<CodexUserInput>;
  /** The person's words in this turn ('' for a turn a goal started). */
  readonly text: string;
  /** Set on a turn the goal started (the first one and each continuation). */
  readonly objective?: string;
  readonly thread: FakeThread;
  readonly server: FakeCodexServer;
  /** Aborted when Moxxy interrupts the turn. */
  readonly signal: AbortSignal;
  started(item: Record<string, unknown>): void;
  completed(item: Record<string, unknown>): void;
  /** An agent message, streamed as deltas and then completed. */
  say(text: string, extra?: Record<string, unknown>): void;
  /** A shell command; with `approval` Codex asks Moxxy first and returns the decision. */
  run(command: string, output: string, opts?: { readonly approval?: boolean; readonly reason?: string }): Promise<unknown>;
  request(method: string, params: Record<string, unknown>): Promise<unknown>;
  callMoxxyTool(name: string, args: Record<string, unknown>): Promise<{ content: unknown; isError?: boolean }>;
  usage(input: number, output: number, cached?: number, contextWindow?: number): void;
  goal(status: CodexGoalStatus): void;
  /** The next text Moxxy steers into this running turn (`turn/steer`). */
  steered(): Promise<string>;
}

/** A scene's failed turn; `errorInfo` is Codex's code for it (`usageLimitExceeded`). */
export type CodexScene = (turn: FakeCodexTurn) => Promise<void | { readonly status: 'failed'; readonly error: string; readonly errorInfo?: string }>;

export interface FakeThread {
  readonly id: string;
  readonly cwd: string;
  readonly ephemeral: boolean;
  readonly startParams: Record<string, unknown>;
  approvalPolicy: CodexApprovalPolicy;
  sandbox: CodexSandboxPolicy;
  /** Who answers its approvals: the person, or Codex's own reviewer (`auto_review`). */
  approvalsReviewer: CodexApprovalsReviewer;
  /** The reasoning summary asked of the model; `null` leaves it to the model's default. */
  summary: string | null;
  model: string;
  effort: string | null;
  serviceTier: string | null;
  collaborationMode: string;
  goal: CodexGoal | undefined;
  mcp: { readonly url: string; readonly headers: Record<string, string> } | undefined;
  /** Moxxy's tools as Codex read them when the thread opened; Codex 0.155 keeps that list for the thread. */
  moxxyTools: ReadonlyArray<string>;
  /**
   * Commands still running, by item id: a command item started and not yet
   * completed. Like Codex 0.155–0.163, interrupting a turn leaves its commands
   * running; only `thread/backgroundTerminals/terminate` (or closing) ends them.
   */
  readonly terminals: Map<string, FakeTerminal>;
  /** What the model said in the thread's turns; `thread/resume` sends it all back unless asked not to (`excludeTurns`), as Codex 0.155.1–0.172 do. */
  readonly history: string[];
}

/** A command Codex runs: the item that started it, where, and what it printed so far. */
interface FakeTerminal {
  readonly processId: string;
  readonly item: Readonly<Record<string, unknown>>;
  readonly turnId: unknown;
  printed: string;
}

export interface FakeCodexDefaults {
  readonly approvalPolicy?: CodexApprovalPolicy;
  readonly sandbox?: CodexSandboxPolicy;
  readonly model?: string;
  readonly effort?: string | null;
  readonly serviceTier?: string | null;
  readonly approvalsReviewer?: CodexApprovalsReviewer;
  /** `model_reasoning_summary` from the person's config; unset leaves the model's default. */
  readonly reasoningSummary?: string;
  /** `tools.update_plan.enabled` from the person's config; unset leaves Codex's default (off). */
  readonly planTool?: boolean;
  /** How many `thread/resume` calls fail first, as a Codex briefly unable to read its threads. */
  readonly resumeFailures?: number;
  /** Refuse `turn/steer`, as Codex does for a turn that cannot take more input. */
  readonly refuseSteer?: boolean;
  /** Refuse to end background commands and subagents' turns, or only the commands. */
  readonly refuseStop?: boolean | 'commands';
  /** Shorten the context first in every turn, before Codex has the message. */
  readonly shortensFirst?: boolean;
  /** A message a `UserPromptSubmit` hook of the person refuses: Codex 0.155.1 and 0.180.0 complete the turn, and neither take the message nor say why. */
  readonly refusedByHook?: string;
  /** Approval policies `thread/settings/update` refuses, as a later Codex that dropped one would. */
  readonly refusedApprovalPolicies?: ReadonlyArray<string>;
  /** Names of the person's own Codex skills, as `skills/list` reports them. */
  readonly ownSkills?: ReadonlyArray<string>;
  /** The person's own MCP servers, as `config/read` reports them under `mcp_servers`. */
  readonly mcpServers?: Readonly<Record<string, { readonly enabled: boolean }>>;
  /** `model/list` pages as Codex answers them, each `{ data, nextCursor }`. */
  readonly modelPages?: ReadonlyArray<{ readonly data: ReadonlyArray<unknown>; readonly nextCursor?: string | null }>;
}

/** The person's Codex install: every app-server Moxxy starts, and the threads it saved. */
export class FakeCodex {
  readonly servers: FakeCodexServer[] = [];
  /** Threads saved to disk, which a later process can `thread/resume`. */
  readonly saved = new Map<string, FakeThread>();
  threadCount = 0;
  turnCount = 0;
  processCount = 0;
  messageCount = 0;
  resumeFailures = 0;
  /** How many of the next `turn/start` calls fail, as a Codex briefly unable to begin a turn. */
  failTurnStarts = 0;
  /** In how many of the next turns Codex is still getting ready (it has just shortened its context) when Stop comes, so that it never puts the message into its conversation. */
  stillGettingReady = 0;
  /** A Codex that started but answers nothing, as one stuck on startup. */
  silent = false;

  constructor(
    readonly scene: CodexScene,
    readonly defaults: FakeCodexDefaults = {},
  ) {}

  /** What Moxxy calls to start `codex app-server`. */
  readonly start = async (opts: { readonly cwd: string }): Promise<CodexConnection> => {
    const server = new FakeCodexServer(this, opts.cwd);
    this.servers.push(server);
    return server.connection;
  };

  get last(): FakeCodexServer {
    const server = this.servers.at(-1);
    if (!server) throw new Error('Codex was never started');
    return server;
  }
}

export class FakeCodexServer {
  readonly requests: Array<{ readonly method: string; readonly params: Record<string, unknown> }> = [];
  /** Every answer this Codex gave, in order, as it went over the wire. */
  readonly answers: Array<{ readonly method: string; readonly line: string }> = [];
  readonly notifications: string[] = [];
  readonly threads = new Map<string, FakeThread>();
  private readonly subagents = new Map<string, FakeSubagent>();
  readonly connection: CodexConnection;
  closed = false;
  private readonly toMoxxy = new PassThrough();
  private readonly fromMoxxy = new PassThrough();
  private readonly pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>();
  private nextRequestId = 0;
  private active: { id: string; threadId: string; stop: AbortController; steers: Inbox<string> } | undefined;
  private readonly mcpClients: Client[] = [];

  constructor(
    private readonly codex: FakeCodex,
    readonly cwd: string,
  ) {
    readLines(this.fromMoxxy, (line) => void this.receive(line));
    this.connection = {
      readable: this.toMoxxy,
      writable: this.fromMoxxy,
      close: () => {
        if (this.closed) return;
        this.closed = true;
        this.active?.stop.abort();
        this.toMoxxy.end();
        for (const client of this.mcpClients) void client.close();
      },
    };
  }

  /** The lines this Codex answered requests with this method, in order. */
  answered(method: string): string[] {
    return this.answers.filter((a) => a.method === method).map((a) => a.line);
  }

  /** Every request Moxxy made with this method, in order. */
  sent(method: string): Array<Record<string, unknown>> {
    return this.requests.filter((r) => r.method === method).map((r) => r.params);
  }

  get thread(): FakeThread {
    const thread = [...this.threads.values()].at(-1);
    if (!thread) throw new Error('No thread was started');
    return thread;
  }

  /** The thread's approvals change without Moxxy asking (another client, a hook); Codex reports it as it does any change. */
  changeSettingsElsewhere(changes: {
    readonly approvalPolicy?: CodexApprovalPolicy;
    readonly sandbox?: CodexSandboxPolicy;
    readonly approvalsReviewer?: CodexApprovalsReviewer;
  }): void {
    const thread = this.thread;
    if (changes.approvalPolicy) thread.approvalPolicy = changes.approvalPolicy;
    if (changes.sandbox) thread.sandbox = changes.sandbox;
    if (changes.approvalsReviewer) thread.approvalsReviewer = changes.approvalsReviewer;
    this.notify('thread/settings/updated', { threadId: thread.id, threadSettings: threadSettingsOf(thread) });
  }

  /** Codex crashed: its stdout closes. */
  crash(): void {
    this.toMoxxy.end();
  }

  notify(method: string, params: Record<string, unknown>): void {
    this.noteTerminal(method, params);
    this.notifications.push(method);
    this.write({ method, params });
  }

  /** A subagent named `name` starts in this turn, the conversation's or another subagent's. */
  startSubagent(by: { readonly threadId: string; readonly id: string }, name: string): FakeSubagent {
    const subagent = new FakeSubagent(this, by, name, `thread-of-${name}`);
    this.subagents.set(subagent.threadId, subagent);
    subagent.start();
    return subagent;
  }

  subagent(name: string): FakeSubagent {
    const subagent = this.subagents.get(`thread-of-${name}`);
    if (!subagent) throw new Error(`Codex started no subagent ${name}`);
    return subagent;
  }

  newTurnId(): string {
    return `turn-${++this.codex.turnCount}`;
  }

  private terminalsOf(threadId: string): Map<string, FakeTerminal> | undefined {
    return (this.threads.get(threadId) ?? this.subagents.get(threadId))?.terminals;
  }

  private noteTerminal(method: string, params: Record<string, unknown>): void {
    const terminals = this.terminalsOf(String(params.threadId));
    if (!terminals) return;
    const item = params.item as { readonly type?: unknown; readonly id?: unknown } | undefined;
    if (method === 'item/commandExecution/outputDelta') {
      const terminal = terminals.get(String(params.itemId));
      if (terminal) terminal.printed += String(params.delta);
    } else if (item?.type === 'commandExecution' && typeof item.id === 'string') {
      if (method === 'item/started') terminals.set(item.id, { processId: String(++this.codex.processCount), item, turnId: params.turnId, printed: '' });
      else if (method === 'item/completed') terminals.delete(item.id);
    }
  }

  request(method: string, params: Record<string, unknown>): Promise<unknown> {
    const id = this.nextRequestId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.write({ id, method, params });
    });
  }

  private write(message: Record<string, unknown>): void {
    if (!this.toMoxxy.writableEnded) this.toMoxxy.write(`${JSON.stringify(message)}\n`);
  }

  private async receive(line: string): Promise<void> {
    const message = JSON.parse(line) as { id?: number; method?: string; params?: Record<string, unknown>; result?: unknown; error?: { message: string } };
    if (message.method === undefined) {
      const waiting = message.id === undefined ? undefined : this.pending.get(message.id);
      if (!waiting || message.id === undefined) return;
      this.pending.delete(message.id);
      if (message.error) waiting.reject(new Error(message.error.message));
      else waiting.resolve(message.result);
      return;
    }
    const params = message.params ?? {};
    this.requests.push({ method: message.method, params });
    if (message.id === undefined || this.codex.silent) return;
    try {
      const { result, after } = await this.handle(message.method, params);
      this.answers.push({ method: message.method, line: JSON.stringify({ id: message.id, result }) });
      this.write({ id: message.id, result });
      after?.();
    } catch (err) {
      this.write({ id: message.id, error: { code: -32600, message: err instanceof Error ? err.message : String(err) } });
    }
  }

  private async handle(method: string, params: Record<string, unknown>): Promise<{ result: unknown; after?: () => void }> {
    switch (method) {
      case 'initialize':
        return { result: { userAgent: 'moxxy/0.155.1', codexHome: '/home/me/.codex', platformFamily: 'unix', platformOs: 'macos' } };
      case 'thread/start': {
        const started = this.startThread(params);
        const thread = this.threads.get(String((started.result as { thread: { id: string } }).thread.id));
        if (thread) thread.moxxyTools = await this.readMoxxyTools(thread);
        return started;
      }
      case 'model/list': {
        // Codex's cursor is the offset of the next page's first model.
        const pages = this.codex.defaults.modelPages ?? [];
        const offset = typeof params.cursor === 'string' ? Number(params.cursor) : 0;
        let start = 0;
        const page = pages.find((candidate) => {
          const here = start === offset;
          start += candidate.data.length;
          return here;
        });
        if (!page) throw new Error(`no model/list page for cursor ${String(params.cursor)}`);
        return { result: page };
      }
      case 'config/read':
        return {
          result: {
            config: {
              model_reasoning_summary: this.codex.defaults.reasoningSummary ?? null,
              approvals_reviewer: this.codex.defaults.approvalsReviewer ?? 'user',
              approval_policy: this.codex.defaults.approvalPolicy ?? 'never',
              sandbox_mode: modeOfSandbox(this.codex.defaults.sandbox ?? { type: 'dangerFullAccess' }),
              tools: this.codex.defaults.planTool === undefined ? null : { update_plan: { enabled: this.codex.defaults.planTool } },
              mcp_servers: this.codex.defaults.mcpServers ?? {},
            },
          },
        };
      case 'thread/resume': {
        if (this.codex.resumeFailures < (this.codex.defaults.resumeFailures ?? 0)) {
          this.codex.resumeFailures += 1;
          throw new Error('failed to read the thread store');
        }
        const saved = this.codex.saved.get(String(params.threadId));
        if (!saved) throw new Error(`no rollout found for thread id ${String(params.threadId)}`);
        // As Codex 0.155 resumes a thread: the approval policy Moxxy set on it is kept, the sandbox is the person's config again.
        const thread: FakeThread = { ...saved, sandbox: this.codex.defaults.sandbox ?? { type: 'dangerFullAccess' }, mcp: mcpOf(params.config), moxxyTools: [] };
        thread.moxxyTools = await this.readMoxxyTools(thread);
        this.threads.set(thread.id, thread);
        return { result: threadResponse(thread, { withHistory: params.excludeTurns !== true }) };
      }
      case 'thread/settings/update': {
        const thread = this.threadOf(params);
        if (this.codex.defaults.refusedApprovalPolicies?.includes(String(params.approvalPolicy))) throw new Error(`unknown variant \`${String(params.approvalPolicy)}\``);
        if (params.approvalPolicy !== undefined) thread.approvalPolicy = params.approvalPolicy as CodexApprovalPolicy;
        if (params.sandboxPolicy !== undefined) thread.sandbox = params.sandboxPolicy as CodexSandboxPolicy;
        if (params.approvalsReviewer !== undefined) thread.approvalsReviewer = params.approvalsReviewer as CodexApprovalsReviewer;
        if (typeof params.summary === 'string') thread.summary = params.summary;
        if (typeof params.model === 'string') thread.model = params.model;
        if (typeof params.effort === 'string') thread.effort = params.effort;
        // `null` clears the tier back to Codex's standard one, which it calls `default`.
        if (params.serviceTier !== undefined) thread.serviceTier = (params.serviceTier as string | null) ?? 'default';
        const collaboration = params.collaborationMode as { mode?: string } | undefined;
        if (collaboration?.mode) thread.collaborationMode = collaboration.mode;
        return { result: {}, after: () => this.notify('thread/settings/updated', { threadId: thread.id, threadSettings: threadSettingsOf(thread) }) };
      }
      case 'turn/start': {
        if (this.codex.failTurnStarts > 0) {
          this.codex.failTurnStarts -= 1;
          throw new Error('could not begin the turn');
        }
        const thread = this.threadOf(params);
        if (this.active) throw new Error('a turn is already running');
        const id = `turn-${++this.codex.turnCount}`;
        const input = params.input as CodexUserInput[];
        return { result: { turn: { id, items: [], status: 'inProgress', error: null } }, after: () => void this.runTurn(thread, id, input) };
      }
      case 'turn/steer': {
        const active = this.active;
        if (this.codex.defaults.refuseSteer || !active || active.id !== params.expectedTurnId) throw new Error('no steerable turn');
        const text = (params.input as CodexUserInput[]).flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n');
        active.steers.push(text);
        return { result: { turnId: active.id } };
      }
      case 'turn/interrupt': {
        const subagent = this.subagents.get(String(params.threadId));
        if (subagent && subagent.id === params.turnId && this.codex.defaults.refuseStop !== true) return { result: {}, after: () => subagent.end('interrupted') };
        // A turn of a subagent, which a scene plays out itself.
        if (!subagent && !this.threads.has(String(params.threadId)) && !this.codex.defaults.refuseStop) return { result: {} };
        const interrupted = this.active;
        if (!interrupted || interrupted.id !== params.turnId) throw new Error('no active turn to interrupt');
        await new Promise((resolve) => setTimeout(resolve, ENDS_TURN_AFTER_MS));
        interrupted.stop.abort();
        return { result: {} };
      }
      case 'thread/goal/set': {
        const thread = this.threadOf(params);
        const objective = typeof params.objective === 'string' ? params.objective : undefined;
        // 0.155.1: a new objective on a met goal leaves it met and starts nothing; clear it first.
        if (thread.goal?.status === 'complete' && objective !== undefined) return { result: { goal: thread.goal } };
        thread.goal = { objective: objective ?? thread.goal?.objective ?? '', status: (params.status as CodexGoalStatus | undefined) ?? 'active' };
        const goal = thread.goal;
        return {
          result: { goal },
          after: () => {
            this.notify('thread/goal/updated', { threadId: thread.id, turnId: null, goal });
            if (goal.status === 'active' && !this.active) void this.runTurn(thread, `turn-${++this.codex.turnCount}`, [], goal.objective);
          },
        };
      }
      case 'thread/goal/clear': {
        const thread = this.threadOf(params);
        const cleared = thread.goal !== undefined;
        thread.goal = undefined;
        return { result: { cleared }, after: () => this.notify('thread/goal/cleared', { threadId: thread.id }) };
      }
      case 'skills/list': {
        const skills = (this.codex.defaults.ownSkills ?? []).map((name) => ({
          name,
          description: `The person's ${name}`,
          path: `/home/me/.codex/skills/${name}/SKILL.md`,
          scope: 'user',
          enabled: true,
          pluginId: null,
        }));
        const off = { name: 'switched-off', description: 'Turned off', path: '/home/me/.codex/skills/switched-off/SKILL.md', scope: 'user', enabled: false, pluginId: null };
        return { result: { data: [{ cwd: this.cwd, skills: [...skills, off], errors: [] }] } };
      }
      case 'thread/goal/get':
        return { result: { goal: this.threadOf(params).goal ?? null } };
      case 'thread/backgroundTerminals/list': {
        const terminals = [...this.terminalsAt(params)].map(([itemId, { processId, item }]) => ({
          itemId,
          processId,
          command: item.command,
          cwd: this.cwd,
          osPid: null,
          cpuPercent: null,
          rssKb: null,
        }));
        return { result: { data: terminals, nextCursor: null } };
      }
      case 'thread/backgroundTerminals/terminate': {
        if (this.codex.defaults.refuseStop) return { result: { terminated: false } };
        const running = [...this.terminalsAt(params).values()].find((terminal) => terminal.processId === params.processId);
        if (!running) return { result: { terminated: false } };
        const { item, turnId, printed } = running;
        const ended = { ...item, status: 'failed', aggregatedOutput: printed, exitCode: -1 };
        return { result: { terminated: true }, after: () => this.notify('item/completed', { threadId: params.threadId, turnId, item: ended }) };
      }
      default:
        throw new Error(`Method not found: ${method}`);
    }
  }

  private startThread(params: Record<string, unknown>): { result: unknown; after: () => void } {
    const { defaults } = this.codex;
    const id = `thread-${++this.codex.threadCount}`;
    const thread: FakeThread = {
      id,
      cwd: String(params.cwd ?? this.cwd),
      ephemeral: params.ephemeral === true,
      startParams: params,
      approvalPolicy: (params.approvalPolicy as CodexApprovalPolicy | undefined) ?? defaults.approvalPolicy ?? 'never',
      sandbox: sandboxFromMode(params.sandbox) ?? defaults.sandbox ?? { type: 'dangerFullAccess' },
      approvalsReviewer: defaults.approvalsReviewer ?? 'user',
      summary: defaults.reasoningSummary ?? null,
      model: typeof params.model === 'string' ? params.model : (defaults.model ?? 'gpt-6-luna'),
      effort: defaults.effort === undefined ? 'xhigh' : defaults.effort,
      serviceTier: defaults.serviceTier ?? 'default',
      collaborationMode: 'default',
      goal: undefined,
      mcp: mcpOf(params.config),
      moxxyTools: [],
      terminals: new Map(),
      history: [],
    };
    this.threads.set(id, thread);
    if (!thread.ephemeral) this.codex.saved.set(id, thread);
    return { result: threadResponse(thread), after: () => this.notify('thread/started', { thread: { id } }) };
  }

  private terminalsAt(params: Record<string, unknown>): Map<string, FakeTerminal> {
    return this.terminalsOf(String(params.threadId)) ?? this.threadOf(params).terminals;
  }

  private threadOf(params: Record<string, unknown>): FakeThread {
    const thread = this.threads.get(String(params.threadId));
    if (!thread) throw new Error(`thread not found: ${String(params.threadId)}`);
    return thread;
  }

  private async runTurn(thread: FakeThread, id: string, input: ReadonlyArray<CodexUserInput>, objective?: string): Promise<void> {
    const stop = new AbortController();
    const steers = new Inbox<string>();
    this.active = { id, threadId: thread.id, stop, steers };
    this.notify('turn/started', { threadId: thread.id, turn: { id, items: [], status: 'inProgress', error: null } });
    const stopped = new Promise<'stopped'>((resolve) => stop.signal.addEventListener('abort', () => resolve('stopped'), { once: true }));
    let outcome: Awaited<ReturnType<CodexScene>> | 'stopped';
    const turn = this.turn(thread, id, input, stop.signal, steers, objective);
    const ready = this.codex.stillGettingReady === 0;
    if (!ready) this.codex.stillGettingReady -= 1;
    if (!ready || this.codex.defaults.shortensFirst) {
      turn.started({ type: 'contextCompaction', id: `compact-${id}` });
      turn.usage(90_000, 700);
      turn.completed({ type: 'contextCompaction', id: `compact-${id}` });
    }
    const { refusedByHook } = this.codex.defaults;
    const refused = refusedByHook !== undefined && turn.text.includes(refusedByHook);
    if (ready && !refused && input.length > 0) this.took(thread.id, id, input);
    try {
      if (refused) outcome = undefined;
      else outcome = await (ready ? Promise.race([this.codex.scene(turn), stopped]) : stopped);
    } catch (err) {
      outcome = { status: 'failed', error: err instanceof Error ? err.message : String(err) };
    }
    this.active = undefined;
    if (this.closed) return;
    const status = stop.signal.aborted ? 'interrupted' : outcome && outcome !== 'stopped' ? outcome.status : 'completed';
    const error =
      outcome && outcome !== 'stopped' ? { message: outcome.error, codexErrorInfo: outcome.errorInfo ?? null, additionalDetails: null } : null;
    this.notify('turn/completed', { threadId: thread.id, turn: { id, items: [], status, error } });
    // A goal still open keeps going on its own, as Codex's goal runtime does.
    if (status === 'completed' && thread.goal?.status === 'active') {
      void this.runTurn(thread, `turn-${++this.codex.turnCount}`, [], thread.goal.objective);
    }
  }

  /** Codex put a message into its conversation (0.180.0 says so of one that starts a turn and of one steered into it). */
  private took(threadId: string, turnId: string, content: ReadonlyArray<CodexUserInput>): void {
    const item = { type: 'userMessage', id: `user-${++this.codex.messageCount}`, clientId: null, content };
    this.notify('item/started', { threadId, turnId, item });
    this.notify('item/completed', { threadId, turnId, item });
  }

  private turn(
    thread: FakeThread,
    id: string,
    input: ReadonlyArray<CodexUserInput>,
    signal: AbortSignal,
    steers: Inbox<string>,
    objective?: string,
  ): FakeCodexTurn {
    const base = { threadId: thread.id, turnId: id };
    const text = input.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n');
    const item = (method: 'item/started' | 'item/completed', it: Record<string, unknown>) => this.notify(method, { ...base, item: it });
    return {
      id,
      threadId: thread.id,
      input,
      text,
      ...(objective !== undefined ? { objective } : {}),
      thread,
      server: this,
      signal,
      steered: async () => {
        const said = await steers.next();
        this.took(thread.id, id, [{ type: 'text', text: said, text_elements: [] }]);
        return said;
      },
      started: (it) => item('item/started', it),
      completed: (it) => item('item/completed', it),
      say: (said, extra = {}) => {
        const itemId = `msg-${Math.random().toString(36).slice(2)}`;
        const item = { type: 'agentMessage', id: itemId, text: said, phase: 'final_answer', delivery: null, questions: null, ...extra };
        thread.history.push(said);
        this.notify('item/started', { ...base, item: { ...item, text: '' } });
        for (const delta of said.match(/.{1,8}/gs) ?? []) this.notify('item/agentMessage/delta', { ...base, itemId, delta });
        this.notify('item/completed', { ...base, item });
      },
      run: async (command, output, opts = {}) => {
        const itemId = `exec-${Math.random().toString(36).slice(2)}`;
        const wrapped = `/bin/zsh -lc '${command.replace(/'/g, `'\\''`)}'`;
        const execution = { type: 'commandExecution', id: itemId, command: wrapped, cwd: thread.cwd, status: 'inProgress', aggregatedOutput: null, exitCode: null };
        item('item/started', execution);
        let decision: unknown;
        // Codex's own reviewer answers in its place; Moxxy never hears of it.
        if (opts.approval && thread.approvalsReviewer !== 'user') decision = { decision: 'accept' };
        else if (opts.approval) {
          decision = await this.request('item/commandExecution/requestApproval', {
            ...base,
            itemId,
            reason: opts.reason ?? null,
            command: wrapped,
            cwd: thread.cwd,
            availableDecisions: ['accept', 'cancel'],
          });
          const answer = (decision as { decision?: unknown }).decision;
          if (answer !== 'accept' && answer !== 'acceptForSession') {
            item('item/completed', { ...execution, status: 'declined' });
            return decision;
          }
        }
        item('item/completed', { ...execution, status: 'completed', aggregatedOutput: output, exitCode: 0 });
        return decision;
      },
      request: (method, params) => this.request(method, { ...base, ...params }),
      callMoxxyTool: async (name, args) => {
        // A tool Moxxy lends behind its catalog is run the way the model runs it: through call_tool.
        const direct = thread.moxxyTools.includes(name);
        if (!direct && !thread.moxxyTools.includes('call_tool')) throw new Error(`Codex has no tool mcp__moxxy__${name}; it read ${JSON.stringify(thread.moxxyTools)}`);
        const client = await this.moxxyClient(thread);
        const result = await client.callTool(direct ? { name, arguments: args } : { name: 'call_tool', arguments: { name, arguments: args } });
        return { content: result.content, ...(result.isError ? { isError: true } : {}) };
      },
      usage: (inputTokens, outputTokens, cached = 0, contextWindow = 258_400) => {
        const last = { totalTokens: inputTokens + outputTokens, inputTokens, cachedInputTokens: cached, cacheWriteInputTokens: 0, outputTokens, reasoningOutputTokens: 0 };
        this.notify('thread/tokenUsage/updated', { ...base, tokenUsage: { total: last, last, modelContextWindow: contextWindow } });
      },
      goal: (status) => {
        if (!thread.goal) throw new Error('no goal is set');
        thread.goal = { ...thread.goal, status };
        this.notify('thread/goal/updated', { ...base, goal: thread.goal });
      },
    };
  }

  private async readMoxxyTools(thread: FakeThread): Promise<string[]> {
    if (!thread.mcp) return [];
    const { tools } = await (await this.moxxyClient(thread)).listTools();
    return tools.map((tool) => tool.name);
  }

  /** Connect to Moxxy's MCP server the way Codex does, from the thread config Moxxy passed. */
  private async moxxyClient(thread: FakeThread): Promise<Client> {
    if (!thread.mcp) throw new Error('Moxxy passed no MCP server in the thread config');
    const client = new Client({ name: 'codex-mcp-client', version: '0.155.1' });
    await client.connect(new StreamableHTTPClientTransport(new URL(thread.mcp.url), { requestInit: { headers: thread.mcp.headers } }));
    this.mcpClients.push(client);
    return client;
  }
}

/**
 * A subagent, shaped after recorded 0.180.0 sessions: it works in a thread of its own, and its start, more
 * work and end are activity items in the turn that started it. A command it leaves running goes on once it is done or
 * interrupted: Codex lists it, ends it and reports its output and end in the subagent's thread.
 */
export class FakeSubagent {
  /** The turn it works in, or worked in last. */
  id = '';
  readonly terminals = new Map<string, FakeTerminal>();

  constructor(
    private readonly server: FakeCodexServer,
    private readonly by: { readonly threadId: string; readonly id: string },
    private readonly name: string,
    readonly threadId: string,
  ) {}

  start(kind: 'started' | 'interacted' = 'started'): void {
    this.activity(kind);
    this.id = this.server.newTurnId();
    this.server.notify('turn/started', { threadId: this.threadId, turn: { id: this.id, items: [], status: 'inProgress', error: null } });
  }

  /** It runs a command, which goes on until it ends by itself (`ends`) or Codex is asked to end it. */
  runs(itemId: string, command: string): void {
    this.item('item/started', { type: 'commandExecution', id: itemId, command: `/bin/zsh -lc '${command}'`, cwd: this.server.cwd, status: 'inProgress', aggregatedOutput: null, exitCode: null });
  }

  prints(itemId: string, delta: string): void {
    const { turnId } = this.terminal(itemId);
    this.server.notify('item/commandExecution/outputDelta', { threadId: this.threadId, turnId, itemId, delta });
  }

  ends(itemId: string): void {
    const { item, turnId, printed } = this.terminal(itemId);
    this.server.notify('item/completed', { threadId: this.threadId, turnId, item: { ...item, status: 'completed', aggregatedOutput: printed, exitCode: 0 } });
  }

  /** Its answer, and the end of its turn. */
  answers(text: string): void {
    this.item('item/completed', { type: 'agentMessage', id: `msg-${this.id}`, text, phase: 'final_answer', delivery: null, questions: null });
    this.activity('completed');
    this.end('completed');
  }

  end(status: 'completed' | 'interrupted'): void {
    this.server.notify('turn/completed', { threadId: this.threadId, turn: { id: this.id, items: [], status, error: null } });
  }

  private terminal(itemId: string): FakeTerminal {
    const terminal = this.terminals.get(itemId);
    if (!terminal) throw new Error(`${this.name} runs no ${itemId}`);
    return terminal;
  }

  private item(method: 'item/started' | 'item/completed', item: Record<string, unknown>): void {
    this.server.notify(method, { threadId: this.threadId, turnId: this.id, item });
  }

  private activity(kind: string): void {
    const item = { type: 'subAgentActivity', id: `act-${this.name}-${kind}-${this.id}`, kind, agentThreadId: this.threadId, agentPath: `/root/${this.name}` };
    this.server.notify('item/started', { threadId: this.by.threadId, turnId: this.by.id, item });
    this.server.notify('item/completed', { threadId: this.by.threadId, turnId: this.by.id, item });
  }
}

function threadResponse(thread: FakeThread, opts: { readonly withHistory?: boolean } = {}): Record<string, unknown> {
  const turns = thread.history.map((text, n) => ({ id: `turn-history-${n}`, status: 'completed', items: [{ type: 'agentMessage', id: `msg-history-${n}`, text }] }));
  return {
    thread: { id: thread.id, ...(opts.withHistory ? { turns } : {}) },
    model: thread.model,
    modelProvider: 'openai',
    cwd: thread.cwd,
    approvalPolicy: thread.approvalPolicy,
    sandbox: thread.sandbox,
    approvalsReviewer: thread.approvalsReviewer,
    reasoningEffort: thread.effort,
    serviceTier: thread.serviceTier,
    instructionSources: [],
  };
}

/** The thread's settings as Codex 0.155 reports them in `thread/settings/updated`. */
function threadSettingsOf(thread: FakeThread): Record<string, unknown> {
  return {
    cwd: thread.cwd,
    approvalPolicy: thread.approvalPolicy,
    approvalsReviewer: thread.approvalsReviewer,
    sandboxPolicy: thread.sandbox,
    activePermissionProfile: null,
    model: thread.model,
    modelProvider: 'openai',
    serviceTier: thread.serviceTier,
    effort: thread.effort,
    summary: thread.summary,
    collaborationMode: { mode: thread.collaborationMode, settings: { model: thread.model, reasoning_effort: thread.effort, developer_instructions: null } },
    personality: null,
  };
}

function modeOfSandbox(sandbox: CodexSandboxPolicy): string {
  if (sandbox.type === 'readOnly') return 'read-only';
  if (sandbox.type === 'workspaceWrite') return 'workspace-write';
  return 'danger-full-access';
}

function sandboxFromMode(mode: unknown): CodexSandboxPolicy | undefined {
  if (mode === 'read-only') return { type: 'readOnly', networkAccess: false };
  if (mode === 'danger-full-access') return { type: 'dangerFullAccess' };
  if (mode === 'workspace-write') return { type: 'workspaceWrite' };
  return undefined;
}

function mcpOf(config: unknown): FakeThread['mcp'] {
  const servers = (config as { mcp_servers?: Record<string, { url?: string; http_headers?: Record<string, string> }> } | undefined)?.mcp_servers;
  const moxxy = servers ? servers.moxxy : undefined;
  return moxxy && typeof moxxy.url === 'string' ? { url: moxxy.url, headers: moxxy.http_headers ?? {} } : undefined;
}
