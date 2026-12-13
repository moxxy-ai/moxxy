/**
 * Shared work as the window knows it: the host keeps every work and tells the
 * window of each change (`sharedWork.changed`); this store holds the latest
 * copy of each so the card under a message and the workspace's Shared work
 * view show the same thing. Actions go to the host, which answers with the
 * work as it stands.
 */
import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import type { SharedWork } from '@moxxy/desktop-ipc-contract';
import { createListenerSet } from './externalStore.js';
import { api } from './transport.js';

const listeners = createListenerSet();
let works = new Map<string, SharedWork>();
let version = 0;
const lists = new Map<string, { readonly version: number; readonly list: ReadonlyArray<SharedWork> }>();

export const sharedWorkStore = {
  subscribe: listeners.subscribe,
  /** Keep a work, unless the copy held is newer. */
  put(work: SharedWork): void {
    const held = works.get(work.id);
    if (held && held.updatedAt > work.updatedAt) return;
    works = new Map(works).set(work.id, work);
    version += 1;
    listeners.emit();
  },
  putAll(list: ReadonlyArray<SharedWork>): void {
    for (const work of list) sharedWorkStore.put(work);
  },
  get(id: string): SharedWork | undefined {
    return works.get(id);
  },
  /** The works of one workspace, newest first; the same array until one changes. */
  list(deskId: string): ReadonlyArray<SharedWork> {
    const held = lists.get(deskId);
    if (held?.version === version) return held.list;
    const list = [...works.values()].filter((w) => w.deskId === deskId).sort((a, b) => b.createdAt - a.createdAt);
    lists.set(deskId, { version, list });
    return list;
  },
  /** Forget everything (tests). */
  reset(): void {
    works = new Map();
    version += 1;
    listeners.emit();
  },
};

/** Read works from the host and follow their changes while mounted. */
function useFollowSharedWork(deskId?: string): void {
  useEffect(() => {
    let cancelled = false;
    void api()
      .invoke('sharedWork.list', deskId ? { deskId } : undefined)
      .then((list) => {
        if (!cancelled) sharedWorkStore.putAll(list);
      })
      .catch(() => undefined);
    const off = api().subscribe('sharedWork.changed', ({ work }: { work: SharedWork }) => sharedWorkStore.put(work));
    return () => {
      cancelled = true;
      off();
    };
  }, [deskId]);
}

/** One work, by id; null until the host has told of it. */
export function useSharedWork(workId: string): SharedWork | null {
  useFollowSharedWork();
  return useSyncExternalStore(sharedWorkStore.subscribe, () => sharedWorkStore.get(workId) ?? null);
}

/** The works of one workspace, newest first. */
export function useSharedWorks(deskId: string): ReadonlyArray<SharedWork> {
  useFollowSharedWork(deskId);
  return useSyncExternalStore(sharedWorkStore.subscribe, () => sharedWorkStore.list(deskId));
}

export interface SharedWorkActions {
  readonly assign: (workId: string, stepId: string, chatId: string) => Promise<void>;
  readonly editStep: (workId: string, stepId: string, title: string) => Promise<void>;
  readonly revise: (workId: string, proposal: string) => Promise<void>;
  readonly execute: (workId: string, chatId: string) => Promise<void>;
  readonly retry: (workId: string, reviewed?: boolean) => Promise<void>;
  readonly stop: (workId: string) => Promise<void>;
}

/** What the person can do to a work from its card. Rejects with the host's reason. */
export function useSharedWorkActions(): SharedWorkActions {
  const assign = useCallback(async (workId: string, stepId: string, chatId: string) => {
    keep(await api().invoke('sharedWork.assign', { workId, stepId, chatId }));
  }, []);
  const editStep = useCallback(async (workId: string, stepId: string, title: string) => {
    keep(await api().invoke('sharedWork.editStep', { workId, stepId, title }));
  }, []);
  const retry = useCallback(async (workId: string, reviewed?: boolean) => {
    keep(await api().invoke('sharedWork.retry', { workId, ...(reviewed ? { reviewed } : {}) }));
  }, []);
  const stop = useCallback(async (workId: string) => {
    keep(await api().invoke('sharedWork.stop', { workId }));
  }, []);
  const revise = useCallback(async (workId: string, proposal: string) => {
    keep(await api().invoke('sharedWork.revise', { workId, proposal }));
  }, []);
  const execute = useCallback(async (workId: string, chatId: string) => {
    keep(await api().invoke('sharedWork.execute', { workId, chatId }));
  }, []);
  return useMemo(() => ({ assign, editStep, retry, stop, revise, execute }), [assign, editStep, retry, stop, revise, execute]);
}

function keep(work: SharedWork | undefined): void {
  if (work) sharedWorkStore.put(work);
}
