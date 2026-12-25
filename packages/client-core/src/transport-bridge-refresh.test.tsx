import { act, render, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  ConnectionSnapshot,
  DesksOverview,
  IpcEvents,
  MoxxyApi,
} from '@moxxy/desktop-ipc-contract';
import type { MoxxyEvent } from '@moxxy/sdk';

import { configureTransport } from './transport.js';
import { ChatStoreBridge } from './useChat.js';
import { useAutoApprove } from './autoApprove.js';
import { chatStore } from './chatStore.js';
import { askStore } from './askStore.js';
import { ConnectionBridge, connectionStore } from './useConnection.js';
import { __resetDesksStoreForTests, desksStore } from './useDesks.js';

type EventHandler<K extends keyof IpcEvents> = (payload: IpcEvents[K]) => void;

function connectedSnapshot(workspaceId: string): ConnectionSnapshot {
  return {
    phase: {
      phase: 'connected',
      socket: '',
      sessionId: workspaceId,
      activeProvider: 'codex-agent',
      activeMode: 'default',
    },
    cliPath: null,
    attempts: 0,
    log: [],
  };
}

function fakeApi(
  workspaceId: string,
  opts: {
    readonly snapshot?: () => ConnectionSnapshot;
    readonly desksOverview?: DesksOverview;
  } = {},
): {
  api: MoxxyApi;
  emit: <K extends keyof IpcEvents>(channel: K, payload: IpcEvents[K]) => void;
  invoke: ReturnType<typeof vi.fn>;
  subscriptions: Map<keyof IpcEvents, Set<EventHandler<keyof IpcEvents>>>;
} {
  const subscriptions = new Map<keyof IpcEvents, Set<EventHandler<keyof IpcEvents>>>();
  const invoke = vi.fn(async (cmd: string) => {
    if (cmd === 'connection.snapshotAll') {
      return [{ workspaceId, ...(opts.snapshot?.() ?? connectedSnapshot(workspaceId)) }];
    }
    if (cmd === 'connection.activeWorkspace') return workspaceId;
    if (cmd === 'desks.list' && opts.desksOverview) return opts.desksOverview;
    if (cmd === 'chat.append') return undefined;
    if (cmd === 'chat.migrate') return undefined;
    throw new Error(`unexpected ${cmd}`);
  });
  const api: MoxxyApi = {
    invoke: invoke as unknown as MoxxyApi['invoke'],
    subscribe: ((channel: keyof IpcEvents, handler: EventHandler<keyof IpcEvents>) => {
      let handlers = subscriptions.get(channel);
      if (!handlers) {
        handlers = new Set();
        subscriptions.set(channel, handlers);
      }
      handlers.add(handler);
      return () => {
        handlers?.delete(handler);
      };
    }) as MoxxyApi['subscribe'],
  };
  return {
    api,
    emit: (channel, payload) => {
      subscriptions.get(channel)?.forEach((handler) => handler(payload));
    },
    invoke,
    subscriptions,
  };
}

function userPrompt(workspaceId: string, id: string, text: string): MoxxyEvent {
  return {
    id,
    type: 'user_prompt',
    text,
    ts: 1,
    seq: 1,
    turnId: `${id}-turn`,
    sessionId: workspaceId,
    source: 'user',
  };
}

afterEach(() => {
  act(() => {
    __resetDesksStoreForTests();
    connectionStore.setActive(null);
  });
  vi.useRealTimers();
});

describe('client bridges after transport replacement', () => {
  it('re-primes connection snapshots from the newly configured transport', async () => {
    const first = fakeApi('session-old');
    configureTransport(first.api);
    render(<ConnectionBridge />);

    await waitFor(() => expect(connectionStore.active$()).toBe('session-old'));

    const second = fakeApi('session-new');
    act(() => {
      configureTransport(second.api);
    });

    await waitFor(() => expect(connectionStore.active$()).toBe('session-new'));
    expect(second.invoke).toHaveBeenCalledWith('connection.snapshotAll');
  });

  it('re-primes a cold-start loading snapshot when the initial connection event was missed', async () => {
    const workspaceId = 'session-cold-start-resync';
    let connected = false;
    const bridge = fakeApi(workspaceId, {
      snapshot: () =>
        connected
          ? connectedSnapshot(workspaceId)
          : {
              phase: {
                phase: 'spawning',
                cliPath: '/tmp/moxxy',
                socket: '/tmp/moxxy.sock',
                pid: 123,
              },
              cliPath: '/tmp/moxxy',
              attempts: 0,
              log: [],
            },
    });
    configureTransport(bridge.api);
    render(<ConnectionBridge />);

    await waitFor(() =>
      expect(connectionStore.get(workspaceId)?.phase.phase).toBe('spawning'),
    );

    connected = true;

    await waitFor(
      () => expect(connectionStore.get(workspaceId)?.phase.phase).toBe('connected'),
      { timeout: 2500 },
    );
    expect(
      bridge.invoke.mock.calls.filter(([cmd]) => cmd === 'connection.snapshotAll').length,
    ).toBeGreaterThanOrEqual(2);
  });

  it('re-subscribes chat events on the newly configured transport', async () => {
    const first = fakeApi('chat-old');
    configureTransport(first.api);
    render(<ChatStoreBridge />);

    const second = fakeApi('chat-new');
    act(() => {
      configureTransport(second.api);
    });

    act(() => {
      second.emit('runner.event', {
        workspaceId: 'chat-new',
        event: userPrompt('chat-new', 'event-new', 'hello from new transport'),
      });
    });

    await waitFor(() =>
      expect(chatStore.getChat('chat-new').events).toEqual([
        expect.objectContaining({ id: 'event-new', text: 'hello from new transport' }),
      ]),
    );
    expect(first.subscriptions.get('runner.event')?.size ?? 0).toBe(0);
    expect(second.subscriptions.get('runner.event')?.size ?? 0).toBeGreaterThan(0);
  });

  it('mirrors shared turn starts so every attached client shows thinking state', async () => {
    const bridge = fakeApi('turn-sync');
    configureTransport(bridge.api);
    render(<ChatStoreBridge />);

    act(() => {
      bridge.emit('runner.turn.started', { workspaceId: 'turn-sync', turnId: 'turn-1' });
    });

    await waitFor(() => {
      const snap = chatStore.getChat('turn-sync');
      expect(snap.sending).toBe(true);
      expect(snap.activeTurnId).toBe('turn-1');
    });

    act(() => {
      bridge.emit('runner.turn.complete', {
        workspaceId: 'turn-sync',
        turnId: 'turn-1',
        error: null,
      });
    });

    await waitFor(() => expect(chatStore.getChat('turn-sync').sending).toBe(false));
  });

  it('does not surface a background settings turn as chat activity', async () => {
    const bridge = fakeApi('background-turn-sync');
    configureTransport(bridge.api);
    render(<ChatStoreBridge />);

    act(() => {
      bridge.emit('runner.turn.started', {
        workspaceId: 'background-turn-sync',
        turnId: 'turn-background',
        visibility: 'background',
      });
    });

    await act(async () => Promise.resolve());
    expect(chatStore.getChat('background-turn-sync')).toMatchObject({
      sending: false,
      activeTurnId: null,
    });
  });

  it('drops permission prompts resolved by another attached client', async () => {
    const bridge = fakeApi('ask-sync');
    configureTransport(bridge.api);
    render(<ChatStoreBridge />);

    act(() => {
      bridge.emit('ask.request', {
        requestId: 'ask-sync-1',
        workspaceId: 'ask-sync',
        kind: 'permission',
        tool: { name: 'Write', input: {} },
      });
    });

    await waitFor(() =>
      expect(askStore.getAll().some((ask) => ask.requestId === 'ask-sync-1')).toBe(true),
    );

    act(() => {
      bridge.emit('ask.resolved', { workspaceId: 'ask-sync', requestId: 'ask-sync-1' });
    });

    await waitFor(() =>
      expect(askStore.getAll().some((ask) => ask.requestId === 'ask-sync-1')).toBe(false),
    );
  });

  it('mirrors shared model selection changes into the local chat store', async () => {
    const bridge = fakeApi('model-sync');
    configureTransport(bridge.api);
    render(<ChatStoreBridge />);

    act(() => {
      bridge.emit('session.model.changed', { workspaceId: 'model-sync', model: 'gpt-5.4' });
    });

    await waitFor(() => expect(chatStore.getModel('model-sync')).toBe('gpt-5.4'));
  });

  it('mirrors shared auto-approve changes into the local chat store', async () => {
    const bridge = fakeApi('auto-sync');
    configureTransport(bridge.api);
    render(<ChatStoreBridge />);

    act(() => {
      bridge.emit('session.autoApprove.changed', {
        workspaceId: 'auto-sync',
        enabled: true,
      });
    });

    expect(renderHook(() => useAutoApprove('auto-sync')).result.current).toBe(true);
  });

  it('mirrors remote chat clears without echoing another persistence clear', async () => {
    const bridge = fakeApi('clear-sync');
    configureTransport(bridge.api);
    render(<ChatStoreBridge />);

    act(() => {
      bridge.emit('runner.event', {
        workspaceId: 'clear-sync',
        event: userPrompt('clear-sync', 'event-before-clear', 'history that should disappear'),
      });
    });

    await waitFor(() =>
      expect(chatStore.getChat('clear-sync').events).toEqual([
        expect.objectContaining({ id: 'event-before-clear' }),
      ]),
    );

    act(() => {
      bridge.emit('chat.cleared', { workspaceId: 'clear-sync' });
    });

    await waitFor(() => expect(chatStore.getChat('clear-sync').events).toEqual([]));
    expect(bridge.invoke).not.toHaveBeenCalledWith('chat.clearLog', {
      workspaceId: 'clear-sync',
    });
  });

  it('refreshes desks when a user prompt lands on a New session placeholder', async () => {
    vi.useFakeTimers();
    const overview: DesksOverview = {
      activeId: 'desk-a',
      desks: [
        {
          id: 'desk-a',
          name: 'Desk A',
          cwd: '/repo',
          color: '#3b82f6',
          createdAt: 1,
          activeSessionId: 'session-new',
          sessions: [{ id: 'session-new', name: 'New session', createdAt: 1 }],
        },
      ],
    };
    const bridge = fakeApi('session-new', { desksOverview: overview });
    configureTransport(bridge.api);
    await act(async () => {
      await desksStore.refresh();
    });
    expect(bridge.invoke.mock.calls.filter(([cmd]) => cmd === 'desks.list')).toHaveLength(1);
    render(<ChatStoreBridge />);

    act(() => {
      bridge.emit('runner.event', {
        workspaceId: 'session-new',
        event: userPrompt('session-new', 'event-title-refresh', 'first real prompt'),
      });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });

    expect(bridge.invoke.mock.calls.filter(([cmd]) => cmd === 'desks.list')).toHaveLength(2);
  });
});
