/**
 * Whether a chat's tools run without asking, as this window knows it.
 *
 * The switch belongs to the conversation, whose log records it. The window
 * learns it from the log while the chat's process starts, from the process
 * once it is there, and from its pushes after that. A switch made here while
 * the process is away is kept, shown, and handed over before any message goes
 * out. The window never sends a setting nobody chose.
 */

import { useSyncExternalStore } from 'react';
import { createListenerSet } from './externalStore.js';
import { api } from './transport.js';

interface Entry {
  /** What the conversation said last; null until it said something. */
  readonly said: boolean | null;
  /** The person's switch that the conversation does not have yet. */
  readonly choice: boolean | null;
  /** The conversation that said it was replaced by a new one, which gets it too. */
  readonly carried: boolean;
}

const UNKNOWN: Entry = { said: null, choice: null, carried: false };
const entries = new Map<string, Entry>();
const listeners = createListenerSet();
const settling = new Map<string, Promise<boolean>>();

const entryOf = (workspaceId: string): Entry => entries.get(workspaceId) ?? UNKNOWN;
const stateOf = (workspaceId: string): boolean | null => {
  const { choice, said } = entryOf(workspaceId);
  return choice ?? said;
};

/** Always a new entry: a read that began before this one can tell it is out of date. */
function note(workspaceId: string, change: Partial<Entry>): void {
  entries.set(workspaceId, { ...entryOf(workspaceId), carried: false, ...change });
  listeners.emit();
}

/** The conversation says its switch. */
export function reportAutoApprove(workspaceId: string, enabled: boolean): void {
  note(workspaceId, { said: enabled });
}

/** The log says it, which counts only until the conversation itself does. */
export function learnAutoApprove(workspaceId: string, enabled: boolean): void {
  if (entryOf(workspaceId).said === null) note(workspaceId, { said: enabled });
}

/** The person switches it. Shown at once; false while the conversation does not have it. */
export function switchAutoApprove(workspaceId: string, enabled: boolean): Promise<boolean> {
  note(workspaceId, { choice: enabled });
  return handOver(workspaceId, enabled);
}

/** Whether the conversation still lacks a switch the person made. */
export function owesAutoApprove(workspaceId: string): boolean {
  return entryOf(workspaceId).choice !== null;
}

/**
 * The chat is about to start a new conversation (`/new`), which keeps a switch
 * the person turned on. One that is on by the agent's own setup is not theirs:
 * the new conversation takes it from its agent, and from no other one.
 */
export async function keepAutoApprove(workspaceId: string): Promise<void> {
  const info = await api().invoke('session.info', { workspaceId }).catch(() => null);
  const { choice } = entryOf(workspaceId);
  const theirs = choice ?? (info?.autoApprove === true && info.autoApproveFromAgent === false);
  if (theirs) note(workspaceId, { said: true, carried: true });
}

/**
 * Bring the window and a chat that is there to one state: a switch the person
 * made goes to the chat, else the window takes what the conversation says.
 * False when the chat did not get the switch: nothing may run in it until it did.
 */
export function settleAutoApprove(workspaceId: string): Promise<boolean> {
  const running = settling.get(workspaceId);
  if (running) return running;
  const settle = settleOnce(workspaceId).finally(() => settling.delete(workspaceId));
  settling.set(workspaceId, settle);
  return settle;
}

async function settleOnce(workspaceId: string): Promise<boolean> {
  const before = entryOf(workspaceId);
  const info = await api().invoke('session.info', { workspaceId }).catch(() => null);
  const { said, choice, carried } = entryOf(workspaceId);
  if (choice !== null) return handOver(workspaceId, choice);
  if (!info) return true;
  // A runner older than the shared switch does not say it, and starts with it off every time.
  const startsOff = info.autoApprove === undefined;
  if (said === true && (carried || startsOff)) return handOver(workspaceId, true);
  if (info.autoApprove !== undefined && entryOf(workspaceId) === before) reportAutoApprove(workspaceId, info.autoApprove);
  return true;
}

async function handOver(workspaceId: string, enabled: boolean): Promise<boolean> {
  try {
    await api().invoke('session.setAutoApprove', { workspaceId, enabled });
  } catch {
    return false;
  }
  const { choice } = entryOf(workspaceId);
  // Switched again meanwhile: that switch has its own way there.
  note(workspaceId, { said: enabled, choice: choice === enabled ? null : choice });
  return true;
}

/** True or false as the chat's tools run, null while the window cannot know. */
export function useAutoApprove(workspaceId: string | null): boolean | null {
  return useSyncExternalStore(listeners.subscribe, () => (workspaceId ? stateOf(workspaceId) : null));
}
