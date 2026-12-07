/**
 * Module-level store for the "name the new session" modal.
 *
 * The hotkey `session.new` (⌘N) and the sidebar's "New session" button both
 * need to open the same naming modal. Since `useAppHotkeys` is a hook that
 * doesn't render UI, we use a module-level store that the app root can
 * subscribe to and render the modal from.
 */

import { useSyncExternalStore } from 'react';

interface SessionNameState {
  /** Desk id awaiting a session name; null when no modal is open. */
  readonly deskId: string | null;
}

let state: SessionNameState = { deskId: null };
const listeners = new Set<() => void>();

function emit(): void {
  for (const l of listeners) l();
}

export function openSessionNameModal(deskId: string): void {
  state = { deskId };
  emit();
}

export function closeSessionNameModal(): void {
  state = { deskId: null };
  emit();
}

export function useSessionNameModal(): SessionNameState {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => state,
  );
}

/** The current modal state, for tests that assert the modal opened. */
export function getSessionNameModalState(): SessionNameState {
  return state;
}