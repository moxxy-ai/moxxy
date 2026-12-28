/**
 * useChat integration tests for cache-first history. A host that cannot serve a
 * pre-runner page stays retryable on connect; a successful startup page is
 * reconciled with the live runner tail after a disconnect/reconnect edge.
 * Unique workspace ids keep the module-level stores isolated.
 */

import { afterEach, describe, expect, it } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ConnectionSnapshot, MoxxyApi } from '@moxxy/desktop-ipc-contract';
import type { MoxxyEvent } from '@moxxy/sdk';
import { __setApiOverride } from './transport.js';
import { connectionStore } from './useConnection.js';
import { chatStore } from './chatStore.js';
import { createIpcPersistence } from './chatPersistence.js';
import { ChatStoreBridge, useChat } from './useChat.js';

let wsSeq = 0;
function ws(): string {
  wsSeq += 1;
  return `ws-usechat-${wsSeq}`;
}

function userPrompt(text: string, seq = 1, turnId = 'T1'): MoxxyEvent {
  return {
    id: `e-${text}`,
    seq,
    ts: 1,
    turnId,
    sessionId: 'S',
    source: 'user',
    type: 'user_prompt',
    text,
  } as unknown as MoxxyEvent;
}

function toolRequest(turnId: string, seq: number): MoxxyEvent {
  return {
    id: `e-tool-${turnId}`,
    seq,
    ts: seq,
    turnId,
    sessionId: 'S',
    source: 'model',
    type: 'tool_call_requested',
    callId: `call-${turnId}`,
    name: 'write_file',
    input: { path: 'report.pdf' },
  } as unknown as MoxxyEvent;
}

function assistantMessage(turnId: string, seq: number): MoxxyEvent {
  return {
    id: `e-answer-${turnId}`,
    seq,
    ts: seq,
    turnId,
    sessionId: 'S',
    source: 'model',
    type: 'assistant_message',
    content: 'Done.',
    stopReason: 'end_turn',
  } as unknown as MoxxyEvent;
}

function connectedSnapshot(): ConnectionSnapshot {
  return {
    phase: {
      phase: 'connected',
      socket: '/tmp/sock',
      sessionId: 'S',
      activeProvider: null,
      activeMode: null,
    },
    cliPath: null,
    attempts: 0,
    log: [],
  };
}

afterEach(() => {
  __setApiOverride(null);
});

describe('useChat history backfill on runner connect', () => {
  it('restores an active turn when an already-connected surface missed its start push', async () => {
    const id = ws();
    const turnId = 'turn-started-before-focus-opened';
    const history = [userPrompt('Create the PDF.', 1, turnId), toolRequest(turnId, 2)];
    const invoke = (async (cmd: string) => {
      if (cmd === 'chat.loadHistory') return { events: history, prevCursor: null };
      if (cmd === 'session.activeTurn') return { turnId };
      return undefined;
    }) as unknown as MoxxyApi['invoke'];
    __setApiOverride({ invoke, subscribe: () => () => {} });
    chatStore.setPersistence(createIpcPersistence());
    connectionStore.setSnapshot(id, connectedSnapshot());

    const { result } = renderHook(() => useChat(id));

    await waitFor(() => {
      expect(result.current.events).toHaveLength(2);
      expect(result.current.sending).toBe(true);
      expect(result.current.activeTurnId).toBe(turnId);
    });
  });

  it('does not restore a completed turn from an already-connected live history', async () => {
    const id = ws();
    const turnId = 'turn-completed-before-focus-opened';
    const history = [userPrompt('Create the PDF.', 1, turnId), assistantMessage(turnId, 2)];
    let loadCalls = 0;
    const invoke = (async (cmd: string) => {
      if (cmd === 'chat.loadHistory') {
        loadCalls += 1;
        return { events: history, prevCursor: null };
      }
      if (cmd === 'session.activeTurn') return { turnId: null };
      return undefined;
    }) as unknown as MoxxyApi['invoke'];
    __setApiOverride({ invoke, subscribe: () => () => {} });
    chatStore.setPersistence(createIpcPersistence());
    connectionStore.setSnapshot(id, connectedSnapshot());

    const { result } = renderHook(() => useChat(id));

    await waitFor(() => expect(loadCalls).toBeGreaterThanOrEqual(2));
    expect(result.current.sending).toBe(false);
    expect(result.current.activeTurnId).toBeNull();
  });

  it('does not infer a running turn from a disconnected stale disk page', async () => {
    const id = ws();
    const turnId = 'turn-left-open-before-crash';
    const history = [userPrompt('Old unfinished task', 1, turnId), toolRequest(turnId, 2)];
    const invoke = (async (cmd: string) => {
      if (cmd === 'chat.loadHistory') return { events: history, prevCursor: null };
      return undefined;
    }) as unknown as MoxxyApi['invoke'];
    __setApiOverride({ invoke, subscribe: () => () => {} });
    chatStore.setPersistence(createIpcPersistence());

    const { result } = renderHook(() => useChat(id));

    await waitFor(() => expect(result.current.events).toHaveLength(2));
    expect(result.current.sending).toBe(false);
    expect(result.current.activeTurnId).toBeNull();
  });

  it('does not restore an orphaned turn when the connected runner reports no active work', async () => {
    const id = ws();
    const turnId = 'turn-left-open-before-runner-restart';
    const history = [userPrompt('Old unfinished task', 1, turnId), toolRequest(turnId, 2)];
    const invoke = (async (cmd: string) => {
      if (cmd === 'chat.loadHistory') return { events: history, prevCursor: null };
      if (cmd === 'session.activeTurn') return { turnId: null };
      return undefined;
    }) as unknown as MoxxyApi['invoke'];
    __setApiOverride({ invoke, subscribe: () => () => {} });
    chatStore.setPersistence(createIpcPersistence());
    connectionStore.setSnapshot(id, connectedSnapshot());

    const { result } = renderHook(() => useChat(id));

    await waitFor(() => expect(result.current.events).toHaveLength(2));
    expect(result.current.sending).toBe(false);
    expect(result.current.activeTurnId).toBeNull();
  });

  it('re-loads history once the workspace runner reaches connected', async () => {
    const id = ws();
    // The runner is "not connected" until the test flips this — chat.loadHistory
    // returns null in that window, exactly like the IPC handler with no attached
    // supervisor.
    const state = { connected: false };
    let loadCalls = 0;
    const invoke = (async (cmd: string) => {
      if (cmd === 'chat.loadHistory') {
        loadCalls += 1;
        return state.connected ? { events: [userPrompt('hello')], prevCursor: null } : null;
      }
      if (cmd === 'session.activeTurn') return { turnId: null };
      return undefined;
    }) as unknown as MoxxyApi['invoke'];
    __setApiOverride({ invoke, subscribe: () => () => {} });
    chatStore.setPersistence(createIpcPersistence());

    const { result } = renderHook(() => useChat(id));

    // First open races the spawn: the load runs, returns null, and the
    // transcript shows empty (retryable — slot left unloaded).
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.isEmpty).toBe(true);
    expect(result.current.events).toHaveLength(0);
    const callsBeforeConnect = loadCalls;
    expect(callsBeforeConnect).toBeGreaterThan(0);

    // Runner attaches → connection.changed flips the workspace to connected.
    act(() => {
      state.connected = true;
      connectionStore.setSnapshot(id, connectedSnapshot());
    });

    // The hook re-runs loadInitial and the transcript backfills — no re-open.
    await waitFor(() => expect(result.current.events).toHaveLength(1));
    expect(result.current.isEmpty).toBe(false);
    expect(loadCalls).toBeGreaterThan(callsBeforeConnect);
  });

  it('reconciles a successful startup page with the live tail on reconnect', async () => {
    const id = ws();
    let loadCalls = 0;
    let history = [userPrompt('hi')];
    const invoke = (async (cmd: string) => {
      if (cmd === 'chat.loadHistory') {
        loadCalls += 1;
        return { events: history, prevCursor: null };
      }
      if (cmd === 'session.activeTurn') return { turnId: null };
      return undefined;
    }) as unknown as MoxxyApi['invoke'];
    __setApiOverride({ invoke, subscribe: () => () => {} });
    chatStore.setPersistence(createIpcPersistence());

    // Already connected at first open.
    connectionStore.setSnapshot(id, connectedSnapshot());
    const { result } = renderHook(() => useChat(id));

    await waitFor(() => expect(result.current.events).toHaveLength(1));
    const callsAfterLoad = loadCalls;

    // The startup snapshot can become stale while disconnected. Reconnecting
    // must pull the live tail without duplicating the already-rendered prompt.
    act(() => {
      connectionStore.setSnapshot(id, {
        ...connectedSnapshot(),
        phase: { phase: 'reconnecting', reason: 'drop', attempt: 1 },
      });
    });
    history = [...history, userPrompt('arrived while offline', 2)];
    act(() => {
      connectionStore.setSnapshot(id, connectedSnapshot());
    });
    await waitFor(() => expect(result.current.events).toHaveLength(2));
    expect(loadCalls).toBeGreaterThan(callsAfterLoad);
    expect(result.current.events.map((event) => event.id)).toEqual([
      'e-hi',
      'e-arrived while offline',
    ]);
  });

  it('routes runner.turn.activity notifications through ChatStoreBridge into useChat().liveActivity', async () => {
    const id = ws();
    const handlers = new Map<string, Set<(payload: unknown) => void>>();
    const emit = (channel: string, payload: unknown): void => {
      for (const fn of handlers.get(channel) ?? []) fn(payload);
    };
    const invoke = (async (cmd: string) => {
      if (cmd === 'chat.loadHistory') return { events: [], prevCursor: null };
      if (cmd === 'session.activeTurn') return { turnId: null };
      return undefined;
    }) as unknown as MoxxyApi['invoke'];
    const subscribe = ((channel: string, fn: (payload: unknown) => void) => {
      let set = handlers.get(channel);
      if (!set) {
        set = new Set();
        handlers.set(channel, set);
      }
      set.add(fn);
      return () => set.delete(fn);
    }) as unknown as MoxxyApi['subscribe'];

    __setApiOverride({ invoke, subscribe });
    const bridge = renderHook(() => ChatStoreBridge());
    const { result } = renderHook(() => useChat(id));

    await waitFor(() => expect(handlers.has('runner.turn.activity')).toBe(true));

    act(() => {
      emit('runner.turn.started', { workspaceId: id, turnId: 'T-bridge', visibility: 'foreground' });
      emit('runner.turn.activity', {
        workspaceId: id,
        activity: {
          sessionId: 'S',
          turnId: 'T-bridge',
          ts: Date.now() + 2_000,
          phase: 'preparing_tool',
          toolName: 'Write',
        },
      });
    });

    expect(result.current.liveActivity).toMatchObject({
      turnId: 'T-bridge',
      phase: 'preparing_tool',
      toolName: 'Write',
    });

    act(() => {
      emit('runner.turn.complete', { workspaceId: id, turnId: 'T-bridge', error: null });
    });

    expect(result.current.liveActivity).toBeNull();
    bridge.unmount();
  });
});
