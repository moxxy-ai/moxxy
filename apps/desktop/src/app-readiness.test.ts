import { describe, expect, it } from 'vitest';
import type { ConnectionPhase, ConnectionSnapshot } from '@moxxy/desktop-ipc-contract';
import {
  describeConnectionPhase,
  resolveActiveSessionShell,
  shouldShowProviderRecovery,
  isProviderRecoveryDismissed,
  shouldShowBlockingConnectionScreen,
  type LastConnectedSession,
} from './app-readiness';

const connectedPhase = (sessionId: string): LastConnectedSession['phase'] => ({
  phase: 'connected',
  socket: `/tmp/${sessionId}.sock`,
  sessionId,
  activeProvider: 'codex-agent',
  activeMode: 'default',
});

const snapshot = (phase: ConnectionPhase): ConnectionSnapshot => ({
  phase,
  cliPath: null,
  attempts: 0,
  log: [],
});

describe('resolveActiveSessionShell', () => {
  it('opens the shell while the first runner snapshot is still pending', () => {
    const state = resolveActiveSessionShell({
      activeWorkspaceId: 'session-a',
      snapshot: null,
      lastConnected: null,
    });

    expect(state.needsInitialSplash).toBe(false);
    expect(state.connected).toBe(false);
    expect(state.sessionLoading).toBe(true);
    expect(state.phase.phase).toBe('reconnecting');
    expect(shouldShowBlockingConnectionScreen(state, false)).toBe(false);
  });

  it('does not reuse a previous session connected phase while a newly selected session has no snapshot yet', () => {
    const state = resolveActiveSessionShell({
      activeWorkspaceId: 'session-b',
      snapshot: null,
      lastConnected: {
        workspaceId: 'session-a',
        phase: connectedPhase('session-a'),
      },
    });

    expect(state.needsInitialSplash).toBe(false);
    expect(state.connected).toBe(false);
    expect(state.sessionLoading).toBe(true);
    expect(state.phase.phase).toBe('reconnecting');
  });

  it('allows the same session to reuse its last connected phase during a transient snapshot gap', () => {
    const phase = connectedPhase('session-a');
    const state = resolveActiveSessionShell({
      activeWorkspaceId: 'session-a',
      snapshot: null,
      lastConnected: {
        workspaceId: 'session-a',
        phase,
      },
    });

    expect(state.needsInitialSplash).toBe(false);
    expect(state.connected).toBe(true);
    expect(state.sessionLoading).toBe(false);
    expect(state.phase).toBe(phase);
  });

  it('marks an active session snapshot as loading until that session is connected', () => {
    const state = resolveActiveSessionShell({
      activeWorkspaceId: 'session-b',
      snapshot: snapshot({ phase: 'attaching', socket: '/tmp/session-b.sock' }),
      lastConnected: {
        workspaceId: 'session-a',
        phase: connectedPhase('session-a'),
      },
    });

    expect(state.connected).toBe(false);
    expect(state.sessionLoading).toBe(true);
    expect(state.phase.phase).toBe('attaching');
  });

  it('uses the active session snapshot once it is connected', () => {
    const phase = connectedPhase('session-b');
    const state = resolveActiveSessionShell({
      activeWorkspaceId: 'session-b',
      snapshot: snapshot(phase),
      lastConnected: {
        workspaceId: 'session-a',
        phase: connectedPhase('session-a'),
      },
    });

    expect(state.connected).toBe(true);
    expect(state.sessionLoading).toBe(false);
    expect(state.phase).toBe(phase);
  });

  it('keeps a connected cold-start session in the loading shell until session.info is ready', () => {
    const phase = connectedPhase('session-b');
    const state = resolveActiveSessionShell({
      activeWorkspaceId: 'session-b',
      snapshot: snapshot(phase),
      lastConnected: {
        workspaceId: 'session-a',
        phase: connectedPhase('session-a'),
      },
      sessionInfoReady: false,
    });

    expect(state.connected).toBe(true);
    expect(state.sessionLoading).toBe(true);
    expect(state.phase).toBe(phase);
  });

  it('does not hide terminal connection errors behind a loading state', () => {
    const state = resolveActiveSessionShell({
      activeWorkspaceId: 'session-b',
      snapshot: snapshot({ phase: 'failed', error: 'runner crashed' }),
      lastConnected: {
        workspaceId: 'session-a',
        phase: connectedPhase('session-a'),
      },
    });

    expect(state.connected).toBe(false);
    expect(state.sessionLoading).toBe(false);
    expect(state.phase.phase).toBe('failed');
    expect(shouldShowBlockingConnectionScreen(state, false)).toBe(true);
  });

  it('does not show provider recovery while the selected cold-start session is still loading', () => {
    expect(
      shouldShowProviderRecovery(
        {
          phase: 'connected',
          socket: '/tmp/fresh.sock',
          sessionId: 'fresh-session',
          activeProvider: null,
          activeMode: 'default',
        },
        true,
      ),
    ).toBe(false);
  });

  it('lets an explicitly skipped provider recovery reveal the shell', () => {
    expect(
      shouldShowProviderRecovery(
        {
          phase: 'connected',
          socket: '/tmp/skipped-provider.sock',
          sessionId: 'skipped-provider-session',
          activeProvider: null,
          activeMode: 'default',
        },
        false,
        true,
      ),
    ).toBe(false);
  });
});

/** While a chat starts for the first time, messages can be written ahead of its runner. */
describe('resolveActiveSessionShell, warming up', () => {
  const warmingUp = (
    snapshot_: ConnectionSnapshot | null,
    over: Partial<Parameters<typeof resolveActiveSessionShell>[0]> = {},
  ): boolean =>
    resolveActiveSessionShell({ activeWorkspaceId: 'a', snapshot: snapshot_, lastConnected: null, ...over }).warmingUp;

  it('holds from the click until the chat is connected and has told about itself', () => {
    expect(warmingUp(null)).toBe(true);
    expect(warmingUp(snapshot({ phase: 'spawning' } as ConnectionPhase))).toBe(true);
    expect(warmingUp(snapshot({ phase: 'attaching', socket: '/tmp/a.sock' }))).toBe(true);
    expect(warmingUp(snapshot(connectedPhase('a')), { sessionInfoReady: false })).toBe(true);
    expect(warmingUp(snapshot(connectedPhase('a')), { sessionInfoReady: true })).toBe(false);
  });

  it('holds for another chat opened after the first', () => {
    expect(warmingUp(null, { lastConnected: { workspaceId: 'b', phase: connectedPhase('b') } })).toBe(true);
  });

  it('holds for one that gave its process back, which opens like one not opened since the app started', () => {
    const look = (snapshot_: ConnectionSnapshot | null): unknown => {
      const { phase: _phase, ...rest } = resolveActiveSessionShell({ activeWorkspaceId: 'a', snapshot: snapshot_, lastConnected: null });
      return rest;
    };
    expect(look(snapshot({ phase: 'idle' }))).toEqual(look(null));
  });

  it('is over for a chat that failed to start or lost its runner, and stays over', () => {
    const lost = (phase: ConnectionPhase): ConnectionSnapshot => ({ ...snapshot(phase), attempts: 1 });
    expect(warmingUp(lost({ phase: 'reconnecting', reason: 'runner disconnected', attempt: 1 }))).toBe(false);
    expect(warmingUp(lost({ phase: 'attaching', socket: '/tmp/a.sock' }))).toBe(false);
    expect(warmingUp(snapshot({ phase: 'failed', error: 'runner crashed' }))).toBe(false);
  });

  it('means nothing without a chat', () => {
    expect(warmingUp(null, { activeWorkspaceId: null })).toBe(false);
  });
});

describe('describeConnectionPhase', () => {
  it('says the runtime is starting — not reconnecting — before the first runner snapshot', () => {
    const state = resolveActiveSessionShell({
      activeWorkspaceId: 'session-a',
      snapshot: null,
      lastConnected: null,
    });

    const label = describeConnectionPhase(state.phase);
    expect(label).not.toMatch(/reconnect/i);
    expect(label).toBe('Starting the agent runtime…');
  });

  it('says a newly selected session is loading, not reconnecting', () => {
    const state = resolveActiveSessionShell({
      activeWorkspaceId: 'session-b',
      snapshot: null,
      lastConnected: { workspaceId: 'session-a', phase: connectedPhase('session-a') },
    });

    expect(describeConnectionPhase(state.phase)).toBe('Loading selected session…');
  });

  it('keeps calling a lost runner a reconnect', () => {
    expect(
      describeConnectionPhase({ phase: 'reconnecting', reason: 'runner disconnected', attempt: 2 }),
    ).toBe('Reconnecting — runner disconnected');
  });
});

describe('isProviderRecoveryDismissed', () => {
  it('keeps the shell open right after a first run that skipped choosing a model', () => {
    expect(
      isProviderRecoveryDismissed({
        dismissedFor: null,
        activeWorkspaceId: 'first-workspace',
        justFinishedOnboarding: true,
      }),
    ).toBe(true);
  });

  it('honours a skip of the recovery screen for that workspace only', () => {
    const base = { dismissedFor: 'a', justFinishedOnboarding: false };
    expect(isProviderRecoveryDismissed({ ...base, activeWorkspaceId: 'a' })).toBe(true);
    expect(isProviderRecoveryDismissed({ ...base, activeWorkspaceId: 'b' })).toBe(false);
  });

  it('asks again on a later start when nothing was skipped in this run', () => {
    expect(
      isProviderRecoveryDismissed({
        dismissedFor: null,
        activeWorkspaceId: 'a',
        justFinishedOnboarding: false,
      }),
    ).toBe(false);
  });
});
