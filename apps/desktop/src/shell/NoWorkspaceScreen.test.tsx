import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { __setApiOverride } from '@moxxy/client-core';
import type { MoxxyApi } from '@moxxy/desktop-ipc-contract';
import { NoWorkspaceScreen } from './NoWorkspaceScreen';

/**
 * MOXXY-42 regression: when the desk list is empty (the user removed the last
 * workspace), the app must show a "create a workspace" screen instead of a dead
 * chat. This test pins the component's contract — the button, the modal, and
 * the create flow.
 */

const emptyDesks = { desks: [], activeId: null };

beforeEach(() => {
  __setApiOverride({
    invoke: vi.fn(async (channel: string) => {
      if (channel === 'desks.list') return emptyDesks;
      if (channel === 'desks.pickFolder') return '/tmp/test-folder';
      if (channel === 'desks.create') return { id: 'new-desk', name: 'Test', cwd: '/tmp/test-folder', activeSessionId: 's1', sessions: [] };
      if (channel === 'desks.setActive') return undefined;
      return undefined;
    }),
    subscribe: () => () => undefined,
  } as unknown as MoxxyApi);
});

afterEach(() => __setApiOverride(null));

describe('NoWorkspaceScreen', () => {
  it('shows the "No workspace" heading and a New workspace button', () => {
    render(<NoWorkspaceScreen />);
    expect(screen.getByRole('heading', { name: 'No workspace' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'New workspace' })).toBeDefined();
  });

  it('opens the naming modal when New workspace is clicked', async () => {
    render(<NoWorkspaceScreen />);
    fireEvent.click(screen.getByRole('button', { name: 'New workspace' }));
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: 'New workspace' })).toBeDefined();
    });
  });

  it('creates the workspace and activates it on submit', async () => {
    const invoke = vi.fn(async (channel: string) => {
      if (channel === 'desks.list') return emptyDesks;
      if (channel === 'desks.pickFolder') return '/tmp/test-folder';
      if (channel === 'desks.create') return { id: 'new-desk', name: 'Test', cwd: '/tmp/test-folder', activeSessionId: 's1', sessions: [] };
      if (channel === 'desks.setActive') return undefined;
      return undefined;
    });
    __setApiOverride({ invoke, subscribe: () => () => undefined } as unknown as MoxxyApi);

    render(<NoWorkspaceScreen />);
    fireEvent.click(screen.getByRole('button', { name: 'New workspace' }));
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: 'New workspace' })).toBeDefined();
    });
    // Type a name and submit
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: 'My Workspace' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith('desks.create', { name: 'My Workspace', cwd: '/tmp/test-folder' });
      expect(invoke).toHaveBeenCalledWith('desks.setActive', { id: 'new-desk' });
    });
  });
});