/**
 * The chat's message queue lives in the host, next to the driver, so a message
 * written while the chat works waits and then runs in order, whoever ran the
 * turn before it (this window, a channel bot, the TUI). Real runner, real
 * RemoteSession; only the Electron window is a stand-in.
 */
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it } from 'vitest';
import type { BrowserWindow } from 'electron';
import { Session, autoAllowResolver, silentLogger } from '@moxxy/core';
import { asTurnId, defineMode, definePlugin, defineProvider, type ModeContext, type MoxxyEvent } from '@moxxy/sdk';
import { FakeProvider, textReply } from '@moxxy/testing';
import {
  connectRemoteSession,
  platformSocket,
  startRunnerServer,
  type RemoteSession,
  type RunnerServer,
} from '@moxxy/runner';
import { SessionDriver } from './session-driver';
import { TurnQueue } from './turn-queue';

const servers: RunnerServer[] = [];
const remotes: RemoteSession[] = [];
const drivers: SessionDriver[] = [];

afterEach(async () => {
  for (const d of drivers.splice(0)) d.dispose();
  await Promise.all(remotes.splice(0).map((r) => r.close()));
  await Promise.all(servers.splice(0).map((s) => s.close()));
});

function fakeWindow(): { win: BrowserWindow; sent: Array<{ channel: string; payload: unknown }> } {
  const sent: Array<{ channel: string; payload: unknown }> = [];
  const emitter = new EventEmitter();
  const win = {
    isDestroyed: () => false,
    webContents: { isDestroyed: () => false, send: (channel: string, payload: unknown) => sent.push({ channel, payload }) },
    once: (ev: string, fn: () => void) => emitter.once(ev, fn),
    removeListener: (ev: string, fn: () => void) => emitter.removeListener(ev, fn),
  };
  return { win: win as unknown as BrowserWindow, sent };
}

async function waitFor(predicate: () => boolean, timeoutMs = 4000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('waitFor timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
}

/** A conversation whose every turn waits until the test releases it. */
async function serveHeldTurns(): Promise<{
  session: Session;
  remote: RemoteSession;
  release: () => void;
  started: () => string[];
}> {
  const gates: Array<() => void> = [];
  const provider = new FakeProvider({ script: [textReply('unused')] });
  const session = new Session({ cwd: process.cwd(), logger: silentLogger, permissionResolver: autoAllowResolver });
  session.pluginHost.registerStatic(
    definePlugin({
      name: 'queue-test-held',
      // The held mode never calls a model; the conversation only needs one set.
      providers: [defineProvider({ name: provider.name, models: [...provider.models], createClient: () => provider })],
      modes: [
        defineMode({
          name: 'held',
          description: 'each turn waits for the test to release it',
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
  session.modes.setActive('held');
  const name = `moxxy-queue-${Math.random().toString(36).slice(2, 10)}`;
  const socketPath = platformSocket(name, path.join(os.tmpdir(), `${name}.sock`));
  servers.push(await startRunnerServer(session, { socketPath }));
  const remote = await connectRemoteSession({ socketPath, role: 'queue-test' });
  remotes.push(remote);
  return {
    session,
    remote,
    release: () => gates.shift()?.(),
    started: () => session.log.ofType('user_prompt').map((e) => e.text),
  };
}

function newDriver(remote: RemoteSession, queue = new TurnQueue()) {
  const { win, sent } = fakeWindow();
  const driver = new SessionDriver(remote, win, 'chat-1', queue);
  drivers.push(driver);
  const queueFrames = () =>
    sent
      .filter((f) => f.channel === 'session.queue.changed')
      .map((f) => (f.payload as { items: Array<{ prompt: string }> }).items.map((i) => i.prompt));
  return { driver, sent, queueFrames };
}

describe('SessionDriver message queue', () => {
  it('runs a message at once when the chat is free', async () => {
    const chat = await serveHeldTurns();
    const { driver } = newDriver(chat.remote);
    const result = await driver.enqueueTurn({ prompt: 'first' });
    expect('turnId' in result).toBe(true);
    await waitFor(() => chat.started().length === 1);
    expect(driver.queuedTurns()).toEqual([]);
  });

  it('holds messages written while the chat works and runs them one by one, in order', async () => {
    const chat = await serveHeldTurns();
    const { driver, queueFrames } = newDriver(chat.remote);
    await driver.enqueueTurn({ prompt: 'first' });
    await waitFor(() => chat.started().length === 1);

    const second = await driver.enqueueTurn({ prompt: 'second' });
    await driver.enqueueTurn({ prompt: 'third' });
    expect('queuedId' in second).toBe(true);
    expect(driver.queuedTurns().map((t) => t.prompt)).toEqual(['second', 'third']);
    expect(queueFrames().at(-1)).toEqual(['second', 'third']);

    chat.release();
    await waitFor(() => chat.started().length === 2);
    expect(chat.started()).toEqual(['first', 'second']);
    expect(queueFrames().at(-1)).toEqual(['third']);

    chat.release();
    await waitFor(() => chat.started().length === 3);
    expect(chat.started()).toEqual(['first', 'second', 'third']);
    chat.release();
  });

  it('drops a queued message and sends a chosen one next', async () => {
    const chat = await serveHeldTurns();
    const { driver } = newDriver(chat.remote);
    await driver.enqueueTurn({ prompt: 'first' });
    await waitFor(() => chat.started().length === 1);
    const a = await driver.enqueueTurn({ prompt: 'a' });
    await driver.enqueueTurn({ prompt: 'b' });
    const c = await driver.enqueueTurn({ prompt: 'c' });
    if (!('queuedId' in a) || !('queuedId' in c)) throw new Error('expected queued');

    driver.dropQueuedTurn(a.queuedId);
    driver.sendQueuedTurnNext(c.queuedId);
    chat.release();
    await waitFor(() => chat.started().length === 2);
    chat.release();
    await waitFor(() => chat.started().length === 3);
    expect(chat.started()).toEqual(['first', 'c', 'b']);
    chat.release();
  });

  it('waits for a turn another client runs (a channel bot) and runs the message after it', async () => {
    const chat = await serveHeldTurns();
    const { driver } = newDriver(chat.remote);
    const bot = (async () => {
      for await (const _e of chat.session.runTurn('from telegram', { turnId: asTurnId('bot-turn') })) void _e;
    })();
    await waitFor(() => driver.activeForegroundTurnId() === 'bot-turn');

    const result = await driver.enqueueTurn({ prompt: 'from the app' });
    expect('queuedId' in result).toBe(true);

    chat.release();
    await bot;
    await waitFor(() => chat.started().length === 2);
    expect(chat.started()).toEqual(['from telegram', 'from the app']);
    chat.release();
  });

  it('keeps going after a turn that was stopped', async () => {
    const chat = await serveHeldTurns();
    const { driver } = newDriver(chat.remote);
    const first = await driver.enqueueTurn({ prompt: 'first' });
    await driver.enqueueTurn({ prompt: 'second' });
    if (!('turnId' in first)) throw new Error('expected a running turn');
    driver.abortTurn(first.turnId);
    await waitFor(() => chat.started().length === 2);
    expect(chat.started()).toEqual(['first', 'second']);
    chat.release();
  });

  it('keeps the queue when the driver is recreated, and runs it once the new driver is free', async () => {
    const chat = await serveHeldTurns();
    const queue = new TurnQueue();
    const old = newDriver(chat.remote, queue);
    await old.driver.enqueueTurn({ prompt: 'first' });
    await waitFor(() => chat.started().length === 1);
    await old.driver.enqueueTurn({ prompt: 'waiting' });
    old.driver.dispose();

    newDriver(chat.remote, queue);
    await waitFor(() => chat.started().length === 2);
    expect(chat.started()).toEqual(['first', 'waiting']);
    chat.release();
  });

  it('does not count a background task as the chat being busy', async () => {
    const chat = await serveHeldTurns();
    const { driver } = newDriver(chat.remote);
    await driver.runTurn('hidden settings task', undefined, undefined, undefined, 'background');
    const result = await driver.enqueueTurn({ prompt: 'visible' });
    expect('turnId' in result).toBe(true);
    chat.release();
    chat.release();
  });
});
