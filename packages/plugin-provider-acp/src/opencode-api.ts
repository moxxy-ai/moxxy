/**
 * OpenCode 1's own HTTP API, which `opencode acp` serves beside ACP. It has
 * what ACP leaves out about subagents: what each one does and when it ends
 * (`GET /event`), what it asks permission for (there and in `GET /permission`,
 * answered with `POST /permission/{id}/reply`), and a way to stop one
 * (`POST /session/{id}/abort`). `GET /agent` lists every agent with its rules,
 * and `GET /session/{id}` says whether a session is there.
 */
import type { SessionLookup } from './opencode-saved-session.js';
import { rulesOfAgent, type AgentRules } from './rules.js';

/** Where the API of one running `opencode acp` is, and the credentials Moxxy started it with. */
export interface OpenCodeApi {
  readonly url: string;
  /** The `Authorization` header value. */
  readonly authorization: string;
}

/** One event of OpenCode's stream (`session.status`, `message.part.updated`, …). */
export interface OpenCodeEvent {
  readonly type: string;
  readonly properties: Record<string, unknown>;
}

/** A permission OpenCode asks for and waits: `permission.asked`, and an entry of `GET /permission`. */
export interface OpenCodeAsk {
  readonly id: string;
  readonly sessionId: string;
  /** Which permission: `bash`, `edit`, `external_directory`, … */
  readonly permission: string;
  /** The tool call it is about. */
  readonly callId: string | undefined;
  /** What it is about, as ACP gives it for the conversation's own asks. */
  readonly metadata: Record<string, unknown>;
}

export interface OpenCodeEventWatch {
  close(): void;
}

/** How long to wait before connecting again after the stream failed or ended. */
const RECONNECT_MS = 250;
/** How long a session OpenCode failed to load may take to be looked up. */
const LOOKED_UP_WITHIN_MS = 5_000;

/**
 * Read OpenCode's event stream for the project `directory` until closed,
 * connecting again whenever it ends (OpenCode serves the API a moment after it
 * starts). `onConnected` is told each time the stream is up.
 */
export function watchOpenCodeEvents(
  api: OpenCodeApi,
  directory: string,
  onEvent: (event: OpenCodeEvent) => void,
  opts: { readonly onConnected?: () => void; readonly onDisconnected?: () => void } = {},
): OpenCodeEventWatch {
  const stop = new AbortController();
  void (async () => {
    while (!stop.signal.aborted) {
      try {
        const response = await fetch(`${api.url}/event?directory=${encodeURIComponent(directory)}`, {
          headers: { Authorization: api.authorization, Accept: 'text/event-stream' },
          signal: stop.signal,
        });
        if (response.ok && response.body) {
          opts.onConnected?.();
          await readEvents(response.body, onEvent);
          opts.onDisconnected?.();
        }
      } catch {
        // Not up yet, or gone: try again below while the watch is open.
      }
      if (stop.signal.aborted) return;
      await new Promise((resolve) => setTimeout(resolve, RECONNECT_MS));
    }
  })();
  return { close: () => stop.abort() };
}

/** Stop what an OpenCode session runs (a subagent's session too). False when OpenCode could not be asked or refused. */
export async function abortOpenCodeSession(api: OpenCodeApi, directory: string, sessionId: string): Promise<boolean> {
  return (await call(api, directory, `/session/${encodeURIComponent(sessionId)}/abort`, {})) === true;
}

/** What OpenCode answers when asked for one session; `undefined` when it does not answer in time. */
export async function lookUpOpenCodeSession(api: OpenCodeApi, directory: string, sessionId: string): Promise<SessionLookup | undefined> {
  try {
    const response = await fetch(`${api.url}/session/${encodeURIComponent(sessionId)}?directory=${encodeURIComponent(directory)}`, {
      headers: { Authorization: api.authorization },
      signal: AbortSignal.timeout(LOOKED_UP_WITHIN_MS),
    });
    return { status: response.status, body: await response.json() };
  } catch {
    return undefined;
  }
}

/** Every agent's rules, the subagents' too; none when OpenCode does not say. */
export async function readOpenCodeAgentRules(api: OpenCodeApi, directory: string): Promise<AgentRules> {
  const agents = await call(api, directory, '/agent');
  return new Map(
    (Array.isArray(agents) ? agents : []).flatMap((agent: { name?: unknown } | null) => {
      const rules = rulesOfAgent(agent);
      return typeof agent?.name === 'string' && rules ? [[agent.name, rules] as const] : [];
    }),
  );
}

/** What OpenCode asks and still waits for; `undefined` when it does not say. */
export async function pendingOpenCodeAsks(api: OpenCodeApi, directory: string): Promise<OpenCodeAsk[] | undefined> {
  const asks = await call(api, directory, '/permission');
  return Array.isArray(asks) ? asks.flatMap((value) => openCodeAskOf(value) ?? []) : undefined;
}

/** Answer one ask, for this one time; a refusal carries its reason to who asked. */
export async function answerOpenCodeAsk(api: OpenCodeApi, directory: string, id: string, answer: { readonly allow: boolean; readonly reason?: string }): Promise<void> {
  const reply = answer.allow ? { reply: 'once' } : { reply: 'reject', ...(answer.reason ? { message: answer.reason } : {}) };
  await call(api, directory, `/permission/${encodeURIComponent(id)}/reply`, reply);
}

export function openCodeAskOf(value: unknown): OpenCodeAsk | undefined {
  const { id, sessionID, permission, metadata, tool } = (value ?? {}) as Record<string, unknown>;
  if (typeof id !== 'string' || typeof sessionID !== 'string' || typeof permission !== 'string') return undefined;
  const callId = (tool as { callID?: unknown } | null | undefined)?.callID;
  return { id, sessionId: sessionID, permission, callId: typeof callId === 'string' ? callId : undefined, metadata: (metadata ?? {}) as Record<string, unknown> };
}

/** One request, a POST when it has a `body`; `undefined` when OpenCode could not be asked or refused. */
async function call(api: OpenCodeApi, directory: string, path: string, body?: Record<string, unknown>): Promise<unknown> {
  try {
    const response = await fetch(`${api.url}${path}?directory=${encodeURIComponent(directory)}`, {
      headers: { Authorization: api.authorization, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
    });
    return response.ok ? await response.json() : undefined;
  } catch {
    return undefined;
  }
}

/** Server-sent events: each event's `data:` lines are one JSON object. */
async function readEvents(body: ReadableStream<Uint8Array>, onEvent: (event: OpenCodeEvent) => void): Promise<void> {
  const decoder = new TextDecoder();
  let buffer = '';
  for await (const chunk of body as unknown as AsyncIterable<Uint8Array>) {
    buffer += decoder.decode(chunk, { stream: true }).replace(/\r\n/g, '\n');
    for (let end = buffer.indexOf('\n\n'); end >= 0; end = buffer.indexOf('\n\n')) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      const data = block
        .split('\n')
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trimStart())
        .join('\n');
      const event = parseEvent(data);
      if (event) onEvent(event);
    }
  }
}

function parseEvent(data: string): OpenCodeEvent | undefined {
  if (!data) return undefined;
  try {
    const value = JSON.parse(data) as { type?: unknown; properties?: unknown };
    if (typeof value.type !== 'string') return undefined;
    const properties = typeof value.properties === 'object' && value.properties !== null ? (value.properties as Record<string, unknown>) : {};
    return { type: value.type, properties };
  } catch {
    return undefined;
  }
}
