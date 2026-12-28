import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { __setApiOverride, CHAT_WRITTEN_AFTER_MS } from '@moxxy/client-core';
import type { Desk, MoxxyApi } from '@moxxy/desktop-ipc-contract';
import { useThumbnailsAhead } from './useThumbnailsAhead';

type Listener = (payload: unknown) => void;
const listeners = new Map<string, Set<Listener>>();
let asked: string[];

beforeEach(() => {
  asked = [];
  listeners.clear();
  vi.useFakeTimers();
  __setApiOverride({
    invoke: (async (command: string, args: { workspaceId: string }) => {
      if (command === 'chat.mediaToDraw') asked.push(args.workspaceId);
      return [];
    }) as unknown as MoxxyApi['invoke'],
    subscribe: ((channel: string, listener: Listener) => {
      const set = listeners.get(channel) ?? new Set<Listener>();
      set.add(listener);
      listeners.set(channel, set);
      return () => set.delete(listener);
    }) as MoxxyApi['subscribe'],
  });
});
afterEach(() => {
  vi.useRealTimers();
  __setApiOverride(null);
});

const emit = (channel: string, payload: unknown): void => listeners.get(channel)?.forEach((listener) => listener(payload));
const event = (workspaceId: string, body: Record<string, unknown>) => emit('runner.event', { workspaceId, event: body });
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

const desk = (...chats: Array<[id: string, lastActivity?: string]>): Desk => ({
  id: 'd',
  name: 'd',
  cwd: '/d',
  color: '#fff',
  createdAt: 1,
  activeSessionId: null,
  sessions: chats.map(([id, lastActivity]) => ({ id, name: id, createdAt: 1, lastActivity })),
});

describe('useThumbnailsAhead', () => {
  it('gets the pictures of a chat ready when it is opened', async () => {
    const { rerender } = renderHook(({ id }) => useThumbnailsAhead([], id), { initialProps: { id: 'w1' as string | null } });
    await pass(0);
    expect(asked).toEqual(['w1']);
    rerender({ id: 'w2' });
    await pass(0);
    expect(asked).toEqual(['w1', 'w2']);
  });

  it('gets a new picture ready soon after any chat got it, once for a burst', async () => {
    renderHook(() => useThumbnailsAhead([], null));
    event('w3', { type: 'tool_result', output: { mediaType: 'image/png' } });
    event('w3', { type: 'tool_result', output: { mediaType: 'image/png' } });
    event('w4', { type: 'user_prompt', attachments: [{ kind: 'image' }] });
    emit('runner.turn.complete', { workspaceId: 'w5' });
    await pass(1_000);
    expect(asked).toEqual(['w3', 'w4', 'w5']);
  });

  it('asks after the last picture of a burst, once the chat has written it down', async () => {
    renderHook(() => useThumbnailsAhead([], null));
    event('w3', { type: 'tool_result', output: { mediaType: 'image/png' } });
    await pass(CHAT_WRITTEN_AFTER_MS - 10);
    event('w3', { type: 'tool_result', output: { mediaType: 'image/png' } });
    await pass(CHAT_WRITTEN_AFTER_MS - 10);
    expect(asked).toEqual([]);
    await pass(10);
    expect(asked).toEqual(['w3']);
  });

  it('asks nothing for what brings no picture', async () => {
    renderHook(() => useThumbnailsAhead([], null));
    event('w3', { type: 'tool_result', output: 'plain text' });
    event('w3', { type: 'user_prompt', text: 'hi' });
    event('w3', { type: 'assistant_chunk', delta: 'x' });
    await pass(1_000);
    expect(asked).toEqual([]);
  });

  it('gets the chats used last ready some time after the start, the newest first and ten at most', async () => {
    const chats = Array.from({ length: 14 }, (_, n): [string, string] => [`c${n}`, new Date(1_000_000 + n * 1_000).toISOString()]);
    const desks = [desk(...chats.slice(0, 7), ['never used']), desk(...chats.slice(7))];
    const { rerender } = renderHook(({ list }) => useThumbnailsAhead(list, 'c13'), { initialProps: { list: [] as Desk[] } });
    rerender({ list: desks });
    await pass(1_000);
    expect(asked).toEqual(['c13']);
    await pass(60_000);
    expect(asked).toEqual(['c13', 'c12', 'c11', 'c10', 'c9', 'c8', 'c7', 'c6', 'c5', 'c4']);
    // A new list of chats is not a new start.
    rerender({ list: [...desks] });
    await pass(60_000);
    expect(asked).toHaveLength(10);
  });

  it('waits with them while a chat works', async () => {
    renderHook(() => useThumbnailsAhead([desk(['c1', '2026-01-01T00:00:00Z'])], null));
    emit('runner.turn.started', { workspaceId: 'c2', turnId: 't' });
    await pass(60_000);
    expect(asked).toEqual([]);
    emit('runner.turn.complete', { workspaceId: 'c2', turnId: 't' });
    await pass(60_000);
    expect(asked).toEqual(['c2', 'c1']);
  });
});
