import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  BrowserWindow: {
    getAllWindows: () => [],
    getFocusedWindow: () => null,
  },
  dialog: {
    showOpenDialog: vi.fn(),
  },
  ipcMain: { handle: () => undefined },
}));

const sendState = vi.hoisted(() => ({
  driverPublishedWhenConnectedSent: [] as boolean[],
  detach: vi.fn(),
}));

vi.mock('./send-event', () => ({
  sendEvent: vi.fn((_window, channel: string, payload: { phase?: { phase?: string } }) => {
    if (channel === 'connection.changed' && payload.phase?.phase === 'connected') {
      sendState.driverPublishedWhenConnectedSent.push(drivers.has('fresh-session'));
    }
  }),
}));

vi.mock('./session-driver', () => ({
  SessionDriver: vi.fn().mockImplementation(function (session: unknown) {
    return {
      wraps: (candidate: unknown) => candidate === session,
      dispose: vi.fn(),
      attachWindow: vi.fn(() => sendState.detach),
    };
  }),
}));

import { bindWindow } from './ipc';
import { broadcastHostEvent } from './event-bus';
import { drivers } from './ipc/shared';
import { sendEvent } from './send-event';
import type { ConnectionPhase } from '@moxxy/desktop-ipc-contract';
import type { RunnerPool } from './runner-pool';
import type { RunnerSupervisor } from './runner-supervisor';

const connectedPhase = {
  phase: 'connected',
  socket: '/tmp/fresh-session.sock',
  sessionId: 'fresh-session',
  activeProvider: 'codex-agent',
  activeMode: 'default',
} as const;

class FakePool extends EventEmitter {
  phase: ConnectionPhase = connectedPhase;
  readonly supervisor = {
    snapshot: () => ({
      phase: this.phase,
      cliPath: null,
      attempts: 0,
      log: [],
    }),
    remote: () => ({ tag: 'remote-session' }),
  } as unknown as RunnerSupervisor;

  get(id: string): RunnerSupervisor | null {
    return id === 'fresh-session' ? this.supervisor : null;
  }

  list(): ReadonlyArray<{ id: string; supervisor: RunnerSupervisor }> {
    return [];
  }
}

class PrimedFakePool extends FakePool {
  override list(): ReadonlyArray<{ id: string; supervisor: RunnerSupervisor }> {
    return [{ id: 'fresh-session', supervisor: this.supervisor }];
  }
}

const fakeWindow = {
  isDestroyed: () => false,
} as never;

afterEach(() => {
  drivers.clear();
  sendState.driverPublishedWhenConnectedSent = [];
  vi.clearAllMocks();
});

describe('bindWindow session readiness ordering', () => {
  it('publishes the session driver before announcing a connected session', () => {
    const pool = new FakePool();
    const cleanup = bindWindow(pool as unknown as RunnerPool, fakeWindow);

    pool.emit('change', 'fresh-session');

    expect(sendState.driverPublishedWhenConnectedSent).toEqual([true]);
    cleanup();
  });

  it('publishes the session driver before replaying an already connected session on bind', () => {
    const pool = new PrimedFakePool();
    const cleanup = bindWindow(pool as unknown as RunnerPool, fakeWindow);

    expect(sendState.driverPublishedWhenConnectedSent).toEqual([true]);
    cleanup();
  });

  it('leaves the Mini Chat with the driver of a lost chat, which still has to say that its turn ended', () => {
    const pool = new FakePool();
    const closeMain = bindWindow(pool as unknown as RunnerPool, fakeWindow);
    const closeMini = bindWindow(pool as unknown as RunnerPool, fakeWindow, { claimGlobal: false });
    pool.emit('change', 'fresh-session');

    pool.phase = { phase: 'reconnecting', reason: 'runner disconnected', attempt: 1 };
    pool.emit('change', 'fresh-session');
    expect(sendState.detach).not.toHaveBeenCalled();

    closeMini();
    expect(sendState.detach).toHaveBeenCalledTimes(1);
    closeMain();
  });

  it('forwards host-level events to the bound desktop window until cleanup', () => {
    const pool = new FakePool();
    const cleanup = bindWindow(pool as unknown as RunnerPool, fakeWindow);
    const payload = { desks: [], activeId: null };
    vi.mocked(sendEvent).mockClear();

    broadcastHostEvent('desks.changed', payload);

    expect(sendEvent).toHaveBeenCalledWith(fakeWindow, 'desks.changed', payload);

    vi.mocked(sendEvent).mockClear();
    cleanup();
    broadcastHostEvent('desks.changed', payload);

    expect(sendEvent).not.toHaveBeenCalled();
  });
});
