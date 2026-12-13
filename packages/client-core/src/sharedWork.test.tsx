/**
 * Shared work in the window: read from the host once, then kept current by
 * `sharedWork.changed`; the card's actions go to the host and show its answer.
 * The IPC boundary is the one stand-in.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { MoxxyApi, SharedWork } from '@moxxy/desktop-ipc-contract';
import { __setApiOverride } from './transport.js';
import { sharedWorkStore, useSharedWork, useSharedWorkActions, useSharedWorks } from './sharedWork.js';

afterEach(() => {
  __setApiOverride(null);
  sharedWorkStore.reset();
});

function work(over: Partial<SharedWork> = {}): SharedWork {
  return {
    id: 'w1',
    deskId: 'd1',
    lead: { chatId: 'lead', chatName: 'Release planning' },
    title: 'Release',
    status: 'running',
    steps: [],
    contexts: [],
    reported: false,
    createdAt: 1,
    updatedAt: 1,
    ...over,
  };
}

function install(invoke: (cmd: string, args?: unknown) => Promise<unknown>) {
  let changed: ((payload: { work: SharedWork }) => void) | null = null;
  __setApiOverride({
    invoke: invoke as MoxxyApi['invoke'],
    subscribe: ((channel: string, h: (payload: { work: SharedWork }) => void) => {
      if (channel === 'sharedWork.changed') changed = h;
      return () => undefined;
    }) as never,
  } as MoxxyApi);
  return { emit: (w: SharedWork) => changed?.({ work: w }) };
}

describe('shared work in the window', () => {
  it('reads a workspace’s works from the host and follows their changes', async () => {
    const invoke = vi.fn(async (cmd: string) => (cmd === 'sharedWork.list' ? [work()] : undefined));
    const { emit } = install(invoke);
    const { result } = renderHook(() => useSharedWorks('d1'));
    await waitFor(() => expect(result.current.map((w) => w.title)).toEqual(['Release']));
    expect(invoke).toHaveBeenCalledWith('sharedWork.list', { deskId: 'd1' });

    act(() => emit(work({ status: 'done', updatedAt: 2 })));
    expect(result.current[0]?.status).toBe('done');
    act(() => emit(work({ id: 'w2', deskId: 'other' })));
    expect(result.current).toHaveLength(1);
  });

  it('finds one work by id, loading the list when it is not known yet', async () => {
    install(async (cmd) => (cmd === 'sharedWork.list' ? [work()] : undefined));
    const { result } = renderHook(() => useSharedWork('w1'));
    await waitFor(() => expect(result.current?.title).toBe('Release'));
  });

  it('sends the card’s actions to the host and shows what it answers', async () => {
    const invoke = vi.fn(async (cmd: string) => (cmd === 'sharedWork.stop' ? work({ status: 'stopped' }) : undefined));
    install(invoke);
    const { result } = renderHook(() => useSharedWorkActions());
    await act(async () => {
      await result.current.stop('w1');
    });
    expect(invoke).toHaveBeenCalledWith('sharedWork.stop', { workId: 'w1' });
    expect(sharedWorkStore.get('w1')?.status).toBe('stopped');

    await act(async () => {
      await result.current.assign('w1', 's1', 'c1');
      await result.current.editStep('w1', 's1', 'Run it');
      await result.current.retry('w1');
    });
    expect(invoke).toHaveBeenCalledWith('sharedWork.assign', { workId: 'w1', stepId: 's1', chatId: 'c1' });
    expect(invoke).toHaveBeenCalledWith('sharedWork.editStep', { workId: 'w1', stepId: 's1', title: 'Run it' });
    expect(invoke).toHaveBeenCalledWith('sharedWork.retry', { workId: 'w1' });
  });

  it('keeps the newer state when an older one arrives late', () => {
    sharedWorkStore.put(work({ status: 'done', updatedAt: 5 }));
    sharedWorkStore.put(work({ status: 'running', updatedAt: 3 }));
    expect(sharedWorkStore.get('w1')?.status).toBe('done');
  });
});
