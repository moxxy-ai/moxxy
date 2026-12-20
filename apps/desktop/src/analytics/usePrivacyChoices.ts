import { useState, useSyncExternalStore } from 'react';
import { api } from '@moxxy/client-core';
import type { PrivacyChange, PrivacyChoices, PrivacyNoticeAnswer } from '@moxxy/desktop-ipc-contract';

/**
 * The person's analytics choices, as the main process stored them. One
 * module-level store, so Settings → Analytics, the onboarding step and the notice read one
 * value. The host applies the rules between the switches, so every change
 * shows what it answered rather than what was asked.
 */

let choices: PrivacyChoices | null = null;
let loaded = false;
/** Bumped on every change so a slower initial read cannot undo it. */
let revision = 0;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function store(next: PrivacyChoices): void {
  choices = next;
  emit();
}

function loadOnce(): void {
  if (loaded) return;
  loaded = true;
  const readAt = revision;
  void api()
    .invoke('privacy.read')
    .then((read) => {
      if (readAt === revision) store(read);
    })
    .catch(() => undefined);
}

function subscribe(listener: () => void): () => void {
  loadOnce();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function changeWith(call: () => Promise<PrivacyChoices>): void {
  revision += 1;
  void call()
    .then(store)
    .catch(() => undefined);
}

export function changePrivacy(change: PrivacyChange): void {
  changeWith(() => api().invoke('privacy.update', change));
}

const off = { basicAnalytics: false, featureUsage: false, errorDiagnostics: false };

export function useNotice(onDone?: () => void) {
  const [values, set] = useState(off);
  function save(answer: PrivacyNoticeAnswer) {
    changeWith(() => api().invoke('privacy.answerNotice', answer));
    onDone?.();
  }
  return {
    values,
    change: (key: keyof typeof off, on: boolean) => set((current) => ({
      ...current, [key]: on, ...(key === 'basicAnalytics' && !on ? { featureUsage: false } : {}),
    })),
    onEnable: () => save(values),
    onDecline: () => save(off),
  };
}

/** The stored choices; null until the host answered the first read. */
export function usePrivacyChoices(): PrivacyChoices | null {
  return useSyncExternalStore(subscribe, () => choices);
}

/** Test hook: reset the store between cases. */
export function __resetPrivacyChoicesForTests(): void {
  choices = null;
  loaded = false;
  revision = 0;
  listeners.clear();
}
