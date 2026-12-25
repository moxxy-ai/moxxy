/**
 * The whole window over a host that has one chat, whose runner is still
 * starting. The fake `api` shim stands in for the IPC transport.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { __setApiOverride } from '@moxxy/client-core';
import type { AppSetupState, AppUpdatePlan, ConnectionPhase, DesksOverview } from '@moxxy/desktop-ipc-contract';
import { App } from './App';

const desks: DesksOverview = {
  activeId: 'desk',
  desks: [
    {
      id: 'desk',
      name: 'Desk',
      cwd: '/work',
      color: '#fff',
      createdAt: 1,
      activeSessionId: 'chat',
      sessions: [{ id: 'chat', name: 'New session', createdAt: 1, eventCount: 0 }],
    },
  ],
};
const starting: ConnectionPhase = { phase: 'spawning', cliPath: '/moxxy', socket: '/chat.sock' };
const nothingToSetUp: AppSetupState = { reason: null, phase: 'done', steps: [], notes: [] };
/** What the host answers this early. It refuses the rest. */
const answers = new Map<string, unknown>([
  ['app.appBooted', undefined],
  ['app.setup', nothingToSetUp],
  ['connection.activeWorkspace', 'chat'],
  ['connection.snapshotAll', [{ workspaceId: 'chat', phase: starting, cliPath: '/moxxy', attempts: 0, log: [] }]],
  ['desks.list', desks],
  ['prefs.read', { onboardingComplete: true }],
]);

const handlers = new Map<string, Set<(payload: unknown) => void>>();
let calls: Array<[string, unknown]> = [];
const emit = (event: string, payload: unknown): void =>
  act(() => handlers.get(event)?.forEach((handler) => handler(payload)));

beforeEach(() => {
  calls = [];
  __setApiOverride({
    invoke: async (command: string, args?: unknown) => {
      calls.push([command, args]);
      if (answers.has(command)) return answers.get(command);
      throw new Error(`no answer to ${command} yet`);
    },
    subscribe: (event: string, handler: (payload: unknown) => void) => {
      const listening = handlers.get(event) ?? new Set();
      handlers.set(event, listening.add(handler));
      return () => listening.delete(handler);
    },
  } as never);
});

afterEach(() => {
  cleanup();
  __setApiOverride(null);
  handlers.clear();
});

const field = (): HTMLElement => screen.getByTestId('composer-input');

describe('the field of a chat that is still starting', () => {
  beforeEach(async () => {
    render(<App />);
    await waitFor(() => expect(field()).toBeEnabled());
  });

  it('takes no messages while the installer screen covers it', () => {
    const updating: AppUpdatePlan = {
      id: 'plan-1',
      createdAt: 1_000,
      route: 'hot',
      version: '0.6.0',
      steps: [{ id: 'app', status: 'running' }, { id: 'restart', status: 'pending' }],
    };
    emit('app.update.plan', updating);
    const cover = screen.getByRole('dialog', { name: 'Updating Moxxy' });
    expect(field()).toBeDisabled();

    emit('app.update.plan', { ...updating, steps: [{ id: 'app', status: 'failed', error: 'offline' }] });
    expect(field()).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    fireEvent.animationEnd(cover);
    expect(cover).not.toBeInTheDocument();
    expect(field()).toBeEnabled();
  });

  it('takes no messages once the chat has lost its runner', () => {
    emit('connection.changed', { workspaceId: 'chat', phase: { phase: 'reconnecting', reason: 'runner closed', attempt: 1 } });

    expect(field()).toBeDisabled();
  });
});

it('tells the host which chat it shows, so that chat keeps its process', async () => {
  render(<App />);
  await waitFor(() => expect(calls).toContainEqual(['window.chats', { window: 'main', shown: 'chat', waiting: [] }]));
});
