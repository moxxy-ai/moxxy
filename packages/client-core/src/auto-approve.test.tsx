/**
 * Whether a chat's tools run without asking, as the window shows it: never
 * "off" while the conversation has it on, and never without a switch the
 * person made. The IPC transport is the one thing replaced.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ConnectionPhase, MoxxyApi } from '@moxxy/desktop-ipc-contract';
import { __setApiOverride } from './transport.js';
import { createIpcPersistence } from './chatPersistence.js';
import { ChatStoreBridge } from './useChat.js';
import { connectionStore } from './useConnection.js';
import { keepAutoApprove, settleAutoApprove, switchAutoApprove, useAutoApprove } from './autoApprove.js';

let seq = 0;
const newChat = (): string => `approve-${(seq += 1)}`;

const handlers = new Map<string, Set<(payload: unknown) => void>>();
const push = (workspaceId: string, enabled: boolean): void =>
  act(() => handlers.get('session.autoApprove.changed')?.forEach((fn) => fn({ workspaceId, enabled })));

/** The chat's process: what its conversation says, what it was told, and whether it is there. */
let conversation: { says: boolean | undefined; there: boolean; fromAgent?: boolean };
let told: boolean[];
let readInfo: () => Promise<unknown>;
let page: { events: []; prevCursor: null; autoApprove?: boolean };
let bridge: ReturnType<typeof renderHook>;

beforeEach(() => {
  conversation = { says: false, there: true };
  told = [];
  readInfo = async () =>
    conversation.there ? { autoApprove: conversation.says, autoApproveFromAgent: conversation.fromAgent } : null;
  page = { events: [], prevCursor: null };
  handlers.clear();
  __setApiOverride({
    invoke: async (cmd: string, args: { enabled: boolean }) => {
      if (cmd === 'session.info') return readInfo();
      if (cmd === 'chat.loadHistory') return page;
      if (cmd !== 'session.setAutoApprove') return undefined;
      if (!conversation.there) throw new Error('no active session');
      told.push(args.enabled);
      if (conversation.says !== undefined) conversation.says = args.enabled;
      return undefined;
    },
    subscribe: (channel: string, fn: (payload: unknown) => void) => {
      const set = handlers.get(channel) ?? new Set();
      handlers.set(channel, set.add(fn));
      return () => set.delete(fn);
    },
  } as unknown as MoxxyApi);
  bridge = renderHook(() => ChatStoreBridge());
});

afterEach(() => {
  bridge.unmount();
  __setApiOverride(null);
});

const shown = (id: string) => renderHook(() => useAutoApprove(id)).result;
const phaseIs = (id: string, phase: ConnectionPhase): void =>
  act(() => connectionStore.setSnapshot(id, { phase, cliPath: null, attempts: 0, log: [] }));
const connect = (id: string): void =>
  phaseIs(id, { phase: 'connected', socket: `/tmp/${id}.sock`, sessionId: id, activeProvider: 'p', activeMode: 'default' });
const start = (id: string): void => phaseIs(id, { phase: 'attaching', socket: `/tmp/${id}.sock` });
const settled = (): Promise<void> => act(() => new Promise<void>((resolve) => setTimeout(resolve, 10)));

describe('what the window shows', () => {
  it('is not known until the conversation said it', () => {
    expect(shown(newChat()).current).toBeNull();
  });

  it('comes from the log while the chat is still starting', async () => {
    const id = newChat();
    const state = shown(id);
    start(id);
    page = { ...page, autoApprove: true };

    await act(() => createIpcPersistence().loadHistory(id, null, 50));

    expect(state.current).toBe(true);
  });

  it('is read from the chat when it is there, also for a page that was just reloaded', async () => {
    const id = newChat();
    const state = shown(id);
    conversation.says = true;

    connect(id);

    await waitFor(() => expect(state.current).toBe(true));
    expect(told).toEqual([]);
  });

  it('is what the conversation says after a restart, not what the window thought', async () => {
    const id = newChat();
    const state = shown(id);
    conversation.says = true;
    connect(id);
    await waitFor(() => expect(state.current).toBe(true));

    phaseIs(id, { phase: 'reconnecting', reason: 'runner disconnected', attempt: 1 });
    conversation.says = false;
    connect(id);

    await waitFor(() => expect(state.current).toBe(false));
    expect(told).toEqual([]);
  });

  it('follows a switch made elsewhere, also while an older answer is still on its way', async () => {
    const id = newChat();
    const state = shown(id);
    let answer: (info: unknown) => void = () => undefined;
    readInfo = () => new Promise((resolve) => (answer = resolve));
    connect(id);

    push(id, false);
    await act(async () => answer({ autoApprove: true }));
    await settled();

    expect(state.current).toBe(false);
  });

  it('is not turned back by a page of the log read later', async () => {
    const id = newChat();
    const state = shown(id);
    push(id, false);
    page = { ...page, autoApprove: true };

    await act(() => createIpcPersistence().loadHistory(id, null, 50));

    expect(state.current).toBe(false);
  });
});

describe('a switch made while the chat is not there', () => {
  it.each([false, true])('to %s shows at once and is handed over as soon as the chat is back', async (choice) => {
    const id = newChat();
    const state = shown(id);
    push(id, !choice);
    conversation = { says: !choice, there: false };
    start(id);

    await act(() => switchAutoApprove(id, choice));
    expect(state.current).toBe(choice);
    push(id, !choice);
    expect(state.current).toBe(choice);
    expect(told).toEqual([]);

    conversation.there = true;
    connect(id);
    await waitFor(() => expect(told).toEqual([choice]));
    await settled();
    expect(state.current).toBe(choice);
    expect(conversation.says).toBe(choice);
  });

  it('is tried again on the next report when the chat did not take it yet', async () => {
    const id = newChat();
    conversation = { says: true, there: false };
    await act(() => switchAutoApprove(id, false));
    connect(id);
    await settled();
    expect(told).toEqual([]);

    conversation.there = true;
    connect(id);

    await waitFor(() => expect(told).toEqual([false]));
  });

  it('says whether the chat has it, so nothing runs on the other setting', async () => {
    const id = newChat();
    conversation = { says: true, there: false };
    await act(() => switchAutoApprove(id, false));

    expect(await act(() => settleAutoApprove(id))).toBe(false);
    conversation.there = true;
    expect(await act(() => settleAutoApprove(id))).toBe(true);
    expect(told).toEqual([false]);
  });
});

describe('a switch made in a running chat', () => {
  it('goes to the chat once, and a later switch elsewhere wins again', async () => {
    const id = newChat();
    const state = shown(id);
    connect(id);
    await settled();

    await act(() => switchAutoApprove(id, true));
    expect(told).toEqual([true]);
    expect(state.current).toBe(true);

    push(id, false);
    expect(state.current).toBe(false);
  });
});

describe('a new conversation in the same chat', () => {
  it('keeps auto-approve on when the person had it on', async () => {
    const id = newChat();
    const state = shown(id);
    push(id, true);
    conversation = { says: true, there: true, fromAgent: false };

    await act(() => keepAutoApprove(id));
    conversation.says = false;
    start(id);
    connect(id);

    await waitFor(() => expect(told).toEqual([true]));
    await settled();
    expect(state.current).toBe(true);
  });

  it.each([
    ["is on by its agent's own setup, which the new conversation takes from the agent itself", true],
    ['comes from a runner that does not say whose switch it is', undefined],
  ])('is not told a switch that %s', async (_what, fromAgent) => {
    const id = newChat();
    const state = shown(id);
    push(id, true);
    conversation = { says: true, there: true, fromAgent };

    await act(() => keepAutoApprove(id));
    conversation = { says: false, there: true };
    start(id);
    connect(id);

    await waitFor(() => expect(state.current).toBe(false));
    expect(told).toEqual([]);
  });

  it('has it off when the conversation said so itself, as a bot does on its reset', async () => {
    const id = newChat();
    const state = shown(id);
    push(id, true);
    conversation = { says: true, there: true, fromAgent: false };

    await act(() => keepAutoApprove(id));
    conversation.says = false;
    push(id, false);
    start(id);
    connect(id);
    await settled();

    expect(state.current).toBe(false);
    expect(told).toEqual([]);
  });

  it('is never told a switch nobody made', async () => {
    const id = newChat();
    push(id, false);
    await act(() => keepAutoApprove(id));
    conversation.says = true;

    start(id);
    connect(id);
    await settled();

    expect(told).toEqual([]);
  });
});

/** It keeps the switch in the main process, off after every start, and does not report it. */
describe('a runner older than the shared switch', () => {
  it('gets the switch again after every start', async () => {
    const id = newChat();
    const state = shown(id);
    conversation.says = undefined;
    connect(id);
    await settled();
    expect(told).toEqual([]);

    await act(() => switchAutoApprove(id, true));
    start(id);
    connect(id);

    await waitFor(() => expect(told).toEqual([true, true]));
    expect(state.current).toBe(true);
  });
});
