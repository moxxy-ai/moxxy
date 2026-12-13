/**
 * Real chats for the chat-messaging tests: each one a session file in a real
 * workspace registry on a temp MOXXY_HOME, its own runner, RemoteSession and
 * SessionDriver. Only the models are scripted (FakeProvider) and the Electron
 * window is a stand-in.
 */
import { mkdirSync, mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { afterEach, beforeEach } from 'vitest';
import type { BrowserWindow } from 'electron';
import { Session, autoAllowResolver, silentLogger } from '@moxxy/core';
import { defineMode, definePlugin, defineProvider, type ModeContext, type MoxxyEvent, type UserPromptEvent } from '@moxxy/sdk';
import { defaultModePlugin } from '@moxxy/mode-default';
import { FakeProvider, type ScriptedReply } from '@moxxy/testing';
import {
  connectRemoteSession,
  platformSocket,
  startRunnerServer,
  type ChatsShareWorkParams,
  type RemoteSession,
  type RunnerServer,
} from '@moxxy/runner';
import { WorkspaceRegistry } from '@moxxy/workspace-registry';
import { removeDirSync } from '@moxxy/vitest-preset/fs';
import { SessionDriver } from '../session-driver';
import { TurnQueue } from '../turn-queue';
import type { ChatMessenger } from './chat-messenger';
import type { SharedWorkCoordinator } from '../shared-work/coordinator';

const servers: RunnerServer[] = [];
const remotes: RemoteSession[] = [];
export const drivers = new Map<string, SessionDriver>();
let home: string;
let originalHome: string | undefined;

/** Give each test a temp MOXXY_HOME and close every chat after it. */
export function useChatHome(): void {
  beforeEach(() => {
    home = mkdtempSync(path.join(os.tmpdir(), 'chat-messenger-'));
    mkdirSync(path.join(home, 'sessions'), { recursive: true });
    originalHome = process.env.MOXXY_HOME;
    process.env.MOXXY_HOME = home;
  });

  afterEach(async () => {
    for (const d of drivers.values()) d.dispose();
    drivers.clear();
    await Promise.all(remotes.splice(0).map((r) => r.close()));
    await Promise.all(servers.splice(0).map((s) => s.close()));
    if (originalHome === undefined) delete process.env.MOXXY_HOME;
    else process.env.MOXXY_HOME = originalHome;
    removeDirSync(home);
  });
}

export function fakeWindow(): BrowserWindow {
  const emitter = new EventEmitter();
  return {
    isDestroyed: () => false,
    webContents: { isDestroyed: () => false, send: () => undefined },
    once: (ev: string, fn: () => void) => emitter.once(ev, fn),
    removeListener: (ev: string, fn: () => void) => emitter.removeListener(ev, fn),
  } as unknown as BrowserWindow;
}

export async function until(predicate: () => boolean, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
}

export interface Chat {
  readonly id: string;
  readonly session: Session;
  readonly prompts: () => ReadonlyArray<UserPromptEvent>;
  readonly toolOutput: (callId: string) => string;
  /** The model each of this chat's model calls asked for. */
  readonly requestedModels: () => ReadonlyArray<string>;
}

/** A chat: a session file in the registry, its own runner and its driver. */
export async function chat(
  messenger: () => ChatMessenger,
  sessionId: string,
  script: ScriptedReply[],
  options: { held?: boolean; work?: () => SharedWorkCoordinator } = {},
): Promise<Chat> {
  const provider = new FakeProvider({
    script,
    models: ['fake-model', 'fake-other-model'].map((id) => ({
      id,
      contextWindow: 200_000,
      maxOutputTokens: 8000,
      supportsTools: true,
      supportsStreaming: true,
    })),
  });
  const session = new Session({ cwd: home, logger: silentLogger, permissionResolver: autoAllowResolver });
  session.pluginHost.registerStatic(defaultModePlugin);
  const gates: Array<() => void> = [];
  session.pluginHost.registerStatic(
    definePlugin({
      name: `chat-${sessionId}`,
      providers: [defineProvider({ name: provider.name, models: [...provider.models], createClient: () => provider })],
      modes: [
        defineMode({
          name: 'held',
          description: 'waits until released',
          run: async function* (ctx: ModeContext): AsyncIterable<MoxxyEvent> {
            await new Promise<void>((resolve) => {
              gates.push(resolve);
              ctx.signal.addEventListener('abort', () => resolve(), { once: true });
            });
          },
        }),
      ],
    }),
  );
  session.providers.setActive(provider.name);
  if (options.held) session.modes.setActive('held');
  const name = `moxxy-chat-${Math.random().toString(36).slice(2, 10)}`;
  const socketPath = platformSocket(name, path.join(os.tmpdir(), `${name}.sock`));
  servers.push(await startRunnerServer(session, { socketPath }));
  const remote = await connectRemoteSession({ socketPath, role: 'chat-messenger-test' });
  remotes.push(remote);
  const work = options.work;
  const driver = new SessionDriver(remote, fakeWindow(), sessionId, new TurnQueue(), {
    list: (request) => messenger().list(sessionId, request),
    message: (request) => messenger().message(sessionId, request),
    ...(work ? { shareWork: (request: ChatsShareWorkParams) => work().start(sessionId, request) } : {}),
  });
  drivers.set(sessionId, driver);
  await until(() => session.tools.has('message_chat'));
  return {
    id: sessionId,
    session,
    prompts: () => session.log.ofType('user_prompt'),
    toolOutput: (callId) => JSON.stringify(session.log.ofType('tool_result').find((e) => e.callId === callId)?.output),
    requestedModels: () => provider.received.map((r) => r.model),
  };
}

/** The temp MOXXY_HOME of the running test. */
export function testHome(): string {
  return home;
}

export async function workspace(names: ReadonlyArray<string>, folder = 'project') {
  const registry = new WorkspaceRegistry(path.join(home, 'desktop', 'desks.json'));
  const desk = await registry.create({ name: folder, cwd: path.join(home, folder) });
  const ids: string[] = [];
  for (const name of names) ids.push((await registry.createSession(desk.id, name)).session.id);
  return { registry, desk, ids };
}

