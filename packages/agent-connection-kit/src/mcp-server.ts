import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { waitFor, type WakeSource } from '@moxxy/sdk';

/**
 * The MCP server through which a vendor agent calls Moxxy's own tools.
 * Streamable HTTP, stateless, answering every request with one JSON object:
 * only `initialize`, `ping`, `tools/list` and `tools/call` are needed, the Skills
 * extension for an agent that takes skills from a server, plus the event stream
 * that carries `notifications/tools/list_changed` to an agent that reads the
 * list once (OpenCode). Written by hand because the MCP SDK is kept out of the
 * CLI bundle.
 */

/** The MCP extension for the skills of a server (skills.extensions.modelcontextprotocol.io); an agent that takes them says so as it connects. */
export const SKILLS_EXTENSION = 'io.modelcontextprotocol/skills';

export interface McpTool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: unknown;
  /** Vendor hints read by one agent and ignored by the others (MCP `_meta`). */
  readonly _meta?: Readonly<Record<string, unknown>>;
}

export type McpContent =
  | { readonly type: 'text'; readonly text: string }
  | { readonly type: 'image'; readonly data: string; readonly mimeType: string };

export interface McpCallResult {
  readonly content: ReadonlyArray<McpContent>;
  readonly isError?: boolean;
}

/** A skill as the Skills extension lists it. */
export interface McpSkill {
  /** The address of its SKILL.md. */
  readonly uri: string;
  readonly frontmatter: { readonly name: string; readonly description: string };
  readonly resources: ReadonlyArray<{ readonly uri: string; readonly digest: string; readonly size: number }>;
}

/** The skills for an agent that takes them from the server and opens them with its own skill tool. */
export interface McpSkillSource {
  /** What such an agent is told instead of the handler's `instructions`. */
  readonly instructions: string;
  list(): ReadonlyArray<McpSkill>;
  /** The text at `uri`, or `undefined` when no skill has it; throws when it may not be read now. */
  read(uri: string): Promise<string | undefined>;
}

/** The tools of the turn that is running now. */
export interface McpToolHandler {
  /** What the agent is told about these tools as it connects (MCP `instructions`); agents read it once. */
  readonly instructions?: string;
  /** Offered to an agent that says it takes skills from a server. */
  readonly skills?: McpSkillSource;
  list(): ReadonlyArray<McpTool>;
  call(name: string, args: unknown, signal: AbortSignal): Promise<McpCallResult>;
}

export interface MoxxyMcpServer {
  readonly url: string;
  /** The value of the `Authorization` header the agent must send. */
  readonly authorization: string;
  /** Point the server at the tools of another turn, or at none between turns. */
  setHandler(handler: McpToolHandler | undefined): void;
  /**
   * Make sure the agent has this turn's tools and skills. An agent that already
   * read another list is told it changed, and this resolves once it read the list
   * again: `false` when it did not within `timeoutMs`.
   */
  announceTools(opts?: AnnounceOptions): Promise<boolean>;
  close(): Promise<void>;
}

export interface AnnounceOptions {
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
}

export interface MoxxyMcpServerOptions {
  readonly handler?: McpToolHandler;
  readonly name?: string;
  readonly version?: string;
}

export const MCP_PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'] as const;
const MAX_BODY_BYTES = 8 * 1024 * 1024;
const ANNOUNCE_TIMEOUT_MS = 5_000;
const noticeOf = (method: string) => `event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', method })}\n\n`;
const TOOLS_CHANGED = noticeOf('notifications/tools/list_changed');
/** The extension has no notice of its own: the agent reads the skills again with the server's resources. */
const SKILLS_CHANGED = noticeOf('notifications/resources/list_changed');

/** The skills are those of the moment: the agent asks again rather than keep them. */
const UNCACHED = { ttlMs: 0, cacheScope: 'private' } as const;

const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;
const INVALID_REQUEST = -32600;
const PARSE_ERROR = -32700;

type JsonRpcId = string | number;

interface JsonRpcMessage {
  readonly jsonrpc?: unknown;
  readonly id?: JsonRpcId | null;
  readonly method?: unknown;
  readonly params?: unknown;
}

class RpcError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
  }
}

export async function startMoxxyMcpServer(opts: MoxxyMcpServerOptions = {}): Promise<MoxxyMcpServer> {
  let handler = opts.handler;
  const token = randomBytes(32).toString('base64url');
  const authorization = `Bearer ${token}`;
  const serverInfo = { name: opts.name ?? 'moxxy', version: opts.version ?? '0.0.0' };
  /** Open event streams, where notices reach the agent. */
  const streams = new Set<ServerResponse>();
  /** The tools as the agent last read them; `undefined` until it reads them. */
  let listed: string | undefined;
  /** The skills as the agent last read them; `undefined` until it reads them. */
  let listedSkills: string | undefined;
  const wakers = new Set<() => void>();
  const changed = () => wakers.forEach((wake) => wake());
  const onChange: WakeSource = (wake) => {
    wakers.add(wake);
    return () => wakers.delete(wake);
  };

  const dispatch = async (method: string, params: unknown, signal: AbortSignal): Promise<unknown> => {
    switch (method) {
      case 'initialize': {
        const requested = (params as { protocolVersion?: unknown } | undefined)?.protocolVersion;
        const protocolVersion = isSupportedVersion(requested) ? requested : MCP_PROTOCOL_VERSIONS[0];
        const skills = takesSkills(params) ? handler?.skills : undefined;
        const instructions = (skills ?? handler)?.instructions;
        const capabilities = { tools: { listChanged: true }, ...(skills ? { resources: { listChanged: true }, extensions: { [SKILLS_EXTENSION]: {} } } : {}) };
        return { protocolVersion, capabilities, serverInfo, ...(instructions ? { instructions } : {}) };
      }
      case 'ping':
        return {};
      case 'tools/list':
        return { tools: handler ? handler.list() : [] };
      case 'tools/call':
        return callTool(params, signal);
      case 'skills/list':
        return { skills: skillsNow(), ...UNCACHED };
      case 'skills/get': {
        const uri = uriOf(params);
        const skill = skillsNow().find((entry) => entry.uri === uri);
        if (!skill) throw new RpcError(INVALID_PARAMS, `Unknown skill: ${uri}`);
        return { skill, ...UNCACHED };
      }
      case 'resources/list':
        return { resources: [] };
      case 'resources/templates/list':
        return { resourceTemplates: [] };
      case 'resources/read': {
        const uri = uriOf(params);
        const text = await handler?.skills?.read(uri);
        if (text === undefined) throw new RpcError(INVALID_PARAMS, `Unknown resource: ${uri}`);
        return { contents: [{ uri, mimeType: 'text/markdown', text }] };
      }
      default:
        throw new RpcError(METHOD_NOT_FOUND, `Method not found: ${method}`);
    }
  };

  const skillsNow = () => handler?.skills?.list() ?? [];

  const callTool = async (params: unknown, signal: AbortSignal): Promise<McpCallResult> => {
    const { name, arguments: args } = (params ?? {}) as { name?: unknown; arguments?: unknown };
    if (typeof name !== 'string') throw new RpcError(INVALID_PARAMS, 'tools/call needs a tool name');
    const current = handler;
    if (!current) return failure('No Moxxy turn is running, so the tool cannot run now.');
    if (!current.list().some((tool) => tool.name === name)) throw new RpcError(INVALID_PARAMS, `Unknown tool: ${name}`);
    try {
      return await current.call(name, args ?? {}, signal);
    } catch (err) {
      return failure(err instanceof Error ? err.message : String(err));
    }
  };

  const server = createServer((req, res) => {
    void handle(req, res).catch(() => {
      if (!res.headersSent) send(res, 500);
      else res.destroy();
    });
  });

  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    // A browser always names the page a request comes from; an agent never does.
    if (req.headers.origin !== undefined) return send(res, 403);
    if (!authorized(req.headers.authorization, authorization)) return send(res, 401);
    const version = req.headers['mcp-protocol-version'];
    if (typeof version === 'string' && !isSupportedVersion(version)) {
      return send(res, 400, rpcError(null, INVALID_REQUEST, `Unsupported MCP protocol version: ${version}`));
    }
    if (req.method === 'GET' && req.headers.accept?.includes('text/event-stream')) return openStream(res);
    if (req.method !== 'POST') return send(res, 405, undefined, { allow: 'POST' });

    const body = await readBody(req);
    if (body === undefined) return send(res, 413);
    let message: JsonRpcMessage;
    try {
      message = JSON.parse(body) as JsonRpcMessage;
    } catch {
      return send(res, 400, rpcError(null, PARSE_ERROR, 'The body is not JSON'));
    }
    if (typeof message !== 'object' || message === null || Array.isArray(message)) {
      return send(res, 400, rpcError(null, INVALID_REQUEST, 'Expected one JSON-RPC message'));
    }
    // Notifications and responses need no answer.
    if (message.id === undefined || message.id === null || typeof message.method !== 'string') return send(res, 202);

    const id = message.id;
    const hungUp = new AbortController();
    res.on('close', () => {
      if (!res.writableFinished) hungUp.abort();
    });
    try {
      const result = await dispatch(message.method, message.params, hungUp.signal);
      if (hungUp.signal.aborted) return;
      send(res, 200, { jsonrpc: '2.0', id, result });
      if (message.method === 'tools/list') {
        listed = signatureOf((result as { tools: ReadonlyArray<McpTool> }).tools);
        changed();
      } else if (message.method === 'skills/list') {
        listedSkills = JSON.stringify((result as { skills: ReadonlyArray<McpSkill> }).skills);
        changed();
      }
    } catch (err) {
      const code = err instanceof RpcError ? err.code : -32603;
      if (!hungUp.signal.aborted) send(res, 200, rpcError(id, code, err instanceof Error ? err.message : String(err)));
    }
  };

  const openStream = (res: ServerResponse): void => {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
    res.flushHeaders();
    streams.add(res);
    res.on('close', () => streams.delete(res));
    changed();
  };

  /** The notices the agent still needs; none for a list it never read, as it reads this one when it does. */
  const outdated = (): string[] => [
    ...(listed !== undefined && listed !== signatureOf(handler ? handler.list() : []) ? [TOOLS_CHANGED] : []),
    ...(listedSkills !== undefined && listedSkills !== JSON.stringify(skillsNow()) ? [SKILLS_CHANGED] : []),
  ];

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });
  const { port } = server.address() as AddressInfo;

  return {
    url: `http://127.0.0.1:${port}/mcp`,
    authorization,
    setHandler(next) {
      handler = next;
    },
    async announceTools({ timeoutMs = ANNOUNCE_TIMEOUT_MS, signal } = {}) {
      const notices = outdated();
      if (notices.length === 0) return true;
      let told = false;
      const outcome = await waitFor(
        () => {
          if (outdated().length === 0) return true;
          if (!told && streams.size > 0) {
            told = true;
            for (const stream of streams) for (const notice of notices) stream.write(notice);
          }
          return undefined;
        },
        { wakeOn: [onChange], timeoutMs, ...(signal ? { signal } : {}) },
      );
      return outcome.status === 'ready';
    },
    close: () =>
      new Promise<void>((resolve) => {
        for (const stream of streams) stream.end();
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}

function isSupportedVersion(value: unknown): value is (typeof MCP_PROTOCOL_VERSIONS)[number] {
  return typeof value === 'string' && (MCP_PROTOCOL_VERSIONS as ReadonlyArray<string>).includes(value);
}

function takesSkills(params: unknown): boolean {
  const { capabilities } = (params ?? {}) as { capabilities?: { extensions?: Record<string, unknown> } };
  return capabilities?.extensions?.[SKILLS_EXTENSION] !== undefined;
}

function uriOf(params: unknown): string {
  const uri = (params as { uri?: unknown } | undefined)?.uri;
  if (typeof uri !== 'string') throw new RpcError(INVALID_PARAMS, 'The request needs a uri');
  return uri;
}

function signatureOf(tools: ReadonlyArray<McpTool>): string {
  return JSON.stringify(tools.map(({ name, description, inputSchema }) => [name, description, inputSchema]));
}

function authorized(given: string | undefined, expected: string): boolean {
  if (typeof given !== 'string') return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function failure(text: string): McpCallResult {
  return { content: [{ type: 'text', text }], isError: true };
}

function rpcError(id: JsonRpcId | null, code: number, message: string) {
  return { jsonrpc: '2.0', id, error: { code, message } };
}

function send(res: ServerResponse, status: number, body?: unknown, headers: Record<string, string> = {}): void {
  if (body === undefined) {
    res.writeHead(status, headers).end();
    return;
  }
  res.writeHead(status, { ...headers, 'content-type': 'application/json' }).end(JSON.stringify(body));
}

/** The request body, or `undefined` when it is larger than an agent ever sends. */
async function readBody(req: IncomingMessage): Promise<string | undefined> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = chunk as Buffer;
    size += buffer.length;
    if (size > MAX_BODY_BYTES) return undefined;
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}
