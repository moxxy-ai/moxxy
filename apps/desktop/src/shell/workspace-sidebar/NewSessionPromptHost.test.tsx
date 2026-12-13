import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { __setApiOverride } from '@moxxy/client-core';
import type { MoxxyApi } from '@moxxy/desktop-ipc-contract';
import { NewSessionPromptHost } from './NewSessionPromptHost';
import { closeNewSessionPrompt, promptNewSession } from './new-session-prompt';

/** The Electron IPC bridge is the only double: the desks store, the prompt
 *  state and the modal are the real ones. */
const calls: Array<{ command: string; args: unknown }> = [];

beforeEach(() => {
  calls.length = 0;
  __setApiOverride({
    invoke: vi.fn(async (command: string, args: unknown) => {
      calls.push({ command, args });
      if (command === 'sessions.create') {
        const { name } = args as { name?: string };
        return { id: 'session-new', name: name ?? 'New session', createdAt: 3 };
      }
      if (command === 'desks.list') return { desks: [], activeId: null };
      return undefined;
    }),
    subscribe: () => () => undefined,
  } as unknown as MoxxyApi);
});

afterEach(() => {
  act(() => closeNewSessionPrompt());
  __setApiOverride(null);
});

const creates = (): unknown[] => calls.filter((c) => c.command === 'sessions.create').map((c) => c.args);

describe('NewSessionPromptHost', () => {
  it('shows nothing until a new session is asked for', () => {
    render(<NewSessionPromptHost />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('creates exactly one named session in the asked workspace and opens it', async () => {
    render(<NewSessionPromptHost />);
    act(() => promptNewSession('desk-1'));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: ' Test review ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    fireEvent.click(screen.queryByRole('button', { name: 'Create' }) ?? document.body);

    await waitFor(() => expect(calls.some((c) => c.command === 'sessions.setActive')).toBe(true));
    expect(creates()).toEqual([{ deskId: 'desk-1', name: 'Test review' }]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('creates nothing when cancelled or closed with Escape', () => {
    render(<NewSessionPromptHost />);
    act(() => promptNewSession('desk-1'));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    act(() => promptNewSession('desk-1'));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(creates()).toEqual([]);
  });
});
