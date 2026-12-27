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
import { composerDraftStore } from './composerDraftStore.js';
import { releaseHeldMessages, useChatsHoldingMessages } from './heldMessages.js';
import { dropQueuedMessage, endQueuedEdit, giveBackWaiting } from './turnQueue.js';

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
const notConnected = (): Promise<never> =>
  Promise.reject(new Error(encodeIpcError({ code: 'not-connected', message: 'not connected to a runner' })));
const refused = (message: string): Promise<never> =>
  Promise.reject(new Error(encodeIpcError({ code: 'runner-error', message })));
/** What the chat's field gets back, for the person to send again or drop. */
const inField = (workspaceId: string) => composerDraftStore.peekDraft(workspaceId);
const promptEvent = (turnId: string, text: string): MoxxyEvent =>
  ({ type: 'user_prompt', id: `e-${turnId}`, seq: 1, ts: 1, sessionId: 's', turnId, source: 'user', text }) as unknown as MoxxyEvent;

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
    runTurn = notConnected;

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

describe('a chat removed while a message waits in it', () => {
  it('is no longer named among the chats with a held message', () => {
    const id = newChat();
    const chat = open(id);
    const holding = renderHook(() => useChatsHoldingMessages()).result;
    act(() => chat.current.sendWhenReady('too late'));
    expect(holding.current).toContain(id);

    act(() => chatStore.drop(id));

    expect(holding.current).not.toContain(id);
  });

  it('holds nothing back in a later chat with the same id', async () => {
    const id = newChat();
    const removed = renderHook(() => useChat(id));
    act(() => removed.result.current.sendWhenReady('for the removed chat'));
    removed.unmount();
    act(() => chatStore.drop(id));

    const chat = open(id);
    await act(() => chat.current.send('for the new chat'));

    expect(prompts()).toEqual(['for the new chat']);
    expect(waiting(id)).toEqual([]);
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

/** A voice change, a component update or a crash restarts the process of a chat that is already working. */
describe('messages waiting behind a turn when the chat loses its process', () => {
  const FILE = { path: '/a.txt', name: 'a.txt' };

  async function lostWhileWorking(): Promise<string> {
    const id = newChat();
    const chat = open(id);
    await act(() => chat.current.send('running'));
    emit('runner.event', { workspaceId: id, event: promptEvent('turn of running', 'running') });
    await act(() => chat.current.send('second', [FILE]));
    await act(() => chat.current.send('third'));
    runTurn = notConnected;
    emit('runner.turn.complete', { workspaceId: id, turnId: 'turn of running', error: 'runner closed' });
    await waitFor(() => expect(prompts()).toEqual(['running', 'second']));
    return id;
  }

  it('stay in the queue, in order and with their files', async () => {
    const id = await lostWhileWorking();

    await waitFor(() => expect(waiting(id)).toEqual(['second', 'third']));
    expect(chatStore.getQueue(id)[0]!.attachments).toEqual([FILE]);
    expect(chatStore.isQueueHeld(id)).toBe(true);
    expect(chatStore.getChat(id).error).toBeNull();
    expect(inField(id)).toBeNull();
  });

  it('go out once each when the chat is back', async () => {
    const id = await lostWhileWorking();
    await waitFor(() => expect(waiting(id)).toHaveLength(2));
    sent = [];
    runTurn = started;

    await release(id);
    await release(id);
    complete(id, 'turn of second');
    await waitFor(() => expect(prompts()).toEqual(['second', 'third']));
    complete(id, 'turn of third');

    expect(prompts()).toEqual(['second', 'third']);
    expect(waiting(id)).toEqual([]);
  });
});

describe('a message sent at the moment the chat is lost', () => {
  it('waits for the chat instead of leaving an error', async () => {
    const id = newChat();
    const chat = open(id);
    runTurn = notConnected;

    await act(() => chat.current.send('hello'));

    expect(waiting(id)).toEqual(['hello']);
    expect(chat.current.error).toBeNull();
    runTurn = started;
    await release(id);
    expect(prompts()).toEqual(['hello', 'hello']);
    expect(waiting(id)).toEqual([]);
  });

  /** The main process answers with a turn id before the chat's process has the prompt. */
  it('comes back to the field when its turn failed before the chat had the message', async () => {
    const id = newChat();
    const chat = open(id);
    await act(() => chat.current.send('never arrived', [{ path: '/a.txt', name: 'a.txt' }]));

    emit('runner.turn.complete', { workspaceId: id, turnId: 'turn of never arrived', error: 'runner closed' });

    expect(inField(id)).toEqual({ text: 'never arrived', attachments: [{ path: '/a.txt', name: 'a.txt' }] });
    expect(prompts()).toEqual(['never arrived']);
  });

  it('is not offered again when the chat had it, or when the person stopped it', async () => {
    const [arrived, stopped] = [newChat(), newChat()];
    const [first, second] = [open(arrived), open(stopped)];
    await act(() => first.current.send('one'));
    await act(() => second.current.send('two'));

    emit('runner.event', { workspaceId: arrived, event: promptEvent('turn of one', 'one') });
    emit('runner.turn.complete', { workspaceId: arrived, turnId: 'turn of one', error: 'model overloaded' });
    complete(stopped, 'turn of two');

    expect(inField(arrived)).toBeNull();
    expect(inField(stopped)).toBeNull();
  });
});

/** The turn's own events and the answer that names it take different ways to the window. */
describe('a turn that is heard of before the answer to its message', () => {
  /** Sends `prompt`; the main process answers when the returned function is called. */
  function sendAnsweredLater(id: string, prompt: string) {
    let answer = (): void => undefined;
    runTurn = (turn) => new Promise((resolve) => (answer = () => resolve({ turnId: `turn of ${turn.prompt}` })));
    const chat = open(id);
    let sending = Promise.resolve();
    act(() => {
      sending = chat.current.send(prompt);
    });
    return { chat, answer: () => act(async () => (answer(), sending)) };
  }

  it('gives the message back when the turn is already over and the chat never had it, and is not left working', async () => {
    const id = newChat();
    const { chat, answer } = sendAnsweredLater(id, 'lost');

    emit('runner.turn.complete', { workspaceId: id, turnId: 'turn of lost', error: 'runner closed' });
    await answer();

    expect(inField(id)?.text).toBe('lost');
    expect(chat.current.activeTurnId).toBeNull();
    expect(chat.current.sending).toBe(false);
  });

  it('is over too when it was answered at once, and the next message goes out', async () => {
    const id = newChat();
    const { chat, answer } = sendAnsweredLater(id, 'quick');

    emit('runner.event', { workspaceId: id, event: promptEvent('turn of quick', 'quick') });
    complete(id, 'turn of quick');
    await answer();
    runTurn = started;
    await act(() => chat.current.send('next'));

    expect(prompts()).toEqual(['quick', 'next']);
    expect(inField(id)).toBeNull();
  });

  it('does not offer again a message the conversation showed first', async () => {
    const id = newChat();
    const { chat, answer } = sendAnsweredLater(id, 'shown');

    emit('runner.event', { workspaceId: id, event: promptEvent('turn of shown', 'shown') });
    await answer();
    expect(chat.current.activeTurnId).toBe('turn of shown');
    emit('runner.turn.complete', { workspaceId: id, turnId: 'turn of shown', error: 'model overloaded' });

    expect(inField(id)).toBeNull();
  });
});

/** For example no local model server: asking again by itself would only be refused again. */
describe('a message the chat refuses', () => {
  it('comes back to the field with everything that waited behind it, and the reason is said', async () => {
    const id = newChat();
    const chat = open(id);
    await act(() => chat.current.send('running'));
    await act(() => chat.current.send('second', [{ path: '/a.txt', name: 'a.txt' }]));
    await act(() => chat.current.send('third'));
    runTurn = () => refused('The local model server is off');

    complete(id, 'turn of running');

    await waitFor(() => expect(chat.current.error).toBe('The local model server is off'));
    expect(inField(id)).toEqual({ text: 'second\n\nthird', attachments: [{ path: '/a.txt', name: 'a.txt' }] });
    expect(waiting(id)).toEqual([]);
    expect(prompts()).toEqual(['running', 'second']);
  });

  it('comes back also when it was held, and the chat takes new messages again', async () => {
    const id = newChat();
    const chat = open(id);
    act(() => chat.current.sendWhenReady('held one'));
    act(() => chat.current.sendWhenReady('held two'));
    runTurn = () => refused('Choose a model');

    await release(id);

    expect(inField(id)?.text).toBe('held one\n\nheld two');
    expect(chatStore.isQueueHeld(id)).toBe(false);
    runTurn = started;
    await act(() => chat.current.send('a new one'));
    expect(prompts()).toEqual(['held one', 'a new one']);
  });
});

/** They were written for the conversation that ends. */
describe('messages still waiting when the conversation is cleared', () => {
  it('come back to the field, and never reach the new conversation', async () => {
    const id = newChat();
    const chat = open(id);
    await act(() => chat.current.send('running'));
    await act(() => chat.current.send('for the old one'));

    act(() => giveBackWaiting(id));
    act(() => chatStore.clear(id));
    complete(id, 'turn of running');

    expect(inField(id)?.text).toBe('for the old one');
    expect(prompts()).toEqual(['running']);
  });

  it('come back too when another surface cleared it', async () => {
    const id = newChat();
    const chat = open(id);
    await act(() => chat.current.send('running'));
    await act(() => chat.current.send('for the old one'));

    emit('chat.cleared', { workspaceId: id });
    complete(id, 'turn of running');

    expect(inField(id)?.text).toBe('for the old one');
    expect(waiting(id)).toEqual([]);
    expect(prompts()).toEqual(['running']);
  });
});

describe('a waiting message that is being edited', () => {
  const FILE = { path: '/a.txt', name: 'a.txt' };
  const OTHER = { path: '/b.txt', name: 'b.txt' };

  /** A chat at work with these messages behind its turn, the one named open for editing. */
  async function editing(edited: string, ...messages: string[]) {
    const id = newChat();
    const chat = open(id);
    await act(() => chat.current.send('running'));
    emit('runner.event', { workspaceId: id, event: promptEvent('turn of running', 'running') });
    for (const message of messages) await act(() => chat.current.send(message, [FILE]));
    sent = [];
    act(() => chatStore.startEdit(id, chatStore.getQueue(id).find((turn) => turn.prompt === edited)!.id));
    return { id, chat, write: (text: string, files = [FILE]) => act(() => chatStore.writeEdit(id, text, files)) };
  }
  const end = (id: string, outcome: 'save' | 'cancel'): void => act(() => endQueuedEdit(id, outcome));

  it('keeps its place and its files, and goes out as it was saved', async () => {
    const { id, write } = await editing('second', 'first', 'second', 'third');
    const before = chatStore.getQueue(id).map((turn) => turn.id);

    write('  second,\nsaid better ');
    expect(waiting(id)).toEqual(['first', 'second', 'third']);
    end(id, 'save');

    expect(waiting(id)).toEqual(['first', 'second,\nsaid better', 'third']);
    expect(chatStore.getQueue(id).map((turn) => turn.id)).toEqual(before);
    expect(chatStore.getQueue(id)[1]!.attachments).toEqual([FILE]);
    expect(chatStore.getEdit(id)).toBeNull();
    expect(sent).toEqual([]);
  });

  it('can change its files too', async () => {
    const { id, write } = await editing('first', 'first');
    write('first', [OTHER]);
    end(id, 'save');
    expect(chatStore.getQueue(id)[0]!.attachments).toEqual([OTHER]);

    act(() => chatStore.startEdit(id, chatStore.getQueue(id)[0]!.id));
    write('first', []);
    end(id, 'save');
    expect(chatStore.getQueue(id)[0]!.attachments).toBeUndefined();
  });

  it('is as it was after a cancel, and is never saved empty', async () => {
    const { id, write } = await editing('first', 'first');
    write('something else', []);
    end(id, 'cancel');
    expect(chatStore.getQueue(id)[0]).toMatchObject({ prompt: 'first', attachments: [FILE] });

    act(() => chatStore.startEdit(id, chatStore.getQueue(id)[0]!.id));
    write('  ', []);
    end(id, 'save');
    expect(chatStore.getQueue(id)[0]).toMatchObject({ prompt: 'first', attachments: [FILE] });
  });

  it('is not sent when its turn comes, and goes out once when it is saved', async () => {
    const { id, write } = await editing('first', 'first', 'second');
    write('half a sent');

    complete(id, 'turn of running');
    expect(sent).toEqual([]);
    expect(chatStore.getEdit(id)).toMatchObject({ prompt: 'half a sent', due: true });

    write('a whole sentence');
    end(id, 'save');
    await waitFor(() => expect(chatStore.getChat(id).activeTurnId).toBe('turn of a whole sentence'));
    expect(sent).toEqual([{ workspaceId: id, prompt: 'a whole sentence', attachments: [FILE] }]);
    expect(waiting(id)).toEqual(['second']);
  });

  it('goes out as it was when the edit is cancelled after its turn came', async () => {
    const { id, write } = await editing('first', 'first');
    write('changed my mind');
    complete(id, 'turn of running');

    end(id, 'cancel');

    await waitFor(() => expect(prompts()).toEqual(['first']));
  });

  it('lets the messages before it go', async () => {
    const { id } = await editing('second', 'first', 'second');

    complete(id, 'turn of running');
    await waitFor(() => expect(chatStore.getChat(id).activeTurnId).toBe('turn of first'));
    complete(id, 'turn of first');

    expect(prompts()).toEqual(['first']);
    expect(waiting(id)).toEqual(['second']);
  });

  it('is not overtaken by a message sent while the chat waits for it', async () => {
    const { id, chat } = await editing('first', 'first');
    complete(id, 'turn of running');

    await act(() => chat.current.send('spoken meanwhile'));

    expect(sent).toEqual([]);
    expect(waiting(id)).toEqual(['first', 'spoken meanwhile']);
  });

  it('waits for the turn that began meanwhile', async () => {
    const { id } = await editing('first', 'first');
    complete(id, 'turn of running');
    emit('runner.turn.started', { workspaceId: id, turnId: 'a scheduled run' });

    end(id, 'save');
    expect(sent).toEqual([]);

    complete(id, 'a scheduled run');
    await waitFor(() => expect(prompts()).toEqual(['first']));
  });

  it('waits as well when the chat becomes ready during the edit', async () => {
    const id = newChat();
    const chat = open(id);
    act(() => chat.current.sendWhenReady('one'));
    act(() => chat.current.sendWhenReady('two'));
    act(() => chatStore.startEdit(id, chatStore.getQueue(id)[0]!.id));

    await release(id);
    expect(sent).toEqual([]);

    act(() => chatStore.writeEdit(id, 'one, edited'));
    end(id, 'save');
    await waitFor(() => expect(prompts()).toEqual(['one, edited']));
    expect(waiting(id)).toEqual(['two']);
  });

  it('comes back to the field as written so far when its conversation is cleared', async () => {
    const { id, write } = await editing('first', 'first', 'second');
    write('first, half edi');

    emit('chat.cleared', { workspaceId: id });

    expect(inField(id)).toEqual({ text: 'first, half edi\n\nsecond', attachments: [FILE, FILE] });
    expect(chatStore.getEdit(id)).toBeNull();
  });

  it('can be dropped from another window, and the queue moves on', async () => {
    const { id } = await editing('first', 'first', 'second');
    complete(id, 'turn of running');

    act(() => dropQueuedMessage(id, chatStore.getQueue(id)[0]!.id));

    expect(chatStore.getEdit(id)).toBeNull();
    await waitFor(() => expect(prompts()).toEqual(['second']));
  });

  it('is nothing to edit once it has left the queue', () => {
    const id = newChat();
    act(() => chatStore.startEdit(id, 'q-1'));
    act(() => chatStore.writeEdit(id, 'text'));
    end(id, 'save');
    expect(chatStore.getEdit(id)).toBeNull();
    expect(waiting(id)).toEqual([]);
  });
});
