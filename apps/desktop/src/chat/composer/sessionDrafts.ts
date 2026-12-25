/**
 * What is in a chat's field and not sent yet: the words and the files. It
 * belongs to the chat, so it is still there when the field is drawn again or
 * the person comes back from another chat, and a file that was still being
 * saved when they left is there too. It lives as long as the window.
 */
import { useCallback, useSyncExternalStore, type Dispatch, type SetStateAction } from 'react';
import type { UnsentMessage } from '@moxxy/desktop-ipc-contract';
import type { ComposerAttachment } from './useComposerAttachments';

function keptPerSession<T extends { readonly length: number }>(empty: T) {
  const kept = new Map<string, T>();
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  const get = (workspaceId: string): T => kept.get(workspaceId) ?? empty;
  const set = (workspaceId: string, change: SetStateAction<T>): void => {
    const next = typeof change === 'function' ? change(get(workspaceId)) : change;
    if (next === get(workspaceId)) return;
    if (next.length > 0) kept.set(workspaceId, next);
    else kept.delete(workspaceId);
    for (const listener of listeners) listener();
  };
  const useKept = (workspaceId: string): readonly [T, Dispatch<SetStateAction<T>>] => {
    const value = useSyncExternalStore(subscribe, () => get(workspaceId));
    return [value, useCallback((change) => set(workspaceId, change), [workspaceId])];
  };
  return { get, set, useKept, sessions: (): string[] => [...kept.keys()] };
}

const text = keptPerSession<string>('');
export const getSessionDraft = text.get;
export const setSessionDraft = text.set;
export const useSessionDraft = text.useKept;

const files = keptPerSession<ReadonlyArray<ComposerAttachment>>([]);
export const setSessionFiles = files.set;
export const useSessionFiles = files.useKept;

/** What is in every chat's field now. */
export function unsentDrafts(): UnsentMessage[] {
  return [...new Set([...text.sessions(), ...files.sessions()])].map((workspaceId) => {
    const attachments = files.get(workspaceId);
    return { workspaceId, prompt: text.get(workspaceId), ...(attachments.length > 0 ? { attachments } : {}) };
  });
}
