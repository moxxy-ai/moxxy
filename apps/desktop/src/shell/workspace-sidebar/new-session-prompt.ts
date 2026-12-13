import { useSyncExternalStore } from 'react';

/**
 * Which workspace is waiting for a new session's name. The sidebar's button,
 * ⌘N and the palette all ask here, and one {@link NewSessionPromptHost} at the
 * app root answers, so every way in shows the same dialog.
 */
let deskId: string | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

/** Opens the naming dialog for a new session in `forDeskId`. */
export function promptNewSession(forDeskId: string): void {
  deskId = forDeskId;
  emit();
}

export function closeNewSessionPrompt(): void {
  if (deskId === null) return;
  deskId = null;
  emit();
}

/** The workspace the dialog is open for, or null when it is closed. */
export function newSessionPromptDeskId(): string | null {
  return deskId;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useNewSessionPromptDeskId(): string | null {
  return useSyncExternalStore(subscribe, newSessionPromptDeskId);
}
