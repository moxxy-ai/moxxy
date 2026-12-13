/**
 * The chat's queue lives in the host. The window sends every message to it
 * (`session.enqueueTurn`), shows the queue the host reports, and never starts
 * a queued message itself when a turn ends — the host does, so a message can
 * never run twice or out of order. The Electron IPC bridge is the only double.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, renderHook, waitFor } from '@testing-library/react';
import type { MoxxyApi, QueuedTurn } from '@moxxy/desktop-ipc-contract';
import { __setApiOverride } from './transport.js';
import { chatStore } from './chatStore.js';
import { chatMentionsStore } from './chatMentions.js';
import { ChatStoreBridge, dropQueuedTurn, sendQueuedTurnNext, useChat, useQueuedTurns } from './useChat.js';

let seq = 0;
const ws = (): string => `ws-queue-${(seq += 1)}`;

type Handler = (payload: never) => void;

function fakeHost(answer: (command: string, args: unknown) => unknown = () => undefined) {
  const calls: Array<{ command: string; args: unknown }> = [];
  const handlers = new Map<string, Set<Handler>>();
  const api = {
    invoke: vi.fn(async (command: string, args: unknown) => {
      calls.push({ command, args });
      return answer(command, args);
    }),
    subscribe: (channel: string, handler: Handler) => {
      let set = handlers.get(channel);
      if (!set) handlers.set(channel, (set = new Set()));
      set.add(handler);
      return () => set?.delete(handler);
    },
  };
  __setApiOverride(api as unknown as MoxxyApi);
  const push = (channel: string, payload: unknown): void => {
    for (const handler of handlers.get(channel) ?? []) handler(payload as never);
  };
  return { calls, push, sent: (command: string) => calls.filter((c) => c.command === command).map((c) => c.args) };
}

afterEach(() => __setApiOverride(null));

describe('useChat with the queue in the host', () => {
  it('sends a message to the host, which runs it now or queues it', async () => {
    const id = ws();
    const host = fakeHost((command) => (command === 'session.enqueueTurn' ? { turnId: 't-1' } : undefined));
    const { result } = renderHook(() => useChat(id));
    await act(() => result.current.send('hello'));
    expect(host.sent('session.enqueueTurn')).toEqual([{ workspaceId: id, prompt: 'hello' }]);
    expect(host.sent('session.runTurn')).toEqual([]);
    expect(chatStore.getChat(id).activeTurnId).toBe('t-1');
  });

  it('sends a message written during a turn to the host queue too', async () => {
    const id = ws();
    const host = fakeHost((command) => (command === 'session.enqueueTurn' ? { queuedId: 'q-1' } : undefined));
    chatStore.dispatch(id, { type: 'send_started', turnId: 'running' });
    const { result } = renderHook(() => useChat(id));
    await act(() => result.current.send('later'));
    expect(host.sent('session.enqueueTurn')).toEqual([{ workspaceId: id, prompt: 'later' }]);
    expect(chatStore.getChat(id).activeTurnId).toBe('running');
  });

  it('shows the queue the host reports, read when shown and kept up to date', async () => {
    const id = ws();
    const waiting: QueuedTurn[] = [{ id: 'q-1', prompt: 'first' }];
    const host = fakeHost((command) => (command === 'session.queue' ? waiting : undefined));
    render(<ChatStoreBridge />);
    const { result } = renderHook(() => useQueuedTurns(id));
    await waitFor(() => expect(result.current.map((q) => q.prompt)).toEqual(['first']));

    act(() => host.push('session.queue.changed', { workspaceId: id, items: [{ id: 'q-2', prompt: 'second' }] }));
    expect(result.current.map((q) => q.prompt)).toEqual(['second']);
  });

  it('does not start a queued message itself when a turn ends', async () => {
    const id = ws();
    const host = fakeHost();
    render(<ChatStoreBridge />);
    act(() => host.push('session.queue.changed', { workspaceId: id, items: [{ id: 'q-1', prompt: 'waiting' }] }));
    chatStore.dispatch(id, { type: 'send_started', turnId: 't-1' });
    act(() => host.push('runner.turn.complete', { workspaceId: id, turnId: 't-1', error: null }));
    await new Promise((r) => setTimeout(r, 20));
    expect(host.sent('session.runTurn')).toEqual([]);
    expect(host.sent('session.enqueueTurn')).toEqual([]);
  });

  it('removes a queued message and sends one next through the host, showing it at once', async () => {
    const id = ws();
    const host = fakeHost();
    render(<ChatStoreBridge />);
    act(() =>
      host.push('session.queue.changed', {
        workspaceId: id,
        items: [
          { id: 'q-1', prompt: 'a' },
          { id: 'q-2', prompt: 'b' },
          { id: 'q-3', prompt: 'c' },
        ],
      }),
    );
    act(() => dropQueuedTurn(id, 'q-1'));
    act(() => sendQueuedTurnNext(id, 'q-3'));
    expect(chatStore.getQueue(id).map((q) => q.prompt)).toEqual(['c', 'b']);
    expect(host.sent('session.queue.remove')).toEqual([{ workspaceId: id, id: 'q-1' }]);
    expect(host.sent('session.queue.sendNext')).toEqual([{ workspaceId: id, id: 'q-3' }]);
  });

  it('sends the chats the message points to with it, then forgets them', async () => {
    const id = ws();
    const host = fakeHost((command) => (command === 'session.enqueueTurn' ? { turnId: 't-1' } : undefined));
    chatMentionsStore.add(id, { sessionId: 's-b', name: 'Test review', joined: false });
    const { result } = renderHook(() => useChat(id));
    await act(async () => {
      await result.current.send('Ask #Test review which tests fail');
    });
    expect(host.sent('session.enqueueTurn')).toEqual([
      expect.objectContaining({ prompt: 'Ask #Test review which tests fail', chats: [{ sessionId: 's-b', name: 'Test review' }] }),
    ]);
    expect(chatMentionsStore.get(id)).toEqual([]);
  });
});
