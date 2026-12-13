import { useSyncExternalStore } from 'react';

/**
 * Which workspace's Shared work view is open. The palette and the sidebar ask
 * here, and one {@link SharedWorkViewHost} at the app root shows it.
 */
let deskId: string | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

export function openSharedWorkView(forDeskId: string): void {
  deskId = forDeskId;
  emit();
}

export function closeSharedWorkView(): void {
  if (deskId === null) return;
  deskId = null;
  emit();
}

/** The workspace the view is open for, or null when it is closed. */
export function sharedWorkViewDeskId(): string | null {
  return deskId;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useSharedWorkViewDeskId(): string | null {
  return useSyncExternalStore(subscribe, sharedWorkViewDeskId);
}
