/**
 * The messages written while chats were starting, seen from the window: each
 * goes out once its own chat is ready, on the model and settings of that chat,
 * whichever chat is on screen. Only the IPC transport is replaced.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { __setApiOverride, chatStore, connectionStore, switchAutoApprove } from '@moxxy/client-core';
import { encodeIpcError, type ConnectionPhase, type MoxxyApi } from '@moxxy/desktop-ipc-contract';
import { setModelPreference } from '../agent-picker/modelPreferences';
import type { SessionInfo } from '../agent-picker/types';
import { HeldMessages } from './HeldMessages';

let seq = 0;
const newChat = (): string => `chat-${(seq += 1)}`;

const info = (over: Partial<SessionInfo> = {}): SessionInfo => ({
  sessionId: 's1',
  providers: [{ name: 'claude-code', models: [{ id: 'big' }, { id: 'small' }] }],
  modes: ['default'],
  activeProvider: 'claude-code',
  activeMode: 'default',
  activeModeBadge: null,
  reasoningEffort: null,
  fast: false,
  ...over,
});

/** What reached the main process, reads left out. */
let calls: Array<[string, Record<string, unknown>]>;
let infoOf: (workspaceId: string) => SessionInfo | null;
let answer: (cmd: string) => Promise<unknown>;
const READS = new Set(['session.info', 'session.activeTurn']);

beforeEach(() => {
  localStorage.clear();
  calls = [];
  infoOf = () => info();
  answer = async (cmd) => (cmd === 'session.runTurn' ? { turnId: 'T' } : undefined);
  __setApiOverride({
    invoke: async (cmd: string, args: Record<string, unknown>) => {
      if (!READS.has(cmd)) calls.push([cmd, args]);
      if (cmd === 'session.info') return infoOf(args['workspaceId'] as string);
      if (cmd === 'session.activeTurn') return { turnId: null };
      return answer(cmd);
    },
    subscribe: () => () => {},
  } as unknown as MoxxyApi);
});

afterEach(() => {
  cleanup();
  act(() => chatStore.heldQueues().forEach((id) => chatStore.drop(id)));
  __setApiOverride(null);
});

const hold = (id: string, prompt: string): void => {
  chatStore.holdQueue(id);
  chatStore.enqueue(id, prompt);
};
const phaseIs = (id: string, phase: ConnectionPhase): void =>
  act(() => connectionStore.setSnapshot(id, { phase, cliPath: null, attempts: 0, log: [] }));
const connect = (id: string): void =>
  phaseIs(id, { phase: 'connected', socket: `/tmp/${id}.sock`, sessionId: id, activeProvider: 'claude-code', activeMode: 'default' });
/** The chat's process is not there yet, so it does not get the switch. */
async function switchedWhileStarting(id: string, enabled: boolean): Promise<void> {
  const connected = answer;
  answer = async () => Promise.reject(new Error('no active session'));
  await switchAutoApprove(id, enabled);
  answer = connected;
  calls = [];
}
const settle = (): Promise<void> => act(() => new Promise<void>((resolve) => setTimeout(resolve, 30)));
const turns = (): unknown[] => calls.filter(([cmd]) => cmd === 'session.runTurn').map(([, args]) => args);

describe('HeldMessages', () => {
  it('sends nothing while the chat is starting, and the message once it is ready', async () => {
    const id = newChat();
    hold(id, 'hello');
    render(<HeldMessages />);
    phaseIs(id, { phase: 'attaching', socket: '/tmp/a.sock' });
    await settle();
    expect(calls).toEqual([]);

    connect(id);

    await waitFor(() => expect(turns()).toEqual([{ workspaceId: id, prompt: 'hello' }]));
    await settle();
    expect(turns()).toHaveLength(1);
  });

  it('waits for the chat to know its providers, not only for the connection', async () => {
    const id = newChat();
    let ready = false;
    infoOf = () => (ready ? info() : info({ providers: [], modes: [] }));
    hold(id, 'hello');
    render(<HeldMessages />);
    connect(id);
    await settle();
    expect(turns()).toEqual([]);

    ready = true;

    await waitFor(() => expect(turns()).toHaveLength(1));
  });

  it('runs the message on the model, effort and approval chosen in that chat', async () => {
    const id = newChat();
    setModelPreference(id, 'claude-code', 'small', 200_000);
    localStorage.setItem('moxxy.model.tuning.v2', JSON.stringify({ [id]: { effort: 'low', fast: true } }));
    await switchedWhileStarting(id, true);
    hold(id, 'on the small one');
    render(<HeldMessages />);

    connect(id);

    await waitFor(() => expect(turns()).toHaveLength(1));
    expect(calls).toEqual([
      ['session.setModel', { workspaceId: id, model: 'small', contextWindow: 200_000 }],
      ['settings.setReasoning', { workspaceId: id, effort: 'low' }],
      ['settings.setFast', { workspaceId: id, enabled: true }],
      ['session.setAutoApprove', { workspaceId: id, enabled: true }],
      ['session.runTurn', { workspaceId: id, prompt: 'on the small one', model: 'small' }],
    ]);
  });

  it('waits until a switch to asking first has reached the chat', async () => {
    const id = newChat();
    infoOf = () => Object.assign(info(), { autoApprove: true });
    await switchedWhileStarting(id, false);
    let takesSwitch = false;
    answer = async (cmd) => {
      if (cmd === 'session.setAutoApprove' && !takesSwitch) throw new Error('no active session');
      return cmd === 'session.runTurn' ? { turnId: 'T' } : undefined;
    };
    hold(id, 'ask me first');
    render(<HeldMessages />);
    connect(id);
    await settle();
    expect(turns()).toEqual([]);

    takesSwitch = true;
    connect(id);

    await waitFor(() => expect(turns()).toHaveLength(1));
    expect(calls.slice(-2)).toEqual([
      ['session.setAutoApprove', { workspaceId: id, enabled: false }],
      ['session.runTurn', { workspaceId: id, prompt: 'ask me first' }],
    ]);
  });

  it('is not stopped by a setting the runner refuses', async () => {
    const id = newChat();
    localStorage.setItem('moxxy.model.tuning.v2', JSON.stringify({ [id]: { effort: 'low', fast: false } }));
    answer = async (cmd) => {
      if (cmd === 'settings.setReasoning') throw new Error('runner too old');
      return cmd === 'session.runTurn' ? { turnId: 'T' } : undefined;
    };
    hold(id, 'hello');
    render(<HeldMessages />);

    connect(id);

    await waitFor(() => expect(turns()).toHaveLength(1));
  });

  it('serves every chat that holds a message, each when it is ready itself', async () => {
    const [first, second] = [newChat(), newChat()];
    hold(first, 'for the first');
    hold(second, 'for the second');
    render(<HeldMessages />);

    connect(second);
    await waitFor(() => expect(turns()).toEqual([{ workspaceId: second, prompt: 'for the second' }]));
    expect(chatStore.getQueue(first)).toHaveLength(1);

    connect(first);
    await waitFor(() => expect(turns()).toHaveLength(2));
    expect(turns()[1]).toEqual({ workspaceId: first, prompt: 'for the first' });
  });

  it('keeps the message when the chat is lost while its settings are being applied', async () => {
    const id = newChat();
    localStorage.setItem('moxxy.model.tuning.v2', JSON.stringify({ [id]: { effort: 'low', fast: false } }));
    let applied: () => void = () => undefined;
    answer = (cmd) =>
      cmd === 'settings.setReasoning'
        ? new Promise<void>((resolve) => (applied = resolve))
        : Promise.resolve(cmd === 'session.runTurn' ? { turnId: 'T' } : undefined);
    hold(id, 'hello');
    render(<HeldMessages />);
    connect(id);
    await waitFor(() => expect(calls).toHaveLength(1));

    phaseIs(id, { phase: 'reconnecting', reason: 'runner disconnected', attempt: 1 });
    applied();
    await settle();

    expect(turns()).toEqual([]);
    expect(chatStore.getQueue(id)).toHaveLength(1);
  });

  it('keeps the message while the chat cannot start, and sends it once a retry worked', async () => {
    const id = newChat();
    hold(id, 'later then');
    render(<HeldMessages />);
    phaseIs(id, { phase: 'failed', error: 'runner crashed' });
    await settle();
    expect(calls).toEqual([]);
    expect(chatStore.getQueue(id)).toHaveLength(1);

    connect(id);

    await waitFor(() => expect(turns()).toHaveLength(1));
  });

  /** Right after a start the window hears that a chat is connected before the main process hands it turns. */
  it('tries again on every report of the connection, and sends the message once', async () => {
    const id = newChat();
    let takesTurns = false;
    answer = async (cmd) => {
      if (cmd !== 'session.runTurn') return undefined;
      if (!takesTurns) throw new Error(encodeIpcError({ code: 'not-connected', message: 'no active session' }));
      return { turnId: 'T' };
    };
    hold(id, 'hello');
    render(<HeldMessages />);
    connect(id);
    await waitFor(() => expect(turns()).toHaveLength(1));
    await settle();
    expect(chatStore.getQueue(id)).toHaveLength(1);

    takesTurns = true;
    connect(id);
    await waitFor(() => expect(turns()).toHaveLength(2));
    connect(id);
    await settle();

    expect(turns()).toHaveLength(2);
    expect(chatStore.getQueue(id)).toEqual([]);
  });

  /** A bot's chat runs the bot's model, which the main process tells the window. */
  it('leaves the model of a chat nobody picked one in as it is', async () => {
    const id = newChat();
    chatStore.setModel(id, 'the model of the bot', null);
    hold(id, 'hello');
    render(<HeldMessages />);

    connect(id);

    await waitFor(() => expect(turns()).toHaveLength(1));
    expect(calls.map(([cmd]) => cmd)).toEqual(['session.runTurn']);
    expect(chatStore.getModel(id)).toBe('the model of the bot');
  });
});
