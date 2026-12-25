/**
 * A message written while a chat is still starting: it waits in the chat's
 * queue, held, and goes out once when the chat can take it. The IPC transport
 * is the one thing replaced; there is no Electron main here.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { encodeIpcError, type MoxxyApi } from '@moxxy/desktop-ipc-contract';
import type { MoxxyEvent } from '@moxxy/sdk';
import { __setApiOverride } from './transport.js';
import { chatStore } from './chatStore.js';
import { createIpcPersistence } from './chatPersistence.js';
import { ChatStoreBridge, useChat } from './useChat.js';
import { releaseHeldMessages, useChatsHoldingMessages } from './heldMessages.js';

let seq = 0;
const newChat = (): string => `held-${(seq += 1)}`;

const handlers = new Map<string, Set<(payload: unknown) => void>>();
const emit = (channel: string, payload: unknown): void =>
  act(() => {
    for (const fn of handlers.get(channel) ?? []) fn(payload);
  });

interface Sent {
  readonly workspaceId: string;
  readonly prompt: string;
  readonly attachments?: ReadonlyArray<{ path: string; name: string }>;
}

/** What crossed to the main process as a turn, and what the main process answers. */
let sent: Sent[];
let runTurn: (turn: Sent) => Promise<{ turnId: string }>;
let liveTurnId: string | null;
let loadHistory: () => Promise<{ events: MoxxyEvent[]; prevCursor: null }>;
let bridge: ReturnType<typeof renderHook>;

const started = (turn: Sent): Promise<{ turnId: string }> => Promise.resolve({ turnId: `turn of ${turn.prompt}` });
const complete = (workspaceId: string, turnId: string): void =>
  emit('runner.turn.complete', { workspaceId, turnId, error: null });
const waiting = (workspaceId: string): string[] => chatStore.getQueue(workspaceId).map((turn) => turn.prompt);
const prompts = (): string[] => sent.map((turn) => turn.prompt);

beforeEach(() => {
  sent = [];
  runTurn = started;
  liveTurnId = null;
  loadHistory = async () => ({ events: [], prevCursor: null });
  handlers.clear();
  const invoke = async (cmd: string, args: unknown) => {
    if (cmd === 'session.runTurn') {
      sent.push(args as Sent);
      return runTurn(args as Sent);
    }
    if (cmd === 'session.activeTurn') return { turnId: liveTurnId };
    if (cmd === 'chat.loadHistory') return loadHistory();
    return undefined;
  };
  const subscribe = (channel: string, fn: (payload: unknown) => void) => {
    const set = handlers.get(channel) ?? new Set();
    handlers.set(channel, set);
    set.add(fn);
    return () => set.delete(fn);
  };
  __setApiOverride({ invoke, subscribe } as unknown as MoxxyApi);
  chatStore.setPersistence(createIpcPersistence());
  bridge = renderHook(() => ChatStoreBridge());
});

afterEach(() => {
  bridge.unmount();
  __setApiOverride(null);
});

const open = (workspaceId: string) => renderHook(() => useChat(workspaceId)).result;
const release = (workspaceId: string): Promise<void> => act(() => releaseHeldMessages(workspaceId));

describe('a message written while its chat is starting', () => {
  it('waits in the queue, with its files, and reaches the main process only on release', async () => {
    const id = newChat();
    const chat = open(id);

    act(() => chat.current.sendWhenReady('hello', [{ path: '/a.txt', name: 'a.txt' }]));

    expect(waiting(id)).toEqual(['hello']);
    expect(sent).toEqual([]);

    await release(id);

    expect(sent).toEqual([{ workspaceId: id, prompt: 'hello', attachments: [{ path: '/a.txt', name: 'a.txt' }] }]);
    expect(waiting(id)).toEqual([]);
  });

  it('goes out once, however many times and at once the chat is released', async () => {
    const id = newChat();
    const chat = open(id);
    act(() => chat.current.sendWhenReady('once'));
    act(() => chat.current.sendWhenReady('twice'));

    await act(() => Promise.all([releaseHeldMessages(id), releaseHeldMessages(id)]).then(() => undefined));
    await release(id);

    expect(prompts()).toEqual(['once']);
    expect(waiting(id)).toEqual(['twice']);
  });

  it('goes to its own chat only', async () => {
    const [one, other] = [newChat(), newChat()];
    const [first, second] = [open(one), open(other)];
    act(() => first.current.sendWhenReady('for one'));
    act(() => second.current.sendWhenReady('for the other'));

    await release(other);

    expect(sent).toEqual([{ workspaceId: other, prompt: 'for the other' }]);
    expect(waiting(one)).toEqual(['for one']);
  });

  it('is not sent when it was taken out of the queue before the chat was ready', async () => {
    const id = newChat();
    const chat = open(id);
    act(() => chat.current.sendWhenReady('changed my mind'));
    act(() => chatStore.dropFromQueue(id, chatStore.getQueue(id)[0]!.id));

    await release(id);

    expect(sent).toEqual([]);
  });

  it('is not sent by a turn that ends while the chat is still starting', () => {
    const id = newChat();
    const chat = open(id);
    act(() => chat.current.sendWhenReady('not yet'));

    complete(id, 'a scheduled run');

    expect(sent).toEqual([]);
    expect(waiting(id)).toEqual(['not yet']);
  });

  /** Closing Moxxy with a message still waiting must not send it, now or later. */
  it('is kept in the window alone, so closing Moxxy drops it', async () => {
    const id = newChat();
    const stored = JSON.stringify(localStorage);
    const calls: string[] = [];
    const chat = open(id);
    await waitFor(() => expect(chat.current.loading).toBe(false));
    __setApiOverride({
      invoke: async (cmd: string) => void calls.push(cmd),
      subscribe: () => () => {},
    } as unknown as MoxxyApi);

    act(() => chat.current.sendWhenReady('never leaves the window'));

    expect(calls).toEqual([]);
    expect(JSON.stringify(localStorage)).toBe(stored);
  });

  it('goes back to waiting when the chat is gone at the moment of sending', async () => {
    const id = newChat();
    const chat = open(id);
    act(() => chat.current.sendWhenReady('one'));
    act(() => chat.current.sendWhenReady('two'));
    runTurn = () => Promise.reject(new Error(encodeIpcError({ code: 'not-connected', message: 'not connected to a runner' })));

    await release(id);
    expect(prompts()).toEqual(['one']);
    expect(waiting(id)).toEqual(['one', 'two']);
    expect(chat.current.error).toBeNull();

    runTurn = started;
    await release(id);
    expect(prompts()).toEqual(['one', 'one']);
    expect(waiting(id)).toEqual(['two']);
  });

  it('ignores an empty one', async () => {
    const id = newChat();
    const chat = open(id);
    act(() => chat.current.sendWhenReady('   '));

    await release(id);

    expect(sent).toEqual([]);
  });
});

describe('several messages written while a chat is starting', () => {
  it('go out one after another, in the order they were written', async () => {
    const id = newChat();
    const chat = open(id);
    act(() => chat.current.sendWhenReady('first'));
    act(() => chat.current.sendWhenReady('second'));

    await release(id);
    expect(prompts()).toEqual(['first']);

    complete(id, 'turn of first');
    await waitFor(() => expect(prompts()).toEqual(['first', 'second']));
  });

  it('stay ahead of one written the moment the chat is ready', async () => {
    const id = newChat();
    const chat = open(id);
    let accept: (turn: { turnId: string }) => void = () => undefined;
    runTurn = () => new Promise((resolve) => (accept = resolve));
    act(() => chat.current.sendWhenReady('written first'));

    const releasing = releaseHeldMessages(id);
    await waitFor(() => expect(prompts()).toEqual(['written first']));
    await act(() => chat.current.send('written after'));
    expect(prompts()).toEqual(['written first']);

    runTurn = started;
    accept({ turnId: 'turn of written first' });
    await act(() => releasing);
    expect(prompts()).toEqual(['written first']);

    complete(id, 'turn of written first');
    await waitFor(() => expect(prompts()).toEqual(['written first', 'written after']));
  });

  it('go on after one that could not be sent', async () => {
    const id = newChat();
    const chat = open(id);
    act(() => chat.current.sendWhenReady('refused'));
    act(() => chat.current.sendWhenReady('accepted'));
    runTurn = (turn) => (turn.prompt === 'refused' ? Promise.reject(new Error('Choose a model')) : started(turn));

    await release(id);
    await waitFor(() => expect(prompts()).toEqual(['refused', 'accepted']));
    expect(waiting(id)).toEqual([]);
  });

  it('go on when the first turn is over before its start is confirmed', async () => {
    const id = newChat();
    const chat = open(id);
    act(() => chat.current.sendWhenReady('quick'));
    act(() => chat.current.sendWhenReady('next'));
    runTurn = async (turn) => {
      if (turn.prompt === 'quick') {
        emit('runner.turn.started', { workspaceId: id, turnId: 'T', visibility: 'foreground' });
        emit('runner.turn.complete', { workspaceId: id, turnId: 'T', error: null });
        throw new Error('gone');
      }
      return started(turn);
    };

    await release(id);

    await waitFor(() => expect(prompts()).toEqual(['quick', 'next']));
  });
});

describe('a chat that is already working when it becomes ready', () => {
  it('finishes that turn before the message goes out', async () => {
    const id = newChat();
    const chat = open(id);
    act(() => chat.current.sendWhenReady('after the running one'));
    liveTurnId = 'started elsewhere';

    await release(id);
    expect(sent).toEqual([]);
    expect(chat.current.activeTurnId).toBe('started elsewhere');

    complete(id, 'started elsewhere');
    await waitFor(() => expect(prompts()).toEqual(['after the running one']));
  });
});

describe('useChatsHoldingMessages', () => {
  it('names the chats with a held message until it has gone out', async () => {
    const id = newChat();
    const chat = open(id);
    const holding = renderHook(() => useChatsHoldingMessages()).result;
    expect(holding.current).not.toContain(id);

    act(() => chat.current.sendWhenReady('hold me'));
    expect(holding.current).toContain(id);

    await release(id);
    expect(holding.current).not.toContain(id);
  });
});

describe('reading the history of a chat that has just connected', () => {
  /** The question "is a turn running?" is older than the turn the held message started. */
  it('does not end a turn that began while it was being read', async () => {
    const id = newChat();
    let finishRead: () => void = () => undefined;
    loadHistory = () => new Promise((resolve) => (finishRead = () => resolve({ events: [], prevCursor: null })));

    const reading = chatStore.refreshLatest(id, null);
    act(() => chatStore.dispatch(id, { type: 'send_started', turnId: 'new' }));
    finishRead();
    await act(() => reading);

    expect(chatStore.getChat(id).activeTurnId).toBe('new');
  });
});
