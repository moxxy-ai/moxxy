import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { __resetDesksStoreForTests, __setApiOverride, chatMentionsStore, desksStore } from '@moxxy/client-core';
import { newSessionPromptDeskId, closeNewSessionPrompt } from '../workspace-sidebar/new-session-prompt';
import { closeSharedWorkView, sharedWorkViewDeskId } from '../shared-work/shared-work-view';
import type { MoxxyApi } from '@moxxy/desktop-ipc-contract';
import '../../apps/builtins';
import { ShellNavProvider, type ShellNav } from './ShellNav';
import { usePalettePlaces } from './usePalettePlaces';

/**
 * The main process behind IPC is stood in for (it owns the channel catalog);
 * the navigation is the shell's own object, with its functions recorded.
 */

function nav(over: Partial<ShellNav> = {}): ShellNav {
  return {
    view: 'chat',
    go: vi.fn(),
    open: vi.fn(),
    isDisabled: () => false,
    disabledReason: 'loading',
    showShortcuts: vi.fn(),
    openPalette: vi.fn(),
    ...over,
  };
}

const within = (value: ShellNav) =>
  function Shell({ children }: { readonly children: ReactNode }): JSX.Element {
    return <ShellNavProvider value={value}>{children}</ShellNavProvider>;
  };

let calls: Array<[string, unknown]> = [];
const session = (id: string, name: string) => ({ id, name, createdAt: 1 });
const DESKS = {
  activeId: 'd-1',
  desks: [
    { id: 'd-1', name: 'Project', cwd: '/p', color: '#888', createdAt: 1, activeSessionId: 'w-a', sessions: [session('w-a', 'Release planning'), session('w-b', 'Test review')] },
    { id: 'd-2', name: 'Other', cwd: '/o', color: '#888', createdAt: 1, activeSessionId: 'w-x', sessions: [session('w-x', 'Elsewhere')] },
  ],
};

beforeEach(() => {
  calls = [];
  __setApiOverride({
    invoke: vi.fn(async (command: string, args: unknown) => {
      calls.push([command, args]);
      if (command === 'desks.list') return DESKS;
      return command === 'channels.list'
        ? [{ descriptor: { id: 'telegram', name: 'Telegram', description: '', configFields: [] }, status: { id: 'telegram', running: false } }]
        : null;
    }),
    subscribe: () => () => undefined,
  } as unknown as MoxxyApi);
});
afterEach(() => {
  closeNewSessionPrompt();
  __resetDesksStoreForTests();
  __setApiOverride(null);
});

describe('usePalettePlaces', () => {
  it('offers every place, each settings option, each channel and each app', async () => {
    const { result } = renderHook(() => usePalettePlaces(), { wrapper: within(nav()) });
    const labels = (): string[] => result.current.places.map((place) => place.label);

    expect(labels()).toEqual(expect.arrayContaining(['Workspaces', 'Providers', 'GPT-Live', 'Webhooks', 'Document anonymizer']));
    await waitFor(() => expect(labels()).toContain('Telegram'));
  });

  it('still finds Workspaces by its old name, Runs', () => {
    const { result } = renderHook(() => usePalettePlaces(), { wrapper: within(nav()) });
    const workspaces = result.current.places.find((place) => place.label === 'Workspaces');

    expect(workspaces?.keywords).toContain('runs');
  });

  it('opens the place that was picked, section and all', () => {
    const shell = nav();
    const { result } = renderHook(() => usePalettePlaces(), { wrapper: within(shell) });
    const voice = result.current.places.find((place) => place.label === 'GPT-Live');

    expect(voice).toBeDefined();
    if (voice) result.current.onPlace?.(voice);

    expect(shell.open).toHaveBeenCalledWith({ destination: 'settings', section: 'voice' });
  });

  it('locks what is inside a view the session keeps out of reach', () => {
    const shell = nav({ isDisabled: (id) => id === 'automations' });
    const { result } = renderHook(() => usePalettePlaces(), { wrapper: within(shell) });
    const disabled = (label: string): boolean | undefined =>
      result.current.places.find((place) => place.label === label)?.disabled;

    expect(disabled('Webhooks')).toBe(true);
    expect(disabled('Automations')).toBe(true);
    expect(disabled('Providers')).toBe(false);
  });

  it('writes the shortcut beside the place it goes to', () => {
    const { result } = renderHook(() => usePalettePlaces(), { wrapper: within(nav()) });

    expect(result.current.places.find((place) => place.label === 'Settings')?.hint).toBeTruthy();
    expect(result.current.places.find((place) => place.label === 'Providers')?.hint).toBeUndefined();
  });

  it('offers nothing outside the shell', () => {
    const { result } = renderHook(() => usePalettePlaces());

    expect(result.current.places).toEqual([]);
    expect(result.current.onPlace).toBeUndefined();
  });
});

describe('usePalettePlaces, the chats of the workspace', () => {
  it('goes to another chat of this workspace by its name, and starts a new session', async () => {
    const shell = nav();
    const { result } = renderHook(() => usePalettePlaces(), { wrapper: within(shell) });
    await act(async () => {
      await desksStore.refresh();
    });
    const labels = result.current.places.map((place) => place.label);
    expect(labels).toEqual(expect.arrayContaining(['#Test review', 'New session']));
    expect(labels).not.toContain('#Release planning');
    expect(labels).not.toContain('#Elsewhere');

    const join = result.current.places.find((place) => place.label === 'Join #Test review');
    if (join) act(() => result.current.onPlace?.(join));
    expect(chatMentionsStore.take('w-a', '')).toEqual([{ sessionId: 'w-b', name: 'Test review' }]);
    expect(labels).not.toContain('Use context from #Test review');
    expect(labels).not.toContain('Use context from #Elsewhere');

    const chat = result.current.places.find((place) => place.label === '#Test review');
    await act(async () => {
      if (chat) result.current.onPlace?.(chat);
    });
    expect(shell.open).toHaveBeenCalledWith({ destination: 'chat' });
    expect(calls).toContainEqual(['sessions.setActive', { id: 'w-b' }]);

    const fresh = result.current.places.find((place) => place.label === 'New session');
    act(() => {
      if (fresh) result.current.onPlace?.(fresh);
    });
    expect(newSessionPromptDeskId()).toBe('d-1');

    const shared = result.current.places.find((place) => place.label === 'Shared work');
    act(() => {
      if (shared) result.current.onPlace?.(shared);
    });
    expect(sharedWorkViewDeskId()).toBe('d-1');
    closeSharedWorkView();
  });
});
