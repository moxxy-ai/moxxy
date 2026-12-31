import { createRequire } from 'node:module';
import type { Readable, Writable } from 'node:stream';
import { JsonRpcError, JsonRpcLineClient } from '@moxxy/agent-connection-kit';
import type { CommandAccess } from './left-commands.js';
import type { OpenCodeApi } from './opencode-api.js';
import type { OpenCodeFeed } from './opencode-feed.js';
import { ACP_PROTOCOL_VERSION } from './protocol.js';

/** A running ACP agent (`opencode acp`): its stdout, stdin and stderr. */
export interface AcpConnection {
  readonly readable: Readable;
  readonly writable: Writable;
  readonly stderr?: Readable;
  /** OpenCode 1's HTTP API, where it reports its subagents and what they ask. */
  readonly api?: OpenCodeApi;
  /** What OpenCode 2 runs in the background, told by Moxxy's plugin in it. Without this or `api` Moxxy sees no background work. */
  readonly feed?: OpenCodeFeed;
  /** A way to the commands the agent left running, for one that says how they end (`saysHowCommandsEnd`). */
  readonly commands?: CommandAccess;
  close(): void;
}

export type StartAcpAgent = (opts: { readonly cwd: string; readonly env?: Readonly<Record<string, string>> }) => Promise<AcpConnection>;

/** An agent that answered `initialize`, ready for its session. */
export interface StartedAcpAgent {
  readonly connection: AcpConnection;
  readonly client: JsonRpcLineClient;
}

const CLIENT_VERSION = (createRequire(import.meta.url)('../package.json') as { version: string }).version;
const HELLO = {
  protocolVersion: ACP_PROTOCOL_VERSION,
  clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
  clientInfo: { name: 'moxxy', title: 'Moxxy', version: CLIENT_VERSION },
} as const;
/** How many times an agent that ends before it answers is started in all. */
const STARTS = 3;

/**
 * Start an ACP agent and greet it. OpenCode ends at once when its database is
 * held by another OpenCode that comes or goes at the same moment; the next one
 * finds it free, so it is started again. An agent that answers with an error is
 * there, and is not. `signal` ends the start, and the agent it began.
 */
export async function startAcpAgent(start: StartAcpAgent, opts: Parameters<StartAcpAgent>[0], signal?: AbortSignal): Promise<StartedAcpAgent> {
  for (let started = 1; ; started += 1) {
    const connection = await start(opts);
    const client = new JsonRpcLineClient({ readable: connection.readable, writable: connection.writable, jsonrpc: true });
    try {
      signal?.throwIfAborted();
      await client.request('initialize', HELLO, signal);
      return { connection, client };
    } catch (err) {
      client.close();
      connection.close();
      if (started === STARTS || signal?.aborted || err instanceof JsonRpcError) throw err;
    }
  }
}
