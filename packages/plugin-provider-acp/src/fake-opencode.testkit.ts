/**
 * A stand-in for `opencode acp`, the external boundary of the OpenCode agent
 * connection. It speaks JSON-RPC 2.0 lines over the same two streams, shaped
 * after recorded 1.18.35 sessions: `session/new` answers with the session's
 * settings, `session/prompt` streams `session/update` notifications and then
 * answers with the stop reason and usage, permission asks are requests to
 * Moxxy, `session/load` replays the saved history before it answers, and
 * Moxxy's tools are called over Moxxy's MCP server with the real MCP client.
 * What OpenCode does in a turn is a scene the test writes.
 */
import { createHash, randomBytes } from 'node:crypto';
import { EventEmitter, on } from 'node:events';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { pathToFileURL } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { ResourceListChangedNotificationSchema, ToolListChangedNotificationSchema } from '@modelcontextprotocol/sdk/types.js';
import { readLines } from '@moxxy/agent-connection-kit';
import { z } from 'zod/v3';
import type { AcpConnection } from './start-agent.js';
import { openCodeFeed } from './opencode-feed.js';
import type { OpenCodePlugin } from './opencode-plugin.js';
import type { AcpContentBlock, AcpPermissionOutcome, AcpToolKind, AcpUsage } from './protocol.js';
import type { AgentRules, OpenCodeRule } from './rules.js';

export interface FakeModel {
  readonly id: string;
  readonly efforts?: ReadonlyArray<string>;
}

export interface FakeOpenCodeDefaults {
  readonly model?: string;
  readonly mode?: string;
  readonly models?: ReadonlyArray<FakeModel>;
  /**
   * The rules OpenCode reports, per agent; `null` when it cannot say. By
   * default the person set OpenCode to ask before edits and commands.
   */
  readonly rules?: Readonly<Record<string, ReadonlyArray<OpenCodeRule>>> | null;
  /** Every agent's rules are read at once, as OpenCode 2 reports them; else only those of the agents asked for. */
  readonly listsAgents?: boolean;
  /** Names of the person's own OpenCode skills, announced with its commands as a session opens. */
  readonly ownSkills?: ReadonlyArray<string>;
  /** The person's home folder, whose skill folders OpenCode reads itself; none by default. */
  readonly home?: string;
  /** The person's own MCP servers that are on, as `opencode debug config` reports them. */
  readonly mcpServers?: ReadonlyArray<string>;
  /**
   * Serve OpenCode's HTTP API beside ACP, as `opencode acp --port` does with
   * background subagents on, behind a password: its event stream, session
   * abort, its agents' rules, and what its subagents ask.
   */
  readonly api?: boolean;
  /**
   * Run Moxxy's plugin, as an OpenCode 2 Moxxy starts does: the folder the
   * plugin is put in. The server's `plugins` gives it what happens there.
   */
  readonly pluginHome?: string;
  /** Take the skills of an MCP server among its own, as OpenCode 2 does (opencode.ai/docs/skills). */
  readonly takesSkills?: boolean;
}

/** OpenCode 1.18's answer to `session/load` that fails, whether or not the session exists. */
const SERVICE_FAILURE = { code: -32603, message: 'Internal error: OpenCode service failure', data: { service: 'session' } };
/** A stand-in for the model's time to answer, between OpenCode's HTTP events and what it says next over ACP. */
const MODEL_LATENCY_MS = 30;
/** How long the agent waits for a Moxxy tool. */
const TOOL_TIMEOUT_MS = 600_000;

/** What an agent that takes skills from an MCP server asks it for (skills.extensions.modelcontextprotocol.io). */
const SKILL_LIST = z.object({
  skills: z.array(z.object({ frontmatter: z.object({ name: z.string() }).passthrough(), resources: z.array(z.object({ uri: z.string(), digest: z.string() })) })),
});

/** OpenCode 1.18's own rules for the build agent, abridged: everything allowed. */
export const OPENCODE_DEFAULT_RULES: ReadonlyArray<OpenCodeRule> = [
  { permission: '*', pattern: '*', action: 'allow' },
  { permission: 'doom_loop', pattern: '*', action: 'ask' },
  { permission: 'external_directory', pattern: '*', action: 'ask' },
];

const ASKING_RULES: ReadonlyArray<OpenCodeRule> = [
  ...OPENCODE_DEFAULT_RULES,
  { permission: 'edit', pattern: '*', action: 'ask' },
  { permission: 'bash', pattern: '*', action: 'ask' },
];

export interface FakeSession {
  readonly id: string;
  readonly cwd: string;
  model: string;
  mode: string;
  effort: string | undefined;
  mcp: { readonly url: string; readonly headers: Record<string, string> } | undefined;
  /**
   * The Moxxy tools as OpenCode read them: once when the session opens, again
   * only when Moxxy says the list changed. The model can call nothing else.
   */
  moxxyTools: ReadonlyArray<string>;
  /** What Moxxy's MCP server says of itself, which OpenCode puts in its prompt. */
  moxxyInstructions?: string;
  /** The Moxxy skills OpenCode has among its own, by name; read again when Moxxy says they changed. */
  moxxySkills: ReadonlyMap<string, { readonly uri: string; readonly digest: string }>;
  /** The texts of the skills it opened, by digest: it opens one it has read from here. */
  readonly openedSkills: Map<string, string>;
  /** The read of the Moxxy tools or skills in flight, if any. */
  reading?: Promise<void>;
  /** What a later `session/load` replays: the updates this session sent. */
  readonly history: Array<Record<string, unknown>>;
}

export interface ToolOptions {
  /** The title OpenCode shows once the input is known (the command, the file). */
  readonly title?: string;
  /** Ask Moxxy first, as OpenCode does for an `ask` rule. */
  readonly ask?: boolean;
  /**
   * A path outside the project the call works in. OpenCode's own rules ask
   * about it first (`external_directory`), even on its defaults.
   */
  readonly outside?: string;
  readonly fails?: string;
}

export interface FakeTurn {
  readonly session: FakeSession;
  readonly server: FakeOpenCodeServer;
  readonly prompt: ReadonlyArray<AcpContentBlock>;
  /** The text of the prompt. */
  readonly text: string;
  /** Aborted when Moxxy cancels the prompt. */
  readonly signal: AbortSignal;
  say(text: string): void;
  think(text: string): void;
  /**
   * One of OpenCode's own tools. With `ask` OpenCode asks Moxxy first and,
   * when refused, reports the call failed; the scene should then end the turn,
   * as OpenCode does.
   */
  tool(name: string, kind: AcpToolKind, input: Record<string, unknown>, output: string, opts?: ToolOptions): Promise<{ readonly allowed: boolean; readonly answer?: AcpPermissionOutcome }>;
  callMoxxyTool(name: string, args: Record<string, unknown>): Promise<{ content: unknown; isError?: boolean }>;
  /** OpenCode 2's own skill tool with a skill of Moxxy's. Resolves with the text the model reads. */
  openMoxxySkill(name: string): Promise<string>;
  usage(usage: AcpUsage): void;
  /**
   * OpenCode's `task` tool with `background: true` (1.19): the subagent works
   * on in a session of its own after the turn moves on, reported only on the
   * HTTP API; once it ends OpenCode prompts the conversation's session itself
   * with its result. Resolves with the subagent's session id once started.
   */
  background(task: FakeBackgroundTask): Promise<string>;
  /** OpenCode's `task` tool as it runs by default: the turn waits for the subagent, whose steps only the HTTP API reports. */
  subagent(task: FakeSubagentTask): Promise<void>;
  /**
   * What an OpenCode 2 subagent does, which works on after the turn: by the
   * rules of its own agent OpenCode may ask about it, as the conversation's
   * session, and it reports nothing else. Resolves with whether it ran.
   */
  helperTool(agent: string, name: string, kind: AcpToolKind, input: Record<string, unknown>): Promise<boolean>;
}

export interface FakeSubagentTask {
  readonly description: string;
  readonly prompt: string;
  readonly agent?: string;
  /** What the subagent does; returns its answer. */
  readonly work: (child: FakeChild) => Promise<string>;
}

export interface FakeBackgroundTask extends FakeSubagentTask {
  /** What OpenCode says in the turn it starts itself once the subagent finished. */
  readonly then?: (turn: FakeOwnTurn) => Promise<void> | void;
}

/** A subagent's session, as the HTTP API reports it. */
export interface FakeChild {
  readonly id: string;
  /** Aborted when its session is aborted (`POST /session/{id}/abort`, or the conversation's session cancelled). */
  readonly signal: AbortSignal;
  tool(name: string, input: Record<string, unknown>, output: string): void;
  /**
   * A tool the rules of the subagent's own agent decide about. OpenCode 1 asks
   * on the HTTP API only and waits for the answer there; refused with words,
   * the subagent reads them (`feedback`).
   */
  ruledTool(name: string, input: Record<string, unknown>, opts?: { readonly outside?: string }): Promise<{ readonly allowed: boolean; readonly feedback?: string }>;
  say(text: string): void;
}

/** What a subagent of OpenCode 1 asks, as `permission.asked` and `GET /permission` give it. */
interface FakeAsk {
  readonly info: { readonly id: string; readonly sessionID: string; readonly permission: string; readonly patterns: ReadonlyArray<string>; readonly metadata: Record<string, unknown>; readonly always: ReadonlyArray<string>; readonly tool: { readonly messageID: string; readonly callID: string } };
  readonly settle: (answer: { readonly allowed: boolean; readonly feedback?: string }) => void;
}

/** A turn OpenCode starts by itself: its ACP updates arrive outside any `session/prompt`. */
export interface FakeOwnTurn {
  say(text: string): void;
  think(text: string): void;
}

/** How a turn ends other than well: with an error, or, as OpenCode 2 ends one whose ask was refused, as cancelled. */
export type OpenCodeScene = (turn: FakeTurn) => Promise<void | { readonly error: { readonly code: number; readonly message: string } } | { readonly stopReason: 'cancelled' }>;

const DEFAULT_MODELS: ReadonlyArray<FakeModel> = [
  { id: 'opencode/big-pickle' },
  { id: 'opencode/space-bunny-free', efforts: ['low', 'medium', 'high', 'xhigh', 'max', 'default'] },
  { id: 'openai/gpt-6-luna', efforts: ['none', 'low', 'medium', 'high', 'xhigh'] },
];

/** The person's OpenCode install: every `opencode acp` Moxxy starts, and the sessions it saved. */
export class FakeOpenCode {
  readonly servers: FakeOpenCodeServer[] = [];
  readonly saved = new Map<string, FakeSession>();
  sessionCount = 0;
  promptCount = 0;
  /** How many of the next `session/load` calls fail, as an OpenCode briefly unable to read its sessions. */
  loadFailures = 0;
  /** The request OpenCode never answers, as one stuck on it. */
  stuckOn: string | undefined;
  /** Which starts, counted from 1, end before OpenCode answers anything: its own server could not open the database. */
  readonly startsThatEnd = new Set<number>();
  /** What happens elsewhere while the next OpenCode starts. */
  whileStarting: (() => Promise<unknown>) | undefined;

  constructor(
    readonly scene: OpenCodeScene,
    readonly defaults: FakeOpenCodeDefaults = {},
  ) {}

  get models(): ReadonlyArray<FakeModel> {
    return this.defaults.models ?? DEFAULT_MODELS;
  }

  /** What Moxxy calls to start `opencode acp`. */
  readonly start = async (opts: { readonly cwd: string; readonly env?: Readonly<Record<string, string>> }): Promise<AcpConnection> => {
    const server = new FakeOpenCodeServer(this, opts.cwd, opts.env ?? {});
    this.servers.push(server);
    await this.whileStarting?.();
    if (this.startsThatEnd.has(this.servers.length)) {
      server.connection.close();
      return server.connection;
    }
    if (this.defaults.pluginHome) return server.withPlugin(this.defaults.pluginHome);
    return this.defaults.api ? server.serve() : server.connection;
  };

  /** What Moxxy reads to learn how OpenCode runs. */
  readonly readRules = async ({ agents }: { readonly cwd: string; readonly agents: ReadonlyArray<string> }): Promise<AgentRules> => {
    this.rulesRead.push(...agents);
    const { rules, listsAgents = false } = this.defaults;
    if (rules === null) return new Map();
    if (!rules) return new Map(agents.map((agent) => [agent, ASKING_RULES]));
    return new Map(Object.entries(rules).filter(([agent]) => listsAgents || agents.includes(agent)));
  };

  readonly rulesRead: string[] = [];

  readonly readMcpServers = async (): Promise<ReadonlyArray<string> | undefined> => this.defaults.mcpServers ?? [];

  get last(): FakeOpenCodeServer {
    const server = this.servers.at(-1);
    if (!server) throw new Error('OpenCode was never started');
    return server;
  }
}

export class FakeOpenCodeServer {
  readonly requests: Array<{ readonly method: string; readonly params: Record<string, unknown> }> = [];
  readonly sessions = new Map<string, FakeSession>();
  readonly connection: AcpConnection;
  /** The agents whose rules Moxxy had asked for when it started this one. */
  readonly rulesReadBefore: ReadonlyArray<string>;
  /** How Moxxy answered each permission ask, in order. */
  readonly permissionAnswers: AcpPermissionOutcome[] = [];
  closed = false;
  /** What runs its plugins, given one with `pluginHome`. */
  readonly plugins = new FakePluginHost();
  private readonly toMoxxy = new PassThrough();
  private readonly fromMoxxy = new PassThrough();
  private readonly pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>();
  private nextRequestId = 0;
  private active: { readonly sessionId: string; readonly stop: AbortController } | undefined;
  private readonly mcpClients: Client[] = [];
  private readonly moxxyClients = new Map<string, Client>();
  /** OpenCode's HTTP API, when it serves one. */
  private http: Server | undefined;
  private readonly password = randomBytes(8).toString('hex');
  private readonly streams = new Set<ServerResponse>();
  /** Subagent sessions still working, by id: aborting one stops it. */
  private readonly children = new Map<string, { readonly parent: string; readonly stop: AbortController }>();
  private childCount = 0;
  /** What subagents ask on the HTTP API and wait for, by the ask's id. */
  private readonly asks = new Map<string, FakeAsk>();
  private askCount = 0;
  /** How Moxxy answered them, in order. */
  readonly askReplies: Array<Record<string, unknown>> = [];
  /** Every HTTP request Moxxy made, as `METHOD /path`, and how many were refused for a wrong password. */
  readonly httpRequests: string[] = [];
  refusedHttp = 0;
  /** What the subagents' work settled on: how each one ended. */
  readonly childEnds = new Map<string, 'completed' | 'aborted'>();

  constructor(
    private readonly opencode: FakeOpenCode,
    readonly cwd: string,
    readonly env: Readonly<Record<string, string>>,
  ) {
    this.rulesReadBefore = [...opencode.rulesRead];
    readLines(this.fromMoxxy, (line) => void this.receive(line));
    this.connection = {
      readable: this.toMoxxy,
      writable: this.fromMoxxy,
      close: () => {
        if (this.closed) return;
        this.closed = true;
        this.active?.stop.abort();
        for (const child of this.children.values()) child.stop.abort();
        this.toMoxxy.end();
        for (const client of this.mcpClients) void client.close();
        for (const stream of this.streams) stream.end();
        this.streams.clear();
        this.http?.close();
      },
    };
  }

  /** Serve the HTTP API on a free port; the connection carries where and how to reach it. */
  async serve(): Promise<AcpConnection> {
    const server = createServer((req, res) => this.serveHttp(req, res));
    this.http = server;
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const authorization = `Basic ${Buffer.from(`opencode:${this.password}`).toString('base64')}`;
    return { ...this.connection, api: { url: `http://127.0.0.1:${port}`, authorization } };
  }

  /** Run Moxxy's plugin, which reports to the feed the connection carries. */
  async withPlugin(home: string): Promise<AcpConnection> {
    const { feed, plugin, close } = await openCodeFeed({ pluginHome: home });
    await this.plugins.load(plugin);
    const { connection } = this;
    return {
      ...connection,
      feed,
      close: () => {
        connection.close();
        this.plugins.unload();
        close();
      },
    };
  }

  /** How many event streams are open now. */
  get eventStreams(): number {
    return this.streams.size;
  }

  /** The event streams break off; Moxxy has to connect again. */
  dropEventStreams(): void {
    for (const stream of this.streams) stream.end();
    this.streams.clear();
  }

  /** One event on every open stream, shaped as OpenCode 1.19 sends it. */
  emit(type: string, properties: Record<string, unknown>): void {
    for (const stream of this.streams) if (!stream.writableEnded) stream.write(`data: ${JSON.stringify({ type, properties })}\n\n`);
  }

  private serveHttp(req: IncomingMessage, res: ServerResponse): void {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (req.headers.authorization !== `Basic ${Buffer.from(`opencode:${this.password}`).toString('base64')}`) {
      this.refusedHttp += 1;
      res.writeHead(401).end();
      return;
    }
    this.httpRequests.push(`${req.method} ${url.pathname}`);
    if (req.method === 'GET' && url.pathname === '/event') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify({ type: 'server.connected', properties: {} })}\n\n`);
      this.streams.add(res);
      res.on('close', () => this.streams.delete(res));
      return;
    }
    const asked = /^\/session\/([^/]+)$/.exec(url.pathname);
    if (req.method === 'GET' && asked) {
      const id = decodeURIComponent(asked[1] ?? '');
      const saved = this.opencode.saved.get(id);
      const missing = { name: 'NotFoundError', data: { message: `Session not found: ${id}` } };
      res.writeHead(saved ? 200 : 404, { 'Content-Type': 'application/json' }).end(JSON.stringify(saved ? { id, directory: saved.cwd } : missing));
      return;
    }
    const abort = /^\/session\/([^/]+)\/abort$/.exec(url.pathname);
    if (req.method === 'POST' && abort) {
      const child = this.children.get(decodeURIComponent(abort[1] ?? ''));
      child?.stop.abort();
      res.writeHead(200, { 'Content-Type': 'application/json' }).end('true');
      return;
    }
    if (req.method === 'GET' && url.pathname === '/agent') {
      const { rules } = this.opencode.defaults;
      if (rules === null) return void res.writeHead(500).end();
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(Object.entries(rules ?? {}).map(([name, permission]) => ({ name, mode: 'all', permission }))));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/permission') {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify([...this.asks.values()].map(({ info }) => info)));
      return;
    }
    const reply = /^\/permission\/([^/]+)\/reply$/.exec(url.pathname);
    if (req.method === 'POST' && reply) {
      let body = '';
      req.on('data', (chunk: Buffer) => (body += String(chunk)));
      req.on('end', () => {
        const known = this.replyToAsk(decodeURIComponent(reply[1] ?? ''), JSON.parse(body) as { reply: string; message?: string });
        res.writeHead(known ? 200 : 404, { 'Content-Type': 'application/json' }).end(String(known));
      });
      return;
    }
    res.writeHead(404).end();
  }

  /** OpenCode 1.19 takes one refusal as the answer to everything else that subagent asks; only the refused call gets the words. */
  private replyToAsk(id: string, answer: { readonly reply: string; readonly message?: string }): boolean {
    const ask = this.asks.get(id);
    if (!ask) return false;
    this.askReplies.push({ ...answer });
    const settle = (settled: FakeAsk, result: { readonly allowed: boolean; readonly feedback?: string }) => {
      this.asks.delete(settled.info.id);
      this.emit('permission.replied', { sessionID: settled.info.sessionID, requestID: settled.info.id, reply: answer.reply });
      settled.settle(result);
    };
    settle(ask, { allowed: answer.reply !== 'reject', ...(answer.message ? { feedback: answer.message } : {}) });
    if (answer.reply === 'reject') for (const other of [...this.asks.values()]) if (other.info.sessionID === ask.info.sessionID) settle(other, { allowed: false });
    return true;
  }

  /** A subagent asks and waits: on the event stream, and in the list of what waits. */
  private askFromChild(sessionID: string, callID: string, permission: string, metadata: Record<string, unknown>): Promise<{ readonly allowed: boolean; readonly feedback?: string }> {
    return new Promise((settle) => {
      const info = { id: `per_${++this.askCount}`, sessionID, permission, patterns: ['*'], metadata, always: ['*'], tool: { messageID: `msg_${callID}`, callID } };
      this.asks.set(info.id, { info, settle });
      this.emit('permission.asked', info);
    });
  }

  /** OpenCode 1.19 cancels the background subagents of a session it is told to cancel. */
  private cancelChildren(sessionId: string): void {
    for (const child of this.children.values()) if (child.parent === sessionId) child.stop.abort();
  }

  /** Every request or notification Moxxy sent with this method, in order. */
  sent(method: string): Array<Record<string, unknown>> {
    return this.requests.filter((r) => r.method === method).map((r) => r.params);
  }

  get session(): FakeSession {
    const session = [...this.sessions.values()].at(-1);
    if (!session) throw new Error('No session was started');
    return session;
  }

  /** OpenCode crashed: its stdout closes. */
  crash(): void {
    this.toMoxxy.end();
  }

  /** OpenCode 1.18 lists its commands, its skills among them, right after it answers for a session. */
  private announceCommands(session: FakeSession): void {
    const names = ['init', 'review', ...(this.opencode.defaults.ownSkills ?? [])];
    setImmediate(() =>
      this.update(session, { sessionUpdate: 'available_commands_update', availableCommands: names.map((name) => ({ name, description: `The ${name} command` })) }, false),
    );
  }

  update(session: FakeSession, update: Record<string, unknown>, record = true): void {
    if (record) session.history.push(update);
    this.write({ method: 'session/update', params: { sessionId: session.id, update } });
  }

  request(method: string, params: Record<string, unknown>): Promise<unknown> {
    const id = this.nextRequestId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.write({ id, method, params });
    });
  }

  private write(message: Record<string, unknown>): void {
    if (!this.toMoxxy.writableEnded) this.toMoxxy.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  }

  private async receive(line: string): Promise<void> {
    const message = JSON.parse(line) as {
      jsonrpc?: string;
      id?: number;
      method?: string;
      params?: Record<string, unknown>;
      result?: unknown;
      error?: { message: string };
    };
    if (message.jsonrpc !== '2.0') throw new Error('ACP messages carry "jsonrpc": "2.0"');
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
    if (message.id === undefined) {
      if (message.method === 'session/cancel') {
        if (this.active && this.active.sessionId === params.sessionId) this.active.stop.abort();
        this.cancelChildren(String(params.sessionId));
      }
      return;
    }
    if (message.method === this.opencode.stuckOn) return;
    try {
      this.write({ id: message.id, result: await this.handle(message.method, params) });
    } catch (err) {
      const rpc = err as { code?: number; message?: string; data?: unknown };
      this.write({ id: message.id, error: { code: typeof rpc.code === 'number' ? rpc.code : -32603, message: rpc.message ?? String(err), ...(rpc.data === undefined ? {} : { data: rpc.data }) } });
    }
  }

  private async handle(method: string, params: Record<string, unknown>): Promise<unknown> {
    switch (method) {
      case 'initialize':
        return {
          protocolVersion: 1,
          agentCapabilities: {
            loadSession: true,
            mcpCapabilities: { http: true, sse: true },
            promptCapabilities: { image: true, embeddedContext: true },
            sessionCapabilities: { close: {}, fork: {}, list: {}, resume: {} },
          },
          authMethods: [{ id: 'opencode-login', name: 'Login with opencode', description: 'Run `opencode auth login` in the terminal' }],
          agentInfo: { name: 'OpenCode', version: '1.18.35' },
        };
      case 'session/new': {
        const { defaults } = this.opencode;
        const session: FakeSession = {
          id: `ses_${++this.opencode.sessionCount}`,
          cwd: String(params.cwd),
          model: defaults.model ?? 'opencode/big-pickle',
          mode: defaults.mode ?? 'build',
          effort: undefined,
          mcp: mcpOf(params.mcpServers),
          moxxyTools: [],
          moxxySkills: new Map(),
          openedSkills: new Map(),
          history: [],
        };
        await this.connectMoxxy(session);
        this.sessions.set(session.id, session);
        this.opencode.saved.set(session.id, session);
        this.announceCommands(session);
        return { sessionId: session.id, configOptions: this.configOptions(session) };
      }
      case 'session/load': {
        const saved = this.opencode.saved.get(String(params.sessionId));
        if (this.opencode.loadFailures > 0 || !saved) {
          this.opencode.loadFailures = Math.max(0, this.opencode.loadFailures - 1);
          throw Object.assign(new Error(SERVICE_FAILURE.message), SERVICE_FAILURE);
        }
        const session: FakeSession = { ...saved, mcp: mcpOf(params.mcpServers), moxxyTools: [], moxxySkills: new Map(), history: saved.history };
        await this.connectMoxxy(session);
        this.sessions.set(session.id, session);
        // OpenCode replays the whole conversation before it answers.
        for (const update of saved.history) this.update(session, update, false);
        this.announceCommands(session);
        return { configOptions: this.configOptions(session) };
      }
      case 'session/set_config_option': {
        const session = this.sessionOf(params);
        const value = String(params.value);
        const option = this.configOptions(session).find((o) => o.id === params.configId);
        if (!option) throw Object.assign(new Error(`Unknown config option: ${String(params.configId)}`), { code: -32602 });
        if (!option.options.some((o) => o.value === value)) throw Object.assign(new Error(`Invalid value for ${option.id}: ${value}`), { code: -32602 });
        if (option.id === 'model') {
          session.model = value;
          session.effort = this.efforts(session) ? 'low' : undefined;
        } else if (option.id === 'mode') session.mode = value;
        else if (option.id === 'effort') session.effort = value;
        return { configOptions: this.configOptions(session) };
      }
      case 'session/prompt':
        return this.prompt(this.sessionOf(params), (params.prompt ?? []) as AcpContentBlock[]);
      default:
        throw Object.assign(new Error(`Method not found: ${method}`), { code: -32601 });
    }
  }

  private efforts(session: FakeSession): ReadonlyArray<string> | undefined {
    return this.opencode.models.find((m) => m.id === session.model)?.efforts;
  }

  private configOptions(session: FakeSession): Array<{ id: string; category: string; type: 'select'; currentValue: string; options: Array<{ value: string; name: string }> }> {
    const efforts = this.efforts(session);
    return [
      { id: 'model', category: 'model', type: 'select', currentValue: session.model, options: this.opencode.models.map((m) => ({ value: m.id, name: m.id })) },
      ...(efforts && session.effort
        ? [{ id: 'effort', category: 'thought_level', type: 'select' as const, currentValue: session.effort, options: efforts.map((e) => ({ value: e, name: e })) }]
        : []),
      { id: 'mode', category: 'mode', type: 'select', currentValue: session.mode, options: [{ value: 'build', name: 'build' }, { value: 'plan', name: 'plan' }] },
    ];
  }

  private sessionOf(params: Record<string, unknown>): FakeSession {
    const session = this.sessions.get(String(params.sessionId));
    if (!session) throw Object.assign(new Error(`Session not found: ${String(params.sessionId)}`), { code: -32602 });
    return session;
  }

  private async prompt(session: FakeSession, prompt: ReadonlyArray<AcpContentBlock>): Promise<unknown> {
    if (this.active) throw new Error('a prompt is already running');
    this.opencode.promptCount += 1;
    const stop = new AbortController();
    this.active = { sessionId: session.id, stop };
    const text = prompt.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('\n');
    for (const block of prompt) if (block.type === 'text') session.history.push({ sessionUpdate: 'user_message_chunk', content: block });
    let usage: AcpUsage = { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
    const stopped = new Promise<'stopped'>((resolve) => stop.signal.addEventListener('abort', () => resolve('stopped'), { once: true }));
    // OpenCode settles its tools long after a prompt arrives (it saves the
    // message and builds the system prompt first); a re-read in flight lands.
    await session.reading;
    let stopReason = 'end_turn';
    try {
      const outcome = await Promise.race([this.opencode.scene(this.turn(session, prompt, text, stop.signal, (u) => (usage = u))), stopped]);
      if (outcome && outcome !== 'stopped' && 'error' in outcome) throw Object.assign(new Error(outcome.error.message), { code: outcome.error.code });
      if (outcome && outcome !== 'stopped' && 'stopReason' in outcome) ({ stopReason } = outcome);
    } finally {
      this.active = undefined;
    }
    if (stop.signal.aborted) return { stopReason: 'cancelled', usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 }, _meta: {} };
    return { stopReason, usage, _meta: {} };
  }

  private turn(session: FakeSession, prompt: ReadonlyArray<AcpContentBlock>, text: string, signal: AbortSignal, setUsage: (usage: AcpUsage) => void): FakeTurn {
    let messages = 0;
    let calls = 0;
    return {
      session,
      server: this,
      prompt,
      text,
      signal,
      say: (said) => {
        const messageId = `msg_${++messages}`;
        for (const chunk of said.match(/.{1,8}/gs) ?? []) this.update(session, { sessionUpdate: 'agent_message_chunk', messageId, content: { type: 'text', text: chunk } });
      },
      think: (thought) => {
        const messageId = `thought_${++messages}`;
        for (const chunk of thought.match(/.{1,8}/gs) ?? []) this.update(session, { sessionUpdate: 'agent_thought_chunk', messageId, content: { type: 'text', text: chunk } });
      },
      tool: async (name, kind, input, output, opts = {}) => {
        const toolCallId = `call_${session.id}_${++calls}`;
        const title = opts.title ?? name;
        // OpenCode 1.18 announces a command with its folder only; the command follows.
        const announced = kind === 'execute' ? { cwd: session.cwd } : {};
        this.update(session, { sessionUpdate: 'tool_call', toolCallId, title: name, kind, status: 'pending', locations: [], rawInput: announced });
        let answer: AcpPermissionOutcome | undefined;
        const ruled = this.ruleFor(session.mode, name, input);
        const asks = opts.ask === true || ruled === 'ask';
        // OpenCode 1.18 asks about a change while the call is pending, and about anything else once it runs.
        const running = () => this.update(session, { sessionUpdate: 'tool_call_update', toolCallId, status: 'in_progress', kind, title, locations: [], rawInput: input });
        const changeAsk = asks && kind === 'edit';
        if (!changeAsk) running();
        if (opts.outside !== undefined && !(await this.askOutside(session, toolCallId, kind, input, opts.outside))) {
          const rejected = 'The user rejected permission to use this specific tool call.';
          this.update(session, { sessionUpdate: 'tool_call_update', toolCallId, status: 'failed', kind, title, rawInput: input, content: [{ type: 'content', content: { type: 'text', text: rejected } }], rawOutput: { error: rejected } });
          return { allowed: false };
        }
        if (ruled === 'deny') {
          const denied = 'The user has specified a rule which prevents you from using this specific tool call.';
          this.update(session, { sessionUpdate: 'tool_call_update', toolCallId, status: 'failed', kind, title, rawInput: input, content: [{ type: 'content', content: { type: 'text', text: denied } }], rawOutput: { error: denied } });
          return { allowed: false };
        }
        if (asks) {
          // OpenCode 1.18 asks about a change with the file and its diff, not the tool's own input.
          answer = await this.askPermission(session, { toolCallId, title, kind, status: 'pending', locations: [], rawInput: kind === 'edit' ? changeAsked(input) : input });
          const chosen = answer.outcome.outcome === 'selected' ? answer.outcome.optionId : 'reject';
          if (chosen === 'reject') {
            const rejected = 'The user rejected permission to use this specific tool call.';
            this.update(session, { sessionUpdate: 'tool_call_update', toolCallId, status: 'failed', kind, title, rawInput: input, content: [{ type: 'content', content: { type: 'text', text: rejected } }], rawOutput: { error: rejected } });
            return { allowed: false, answer };
          }
          if (changeAsk) running();
        }
        if (opts.fails) {
          this.update(session, { sessionUpdate: 'tool_call_update', toolCallId, status: 'failed', kind, title, rawInput: input, content: [{ type: 'content', content: { type: 'text', text: opts.fails } }], rawOutput: { error: opts.fails } });
          return { allowed: true, ...(answer ? { answer } : {}) };
        }
        this.update(session, { sessionUpdate: 'tool_call_update', toolCallId, status: 'completed', title, content: [{ type: 'content', content: { type: 'text', text: output } }], rawOutput: { output, metadata: { truncated: false } } });
        return { allowed: true, ...(answer ? { answer } : {}) };
      },
      helperTool: async (agent, name, kind, input) => {
        const ruled = this.ruleFor(agent, name, input);
        if (ruled !== 'ask') return ruled !== 'deny';
        // OpenCode 2 names the tool of a subagent's call apart from the title it gives it.
        return allows(await this.askPermission(session, { toolCallId: `call_helper_${++calls}`, name, title: `helps: ${String(input.command ?? input.path)}`, kind, status: 'pending', locations: [], rawInput: input }));
      },
      callMoxxyTool: async (name, args) => {
        const toolCallId = `call_${session.id}_${++calls}`;
        this.update(session, { sessionUpdate: 'tool_call', toolCallId, title: `moxxy_${name}`, kind: 'other', status: 'pending', locations: [], rawInput: {} });
        this.update(session, { sessionUpdate: 'tool_call_update', toolCallId, status: 'in_progress', kind: 'other', title: `moxxy_${name}`, locations: [], rawInput: args });
        const client = this.moxxyClients.get(session.id);
        if (!client || !session.moxxyTools.includes(name)) throw new Error(`OpenCode has no tool moxxy_${name}; it read ${JSON.stringify(session.moxxyTools)}`);
        const result = await client.callTool({ name, arguments: args }, undefined, { timeout: TOOL_TIMEOUT_MS });
        const text = (result.content as Array<{ type: string; text?: string }>).flatMap((c) => (c.type === 'text' && c.text ? [c.text] : [])).join('\n');
        this.update(session, { sessionUpdate: 'tool_call_update', toolCallId, status: result.isError ? 'failed' : 'completed', content: [{ type: 'content', content: { type: 'text', text } }] });
        return { content: result.content, ...(result.isError ? { isError: true } : {}) };
      },
      openMoxxySkill: async (name) => {
        const toolCallId = `call_${session.id}_${++calls}`;
        this.update(session, { sessionUpdate: 'tool_call', toolCallId, title: 'skill', kind: 'other', status: 'pending', locations: [], rawInput: {} });
        // OpenCode 2.6.7 says a skill is opened only once it has read it.
        const read = await this.readMoxxySkill(session, name).then(
          (text) => ({ status: 'completed', text }),
          (error: Error) => ({ status: 'failed', text: `Unable to load skill moxxy:${name}: ${error.message}` }),
        );
        const call = { toolCallId, kind: 'other', title: 'skill', locations: [], rawInput: { id: `moxxy:${name}` } };
        this.update(session, { sessionUpdate: 'tool_call_update', status: 'in_progress', ...call });
        this.update(session, { sessionUpdate: 'tool_call_update', status: read.status, ...call, content: [{ type: 'content', content: { type: 'text', text: read.text } }] });
        return read.text;
      },
      usage: (usage) => setUsage(usage),
      background: async (task) => {
        const toolCallId = `call_${session.id}_${++calls}`;
        const child = this.startTask(session, toolCallId, task, true);
        const output = `<task id="${child.id}" state="running">\n<summary>Background task started</summary>\n<task_result>\nThe task is working in the background. You will be notified automatically when it finishes.\n</task_result>\n</task>`;
        this.update(session, { sessionUpdate: 'tool_call_update', toolCallId, status: 'completed', title: task.description, content: [{ type: 'content', content: { type: 'text', text: output } }], rawOutput: { output, metadata: { sessionId: child.id, background: true } } });
        void child.run().then((answer) => this.finishBackground(session, child.id, task, answer));
        return child.id;
      },
      subagent: async (task) => {
        const toolCallId = `call_${session.id}_${++calls}`;
        const child = this.startTask(session, toolCallId, task, false);
        const answer = await child.run();
        // OpenCode ends the call after the subagent's last events went out.
        await new Promise((resolve) => setTimeout(resolve, MODEL_LATENCY_MS));
        const output = `<task id="${child.id}" state="completed">\n<task_result>\n${answer ?? ''}\n</task_result>\n</task>`;
        this.update(session, { sessionUpdate: 'tool_call_update', toolCallId, status: 'completed', title: task.description, content: [{ type: 'content', content: { type: 'text', text: output } }], rawOutput: { output, metadata: { sessionId: child.id } } });
      },
    };
  }

  /**
   * A `task` call as OpenCode 1.19 makes it: ACP announces the call, the HTTP
   * API reports the subagent's session and, on the conversation's tool part,
   * which session that is. `run` does the subagent's work, its steps on the
   * HTTP API only; it resolves with its answer, or `undefined` when aborted.
   */
  private startTask(session: FakeSession, toolCallId: string, task: FakeSubagentTask, background: boolean): { readonly id: string; run(): Promise<string | undefined> } {
    const id = `ses_child_${++this.childCount}`;
    const input = { ...(background ? { background: true } : {}), description: task.description, prompt: task.prompt, subagent_type: task.agent ?? 'general' };
    this.update(session, { sessionUpdate: 'tool_call', toolCallId, title: 'task', kind: 'think', status: 'pending', locations: [], rawInput: {} });
    this.emit('session.created', { sessionID: id, info: { id, parentID: session.id, title: `${task.description} (@${input.subagent_type} subagent)` } });
    this.emit('message.part.updated', {
      sessionID: session.id,
      part: { type: 'tool', tool: 'task', callID: toolCallId, sessionID: session.id, id: `prt_${toolCallId}`, state: { status: 'running', title: task.description, input, metadata: { parentSessionId: session.id, sessionId: id, ...(background ? { background: true } : {}) } } },
    });
    this.update(session, { sessionUpdate: 'tool_call_update', toolCallId, status: 'in_progress', kind: 'think', title: task.description, locations: [], rawInput: input });
    const stop = new AbortController();
    this.children.set(id, { parent: session.id, stop });
    let parts = 0;
    const part = (body: Record<string, unknown>) => this.emit('message.part.updated', { sessionID: id, part: { sessionID: id, id: `prt_${id}_${++parts}`, ...body } });
    const child: FakeChild = {
      id,
      signal: stop.signal,
      tool: (name, toolInput, output) => {
        const callID = `call_${id}_${parts + 1}`;
        const partId = `prt_${id}_${++parts}`;
        const emit = (state: Record<string, unknown>) => this.emit('message.part.updated', { sessionID: id, part: { type: 'tool', tool: name, callID, sessionID: id, id: partId, state } });
        emit({ status: 'pending', input: {}, raw: '' });
        emit({ status: 'running', input: toolInput, time: { start: 1 } });
        emit({ status: 'completed', input: toolInput, output, metadata: {}, title: name, time: { start: 1, end: 2 } });
      },
      ruledTool: async (name, toolInput, opts = {}) => {
        const callID = `call_${id}_${parts + 1}`;
        const partId = `prt_${id}_${++parts}`;
        const emit = (state: Record<string, unknown>) => this.emit('message.part.updated', { sessionID: id, part: { type: 'tool', tool: name, callID, sessionID: id, id: partId, state } });
        emit({ status: 'pending', input: {}, raw: '' });
        emit({ status: 'running', input: toolInput, time: { start: 1 } });
        const ruled = this.ruleFor(input.subagent_type, name, toolInput);
        const change = name === 'write' || name === 'edit';
        let answer: { readonly allowed: boolean; readonly feedback?: string } = { allowed: ruled !== 'deny' };
        if (answer.allowed && opts.outside !== undefined) answer = await this.askFromChild(id, callID, 'external_directory', outsideAsked(name === 'bash', toolInput, opts.outside));
        if (answer.allowed && ruled === 'ask') answer = await this.askFromChild(id, callID, change ? 'edit' : name, change ? changeAsked(toolInput) : toolInput);
        if (answer.allowed) emit({ status: 'completed', input: toolInput, output: 'done', metadata: {}, title: name, time: { start: 1, end: 2 } });
        else emit({ status: 'error', input: toolInput, error: 'The user rejected permission to use this specific tool call.', time: { start: 1, end: 2 } });
        return answer;
      },
      say: (text) => part({ type: 'text', text, time: { start: 1, end: 2 } }),
    };
    const run = async (): Promise<string | undefined> => {
      // The subagent's own session opens with the task as its first message.
      part({ type: 'text', text: task.prompt });
      this.emit('session.status', { sessionID: id, status: { type: 'busy' } });
      const aborted = new Promise<undefined>((resolve) => stop.signal.addEventListener('abort', () => resolve(undefined), { once: true }));
      const answer = await Promise.race([task.work(child), aborted]);
      this.children.delete(id);
      if (stop.signal.aborted || answer === undefined) {
        this.childEnds.set(id, 'aborted');
        this.emit('session.error', { sessionID: id, error: { name: 'MessageAbortedError', data: { message: 'Aborted' } } });
      } else {
        this.childEnds.set(id, 'completed');
        child.say(answer);
      }
      this.emit('session.status', { sessionID: id, status: { type: 'idle' } });
      this.emit('session.idle', { sessionID: id });
      return stop.signal.aborted ? undefined : answer;
    };
    return { id, run };
  }

  /**
   * A background subagent ended. Aborted, OpenCode says nothing more; finished,
   * it prompts the conversation's session itself with the result (a synthetic
   * message) and answers it, outside any prompt of Moxxy's.
   */
  private async finishBackground(session: FakeSession, childId: string, task: FakeBackgroundTask, answer: string | undefined): Promise<void> {
    if (answer === undefined || this.closed) return;
    this.emit('message.part.updated', {
      sessionID: session.id,
      part: { type: 'text', synthetic: true, sessionID: session.id, id: `prt_${childId}_done`, text: `<task id="${childId}" state="completed">\n<summary>Background task completed: ${task.description}</summary>\n<task_result>\n${answer}\n</task_result>\n</task>` },
    });
    this.emit('session.status', { sessionID: session.id, status: { type: 'busy' } });
    // The model takes a while to answer; its first words reach ACP well after these events.
    await new Promise((resolve) => setTimeout(resolve, MODEL_LATENCY_MS));
    let messages = 0;
    const own: FakeOwnTurn = {
      say: (said) => {
        const messageId = `own_msg_${childId}_${++messages}`;
        for (const chunk of said.match(/.{1,8}/gs) ?? []) this.update(session, { sessionUpdate: 'agent_message_chunk', messageId, content: { type: 'text', text: chunk } });
      },
      think: (thought) => {
        const messageId = `own_thought_${childId}_${++messages}`;
        for (const chunk of thought.match(/.{1,8}/gs) ?? []) this.update(session, { sessionUpdate: 'agent_thought_chunk', messageId, content: { type: 'text', text: chunk } });
      },
    };
    await (task.then ?? ((turn: FakeOwnTurn) => turn.say(`Background task finished: ${answer}`)))(own);
    this.emit('session.status', { sessionID: session.id, status: { type: 'idle' } });
    this.emit('session.idle', { sessionID: session.id });
  }

  /** OpenCode 1.18's `external_directory` ask, as its ACP agent sends it. */
  private async askOutside(session: FakeSession, toolCallId: string, kind: AcpToolKind, input: Record<string, unknown>, outside: string): Promise<boolean> {
    const rawInput = outsideAsked(kind === 'execute', input, outside);
    const title = kind === 'execute' ? input.command : rawInput.parentDir;
    return allows(await this.askPermission(session, { toolCallId, title, kind: 'other', status: 'pending', locations: [{ path: outside }], rawInput }));
  }

  private async askPermission(session: FakeSession, toolCall: Record<string, unknown>): Promise<AcpPermissionOutcome> {
    const answer = (await this.request('session/request_permission', {
      sessionId: session.id,
      toolCall,
      options: [
        { optionId: 'once', kind: 'allow_once', name: 'Allow once' },
        { optionId: 'always', kind: 'allow_always', name: 'Always allow' },
        { optionId: 'reject', kind: 'reject_once', name: 'Reject' },
      ],
    })) as AcpPermissionOutcome;
    this.permissionAnswers.push(answer);
    return answer;
  }

  /**
   * What the rules Moxxy handed this OpenCode (`OPENCODE_CONFIG_CONTENT`, the
   * agent's own permissions, last matching pattern wins) say about a call.
   */
  private ruleFor(agent: string, tool: string, input: Record<string, unknown>): string | undefined {
    const content = this.env.OPENCODE_CONFIG_CONTENT;
    if (!content) return undefined;
    const permissions = (JSON.parse(content) as { agent?: Record<string, { permission?: Record<string, unknown> }> }).agent?.[agent]?.permission;
    if (!permissions) return undefined;
    const key = tool === 'write' || tool === 'edit' || tool === 'patch' ? 'edit' : tool;
    const rule = permissions[key];
    if (typeof rule === 'string' || rule === undefined) return rule;
    const subject = String(input.command ?? input.filePath ?? '');
    return Object.entries(rule as Record<string, string>).findLast(([pattern]) => wildcard(pattern).test(subject))?.[1];
  }

  /**
   * Connect to the MCP server Moxxy listed on the session and read its tools,
   * as OpenCode does while it opens the session; re-read them on a notice.
   */
  private async connectMoxxy(session: FakeSession): Promise<void> {
    if (!session.mcp) return;
    const { takesSkills = false } = this.opencode.defaults;
    const client = new Client({ name: 'opencode', version: '1.18.35' }, { capabilities: takesSkills ? { extensions: { 'io.modelcontextprotocol/skills': {} } } : {} });
    await client.connect(new StreamableHTTPClientTransport(new URL(session.mcp.url), { requestInit: { headers: session.mcp.headers } }));
    this.mcpClients.push(client);
    this.moxxyClients.set(session.id, client);
    session.moxxyInstructions = client.getInstructions();
    const read = () =>
      (session.reading = client.listTools().then(({ tools }) => {
        session.moxxyTools = tools.map((tool) => tool.name);
      }));
    client.setNotificationHandler(ToolListChangedNotificationSchema, read);
    const readSkills = () =>
      (session.reading = client.request({ method: 'skills/list' }, SKILL_LIST).then(({ skills }) => {
        session.moxxySkills = new Map(skills.flatMap(({ frontmatter, resources: [file] }) => (file ? [[frontmatter.name, file] as const] : [])));
      }));
    if (takesSkills) client.setNotificationHandler(ResourceListChangedNotificationSchema, readSkills);
    await read();
    if (takesSkills) await readSkills();
  }

  /** One of Moxxy's skills: from Moxxy the first time, checked against the list, then from what OpenCode keeps. */
  private async readMoxxySkill(session: FakeSession, name: string): Promise<string> {
    const skill = session.moxxySkills.get(name);
    if (!skill) throw new Error('not found');
    const kept = session.openedSkills.get(skill.digest);
    if (kept !== undefined) return kept;
    const client = this.moxxyClients.get(session.id);
    if (!client) throw new Error('not connected');
    const { contents } = await client.readResource({ uri: skill.uri });
    const text = contents.map((content) => ('text' in content ? content.text : '')).join('');
    if (`sha256:${createHash('sha256').update(text).digest('hex')}` !== skill.digest) throw new Error('digest mismatch');
    session.openedSkills.set(skill.digest, text);
    return text;
  }
}

function changeAsked(input: Record<string, unknown>): Record<string, unknown> {
  const file = String(input.filePath);
  const after = String(input.content ?? input.newString ?? '');
  return { filepath: file, diff: `Index: ${file}\n--- ${file}\n+++ ${file}\n@@ -0,0 +1 @@\n+${after}\n` };
}

/** What OpenCode says of work outside the project: a command names its folders, a file its parent. */
function outsideAsked(command: boolean, input: Record<string, unknown>, outside: string): Record<string, unknown> {
  return command
    ? { command: input.command, directories: [outside], patterns: [`${outside}/*`] }
    : { filepath: outside, parentDir: outside.slice(0, outside.lastIndexOf('/')) };
}

function allows(answer: AcpPermissionOutcome): boolean {
  return answer.outcome.outcome === 'selected' && answer.outcome.optionId !== 'reject';
}

function wildcard(pattern: string): RegExp {
  return new RegExp(`^${pattern.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);
}

function mcpOf(servers: unknown): FakeSession['mcp'] {
  if (!Array.isArray(servers)) return undefined;
  const moxxy = (servers as Array<{ type?: string; name?: string; url?: string; headers?: Array<{ name: string; value: string }> }>).find(
    (server) => server.name === 'moxxy',
  );
  if (!moxxy || moxxy.type !== 'http' || typeof moxxy.url !== 'string') return undefined;
  return { url: moxxy.url, headers: Object.fromEntries((moxxy.headers ?? []).map((h) => [h.name, h.value])) };
}

/**
 * OpenCode 2's plugin API (opencode.ai/docs/build/plugins) as far as Moxxy's
 * plugin uses it: it loads the plugin from its folder and gives it the events
 * of its server, shaped as OpenCode 2.6.7 sends them.
 */
export class FakePluginHost {
  private readonly events = new EventEmitter();
  private cleanup: (() => void) | undefined;
  /** How many times a plugin listened to the events. */
  subscriptions = 0;
  /** Sessions at work, which an interrupt stops. */
  readonly working = new Set<string>();
  readonly interrupted: string[] = [];
  /** What an interrupt ends besides the session's turn. */
  onInterrupt: (sessionID: string) => void = () => undefined;
  private beforeCommand: ((invocation: Record<string, unknown>) => Promise<void> | void) | undefined;

  /** `app`: what runs the plugin (`acp`, `cli`). */
  constructor(
    private readonly app: string = 'acp',
    private readonly version: string = '2.6.7',
  ) {}

  async load(plugin: OpenCodePlugin): Promise<void> {
    const loaded = (await import(/* @vite-ignore */ pathToFileURL(join(plugin.package, 'index.js')).href)) as {
      readonly default: { setup(ctx: Record<string, unknown>): (() => void) | undefined };
    };
    this.cleanup = loaded.default.setup({
      app: { name: this.app, version: this.version },
      options: plugin.options,
      event: { subscribe: ({ signal }: { readonly signal: AbortSignal }) => this.subscribe(signal) },
      session: {
        interrupt: async ({ sessionID }: { readonly sessionID: string }) => {
          this.interrupted.push(sessionID);
          this.onInterrupt(sessionID);
          return { interrupted: this.working.delete(sessionID) };
        },
      },
      shell: {
        hook: async (_name: 'create.before', before: (invocation: Record<string, unknown>) => Promise<void> | void) => {
          this.beforeCommand = before;
        },
      },
    });
  }

  /** Starts a command as OpenCode does: once the plugin let it, and told of when it runs. */
  async command<T extends { readonly info: Record<string, unknown> }>(start: () => T): Promise<T> {
    await this.beforeCommand?.({ command: 'npm run dev' });
    const started = start();
    this.emit('shell.created', { info: started.info });
    return started;
  }

  emit(type: string, data: Record<string, unknown>): void {
    this.events.emit('event', { id: `evt_${randomBytes(4).toString('hex')}`, created: Date.now(), type, data });
  }

  /** OpenCode closes, or loads its plugins again. */
  unload(): void {
    this.cleanup?.();
    this.cleanup = undefined;
  }

  private async *subscribe(signal: AbortSignal): AsyncGenerator<unknown> {
    this.subscriptions += 1;
    for await (const [event] of on(this.events, 'event', { signal })) yield event;
  }
}
