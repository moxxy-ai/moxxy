/** Chats, commands and windows together, as the app connects them. Only Electron is replaced. */
import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  app: { getPath: () => '', getVersion: () => '0.0.0' },
  BrowserWindow: { getAllWindows: () => [], getFocusedWindow: () => null },
  dialog: {},
  ipcMain: { handle: () => undefined },
  shell: {},
}));

import type { BrowserWindow } from 'electron';
import type { IpcCommandName, WindowChats } from '@moxxy/desktop-ipc-contract';
import type { CommandBus } from '@moxxy/desktop-ipc-contract/bus';
import { answerAsk, pendingAsks } from './ask-broker';
import { ChatProcesses, chatIds } from './chat-process.test-support';
import { DeskStore } from './desks';
import { IdleChats } from './idle-chats/idle-chats';
import { bindWindow, registerIpcHandlers } from './ipc';
import { RunnerPool } from './runner-pool';

type Handler = (args?: unknown) => Promise<unknown>;

const [shown, idle] = chatIds('shown', 'idle');
let chats: ChatProcesses;
let pool: RunnerPool;
let idleChats: IdleChats;
let commands: Map<IpcCommandName, Handler>;

const newWindow = (): BrowserWindow =>
  Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    webContents: { isDestroyed: () => false, send: () => undefined },
  }) as unknown as BrowserWindow;

const invoke = async (name: IpcCommandName, args: unknown): Promise<unknown> => {
  const run = commands.get(name);
  if (!run) throw new Error(`${name} has no handler`);
  return run(args);
};
const says = (report: WindowChats): Promise<unknown> => invoke('window.chats', report);

async function open(id: string): Promise<void> {
  await pool.getOrCreate(id, chats.dir);
  await vi.waitFor(() => expect(pool.get(id)?.snapshot().phase.phase).toBe('connected'), { timeout: 15_000 });
}

/** Whether the chat still has a process once so many minutes went by. */
async function after(minutes: number): Promise<boolean> {
  // What a window tells a chat when it opens has long arrived by then: calls are answered in order.
  await pool.get(idle)?.remote()?.listSurfaces();
  vi.setSystemTime(Date.now() + minutes * 60_000);
  await idleChats.look();
  return pool.get(idle) !== null;
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  chats = new ChatProcesses();
  pool = new RunnerPool({ spareDelayMs: 60_000 });
  idleChats = new IdleChats(pool);
  commands = new Map();
  const bus = { handle: (name: IpcCommandName, run: Handler) => commands.set(name, run) } as unknown as CommandBus;
  registerIpcHandlers([bus], pool, new DeskStore(), { idleChats });
  await open(shown);
  await open(idle);
});

afterEach(async () => {
  await pool.stopAll();
  await chats.dispose();
  vi.useRealTimers();
});

it('a window keeps the chats it needs, from when it opens until 15 minutes after it closed', async () => {
  const closeMain = bindWindow(pool, newWindow(), { idleChats });
  expect(await after(60)).toBe(true);

  await says({ window: 'main', shown, waiting: [] });
  const closeMini = bindWindow(pool, newWindow(), { claimGlobal: false, idleChats });
  expect(await after(60)).toBe(true);

  await says({ window: 'focus', shown: idle, waiting: [] });
  expect(await after(60)).toBe(true);

  closeMini();
  expect(await after(14)).toBe(true);
  expect(await after(1)).toBe(false);
  closeMain();
});

it('a command for a chat is a use of it, whichever command it is', async () => {
  vi.setSystemTime(Date.now() + 14 * 60_000);
  await invoke('session.activeTurn', { workspaceId: idle });
  expect(await after(14)).toBe(true);
  expect(await after(1)).toBe(false);
});

it('what the person allowed for a conversation is not asked again when its chat comes back', async () => {
  chats.set('writes', idle);
  const closeMain = bindWindow(pool, newWindow(), { idleChats });
  await says({ window: 'main', shown, waiting: [] });
  const did = (...what: string[]) => vi.waitFor(() => expect(chats.history(idle)).toEqual(what));

  await invoke('session.runTurn', { workspaceId: idle, prompt: 'write' });
  await vi.waitFor(() => expect(pendingAsks()).toHaveLength(1));
  for (const { requestId } of pendingAsks()) answerAsk(requestId, { mode: 'allow_session' });
  await did('started', 'wrote');
  await vi.waitFor(async () => expect(await invoke('session.activeTurn', { workspaceId: idle })).toEqual({ turnId: null }));
  expect(await after(15)).toBe(false);

  await open(idle);
  await invoke('session.runTurn', { workspaceId: idle, prompt: 'write' });
  await did('started', 'wrote', 'ended', 'started', 'wrote');
  closeMain();
});
