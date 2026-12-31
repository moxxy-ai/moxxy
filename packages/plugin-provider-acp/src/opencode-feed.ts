/**
 * Where Moxxy's plugin inside OpenCode 2 reports (`opencode-plugin.ts`): a
 * listener on this computer's loopback, for one OpenCode, that takes only what
 * comes with the token this OpenCode was started with.
 */
import { randomBytes } from 'node:crypto';
import { createServer, type Socket } from 'node:net';
import { AGENT_WORK_OUTPUT_LIMIT } from '@moxxy/sdk';
import { bearerTokenMatches } from '@moxxy/sdk/server';
import { commandOutput, readLines } from '@moxxy/agent-connection-kit';
import type { OpenCodeEvent, OpenCodeEventWatch } from './opencode-api.js';
import { writeOpenCodePlugin, type OpenCodePlugin } from './opencode-plugin.js';

/** What one running OpenCode 2 does in the background, as its plugin tells it. */
export interface OpenCodeFeed {
  /** The plugin is there, so what works in the background is heard until it ends. */
  readonly connected: boolean;
  watch(onEvent: (event: OpenCodeEvent) => void, opts?: { readonly onDisconnected?: () => void }): OpenCodeEventWatch;
  /** Stop a subagent, by its session, or a command, by its id. False when it does not run or cannot be stopped. */
  stop(id: string): Promise<boolean>;
  /** The last lines a running command printed; `null` when no such command runs. */
  output(id: string): Promise<string | null>;
}

export interface OpenedFeed {
  readonly feed: OpenCodeFeed;
  /** What the OpenCode to be heard is started with. */
  readonly plugin: OpenCodePlugin;
  close(): void;
}

const LOOPBACK = '127.0.0.1';
/** How long the plugin has to answer, and to stop what it may first have to look for, twice for a subagent (`LOOK_FOR_MS`). */
const ANSWER_MS = 5_000;
const STOP_MS = 30_000;
/** How long, and how much, a connection has to give the token. */
const TOKEN_MS = 5_000;
const TOKEN_BYTES = 1_024;

/** `pluginHome`: the folder the plugin is put in; `tokenWithinMs`: how long a connection has to give the token. */
export async function openCodeFeed(opts: { readonly pluginHome?: string; readonly tokenWithinMs?: number } = {}): Promise<OpenedFeed> {
  const folder = await writeOpenCodePlugin(opts.pluginHome);
  const token = randomBytes(24).toString('base64url');
  const listener = new Listener(token, opts.tokenWithinMs ?? TOKEN_MS);
  const port = await listener.listen();
  return { feed: listener, plugin: { package: folder, options: { port, token, outputLimit: AGENT_WORK_OUTPUT_LIMIT } }, close: () => listener.close() };
}

class Listener implements OpenCodeFeed {
  private readonly server = createServer((socket) => this.take(socket));
  private readonly sockets = new Set<Socket>();
  /** The plugin's connections that gave the token; OpenCode loads the plugin once for each folder it works in. */
  private readonly plugins = new Set<Socket>();
  private readonly watchers = new Set<{ readonly onEvent: (event: OpenCodeEvent) => void; readonly onDisconnected?: () => void }>();
  private readonly waiting = new Map<number, (value: unknown) => void>();
  private asked = 0;

  constructor(
    private readonly token: string,
    private readonly tokenWithinMs: number,
  ) {}

  listen(): Promise<number> {
    return new Promise((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(0, LOOPBACK, () => {
        const address = this.server.address();
        if (typeof address === 'object' && address) resolve(address.port);
        else reject(new Error('No free port to hear OpenCode on.'));
      });
    });
  }

  close(): void {
    this.watchers.clear();
    this.server.close();
    for (const socket of this.sockets) socket.destroy();
  }

  get connected(): boolean {
    return this.plugins.size > 0;
  }

  watch(onEvent: (event: OpenCodeEvent) => void, opts: { readonly onDisconnected?: () => void } = {}): OpenCodeEventWatch {
    const watcher = { onEvent, ...opts };
    this.watchers.add(watcher);
    return { close: () => void this.watchers.delete(watcher) };
  }

  async stop(id: string): Promise<boolean> {
    return (await this.ask({ stop: id }, (value) => value === true, STOP_MS)) === true;
  }

  async output(id: string): Promise<string | null> {
    const printed = (await this.ask({ output: id }, (value) => value !== null)) as { readonly output?: unknown; readonly cut?: unknown } | undefined;
    return typeof printed?.output === 'string' ? commandOutput(printed.output, printed.cut === true) : null;
  }

  /** The first answer that `settles` it, of the plugin's connections in turn. */
  private async ask(question: Record<string, unknown>, settles: (value: unknown) => boolean, withinMs = ANSWER_MS): Promise<unknown> {
    for (const plugin of [...this.plugins]) {
      const value = await this.askOne(plugin, question, withinMs);
      if (settles(value)) return value;
    }
    return undefined;
  }

  private askOne(plugin: Socket, question: Record<string, unknown>, withinMs: number): Promise<unknown> {
    const ask = (this.asked += 1);
    return new Promise((resolve) => {
      const answer = (value: unknown): void => {
        clearTimeout(timer);
        plugin.off('close', gone);
        this.waiting.delete(ask);
        resolve(value);
      };
      const gone = (): void => answer(null);
      const timer = setTimeout(gone, withinMs);
      this.waiting.set(ask, answer);
      plugin.once('close', gone);
      plugin.write(`${JSON.stringify({ ask, ...question })}\n`);
    });
  }

  private take(socket: Socket): void {
    this.sockets.add(socket);
    const late = setTimeout(() => this.plugins.has(socket) || socket.destroy(), this.tokenWithinMs).unref();
    socket.on('error', () => undefined);
    socket.once('close', () => {
      clearTimeout(late);
      this.sockets.delete(socket);
      if (this.plugins.delete(socket) && !this.connected) for (const { onDisconnected } of [...this.watchers]) onDisconnected?.();
    });
    readLines(socket, (line) => {
      const message = messageOf(line);
      if (this.plugins.has(socket)) this.hear(message);
      else if (!socket.destroyed && typeof message.token === 'string' && bearerTokenMatches(message.token, this.token)) this.plugins.add(socket);
      else socket.destroy();
    });
    socket.on('data', () => {
      if (!this.plugins.has(socket) && socket.bytesRead > TOKEN_BYTES) socket.destroy();
    });
  }

  private hear(message: Record<string, unknown>): void {
    if (typeof message.answer === 'number') this.waiting.get(message.answer)?.(message.value ?? null);
    const event = message.event as { readonly type?: unknown; readonly properties?: unknown } | undefined;
    if (typeof event?.type !== 'string' || typeof event.properties !== 'object' || event.properties === null) return;
    const heard: OpenCodeEvent = { type: event.type, properties: event.properties as Record<string, unknown> };
    for (const { onEvent } of [...this.watchers]) onEvent(heard);
  }
}

function messageOf(line: string): Record<string, unknown> {
  try {
    const message: unknown = JSON.parse(line);
    return typeof message === 'object' && message !== null ? (message as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
