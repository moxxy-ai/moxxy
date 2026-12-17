/**
 * GPT-Live host handlers against the real stack: a real runner Session over a
 * real unix socket, a real encrypted vault holding the OpenAI API key, and a
 * loopback HTTP server standing in for api.openai.com (the external API). The
 * only other stand-ins are the Electron IPC bus and the runner process pool,
 * which exist to spawn/route OS processes this test already owns directly.
 */
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { createServer, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtemp, readFile } from 'node:fs/promises';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  ipcMain: { handle: () => undefined },
  dialog: {},
  BrowserWindow: {},
}));

import { Session, autoAllowResolver, silentLogger } from '@moxxy/core';
import { SELF_REFERENCE_NOTE } from '@moxxy/sdk';
import {
  createStaticKeySource,
  deriveKey,
  generateSalt,
  VaultStore,
} from '@moxxy/plugin-vault';
import {
  connectRemoteSession,
  startRunnerServer,
  type RemoteSession,
  type RunnerServer,
  platformSocket,
} from '@moxxy/runner';
import { asTurnId, type MoxxyEvent } from '@moxxy/sdk';
import type { IpcCommandName } from '@moxxy/desktop-ipc-contract';
import type { CommandBus } from '@moxxy/desktop-ipc-contract/bus';
import { buildInProcessPlugins } from '../in-process-plugins';
import type { RunnerPool } from '../runner-pool';
import { setActiveBus } from './shared';
import { registerSessionHandlers } from './session';
import { registerVoiceHandlers } from './voice';
import { configureAnalytics } from '../telemetry/analytics';
import { updatePrivacy } from '../telemetry/privacy';
import { removeDir } from '@moxxy/vitest-preset/fs';

type Handler = (...args: unknown[]) => Promise<unknown>;

const OFFER = 'v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\n';
const ANSWER = 'v=0\r\no=- 3 4 IN IP4 0.0.0.0\r\ns=-\r\nt=0 0\r\na=ice-lite\r\n';
const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

async function makeVault(withKey: boolean): Promise<VaultStore> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'moxxy-gpt-live-'));
  cleanups.push(() => removeDir(dir));
  const vault = new VaultStore({
    filePath: path.join(dir, 'vault.json'),
    keySource: createStaticKeySource(deriveKey('test-passphrase', generateSalt())),
  });
  if (withKey) await vault.set('OPENAI_API_KEY', 'sk-live-test');
  return vault;
}

async function startRunner(): Promise<{ session: Session; remote: RemoteSession }> {
  const session = new Session({
    cwd: process.cwd(),
    logger: silentLogger,
    permissionResolver: autoAllowResolver,
  });
  const name = `moxxy-live-${Math.random().toString(36).slice(2, 10)}`;
  const socketPath = platformSocket(name, path.join(os.tmpdir(), `${name}.sock`));
  const server: RunnerServer = await startRunnerServer(session, { socketPath });
  const remote = await connectRemoteSession({ socketPath, role: 'desktop-test' });
  cleanups.push(async () => {
    await remote.close();
    await server.close();
  });
  return { session, remote };
}

async function startBackend(): Promise<{
  readonly baseUrl: string;
  readonly requests: Array<{ url: string | undefined; headers: IncomingHttpHeaders; body: { session: Record<string, unknown> } }>;
}> {
  const requests: Array<{ url: string | undefined; headers: IncomingHttpHeaders; body: { session: Record<string, unknown> } }> = [];
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk as Buffer));
    requests.push({ url: req.url, headers: req.headers, body: JSON.parse(Buffer.concat(chunks).toString('utf8')) });
    res.writeHead(201, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ session: { id: 'live_TestCall123' }, transport: { type: 'webrtc', sdp: ANSWER } }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  cleanups.push(
    () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  );
  const { port } = server.address() as AddressInfo;
  return { baseUrl: `http://127.0.0.1:${port}/v1`, requests };
}

function registerHandlers(remote: RemoteSession, vault: VaultStore, baseUrl?: string): Map<string, Handler> {
  const handlers = new Map<string, Handler>();
  setActiveBus({
    handle: (channel: IpcCommandName, handler: Handler) => handlers.set(channel, handler),
  } as unknown as CommandBus);
  const pool = {
    activeWorkspaceId: () => 'workspace-1',
    get: (id: string) => (id === 'workspace-1' ? { remote: () => remote } : undefined),
    list: () => [],
  } as unknown as RunnerPool;
  const plugins = buildInProcessPlugins({ vault, ...(baseUrl ? { openAiBaseUrl: baseUrl } : {}) });
  registerVoiceHandlers(pool, { inProcessPlugins: () => plugins });
  registerSessionHandlers(pool);
  return handlers;
}

async function seedConversation(session: Session): Promise<void> {
  const turnId = asTurnId('seeded-turn');
  await session.log.append({
    type: 'user_prompt',
    sessionId: session.id,
    turnId,
    source: 'user',
    text: 'Sekretne słowo to pomarańcza.',
  });
  await session.log.append({
    type: 'assistant_message',
    sessionId: session.id,
    turnId,
    source: 'model',
    content: 'Zapamiętałem sekretne słowo.',
    stopReason: 'end_turn',
  });
}

describe('GPT-Live voice handlers', () => {
  it('reports whether an OpenAI API key is saved for GPT-Live', async () => {
    const { remote } = await startRunner();

    const signedIn = registerHandlers(remote, await makeVault(true));
    await expect(signedIn.get('voice.live.preflight')?.()).resolves.toEqual({ authenticated: true });

    const signedOut = registerHandlers(remote, await makeVault(false));
    await expect(signedOut.get('voice.live.preflight')?.()).resolves.toEqual({ authenticated: false });
  });

  it('opens a call seeded with the workspace chat and host-pinned instructions', async () => {
    const { session, remote } = await startRunner();
    await seedConversation(session);
    const backend = await startBackend();
    const handlers = registerHandlers(remote, await makeVault(true), backend.baseUrl);

    const answer = await handlers.get('voice.live.start')?.({ workspaceId: 'workspace-1', sdp: OFFER });

    expect(answer).toEqual({ sdp: ANSWER, callId: 'live_TestCall123' });
    const [request] = backend.requests;
    expect(request?.url).toBe('/v1/live/sessions');
    expect(request?.headers.authorization).toBe('Bearer sk-live-test');
    expect(request?.headers['chatgpt-account-id']).toBeUndefined();
    expect(request?.body.session.model).toBe('gpt-live-1');
    expect(request?.body.session.delegation).toEqual({ type: 'client' });
    expect(request?.body.session.input).toEqual([
      { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Sekretne słowo to pomarańcza.' }] },
      { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Zapamiętałem sekretne słowo.' }] },
    ]);
    const instructions = String(request?.body.session.instructions);
    expect(instructions).toMatch(/delegate only when the user explicitly asks/i);
    expect(instructions).toMatch(/never say or imply the work is done/i);
    expect(instructions).toMatch(/until the delegation result arrives/i);
    expect(instructions).toMatch(/progress.*answer.*yourself.*never delegate/i);
    expect(instructions).toMatch(/one task at a time.*must finish/i);
    expect(instructions).not.toMatch(/queued/i);
    // The seeded chat says "Zapamiętałem"; the voice still speaks in the one
    // form the agent uses too.
    expect(instructions).toContain(SELF_REFERENCE_NOTE);
    expect(instructions).toMatch(/cannot check live facts.*never state them as current/i);
  });

  it('counts a started call as the voice feature when feature usage is on', async () => {
    const home = await mkdtemp(path.join(os.tmpdir(), 'gpt-live-analytics-'));
    const originalHome = process.env.MOXXY_HOME;
    process.env.MOXXY_HOME = home;
    cleanups.push(async () => {
      configureAnalytics(null);
      if (originalHome === undefined) delete process.env.MOXXY_HOME;
      else process.env.MOXXY_HOME = originalHome;
      await removeDir(home);
    });
    configureAnalytics({ endpoint: 'http://127.0.0.1:9/v1/events', appVersion: '0.54.1', platform: 'darwin', arch: 'arm64', autoFlush: false });
    await updatePrivacy({ basicAnalytics: true, featureUsage: true });
    const { remote } = await startRunner();
    const backend = await startBackend();
    const handlers = registerHandlers(remote, await makeVault(true), backend.baseUrl);

    await handlers.get('voice.live.start')?.({ workspaceId: 'workspace-1', sdp: OFFER });

    const state = JSON.parse(await readFile(path.join(home, 'desktop', 'analytics.json'), 'utf8')) as {
      queue: Array<{ feature?: string }>;
    };
    expect(state.queue.filter((event) => event.feature === 'voice')).toHaveLength(1);
  });

  it('records a spoken exchange into the workspace session as one ordinary turn', async () => {
    const { session, remote } = await startRunner();
    const handlers = registerHandlers(remote, await makeVault(true));

    await handlers.get('session.recordVoiceExchange')?.({
      workspaceId: 'workspace-1',
      userText: 'Jaka jest stolica Francji?',
      assistantText: 'Stolicą Francji jest Paryż.',
    });

    const conversation = session.log
      .toJSON()
      .filter((event: MoxxyEvent) => event.type === 'user_prompt' || event.type === 'assistant_message');
    expect(conversation.map((event) => event.type)).toEqual(['user_prompt', 'assistant_message']);
    expect(conversation[0]?.turnId).toBe(conversation[1]?.turnId);
  });
});
