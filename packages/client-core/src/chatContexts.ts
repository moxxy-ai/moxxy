/**
 * Context from another chat: parts of another chat of the workspace the person
 * takes into the message being written, quoted with the chat they came from.
 * The other chat's messages are read from its log, so it runs no turn. Sending
 * takes the parts with the message, the way `#` mentions go (chatMentions.ts).
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { ContextCandidate } from '@moxxy/desktop-ipc-contract';
export type { ContextCandidate } from '@moxxy/desktop-ipc-contract';
import type { ChatContext } from '@moxxy/sdk';
import { foldText } from './chatPicker.js';
import { api } from './transport.js';

const NONE: ReadonlyArray<ChatContext> = Object.freeze([]);
const byChat = new Map<string, ReadonlyArray<ChatContext>>();
const listeners = new Set<() => void>();

function set(workspaceId: string, next: ReadonlyArray<ChatContext>): void {
  if (next.length === 0) byChat.delete(workspaceId);
  else byChat.set(workspaceId, next);
  for (const listener of listeners) listener();
}

export const chatContextsStore = {
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  get(workspaceId: string): ReadonlyArray<ChatContext> {
    return byChat.get(workspaceId) ?? NONE;
  },
  /** Take a part into the message; the same part twice stays once. */
  add(workspaceId: string, part: ChatContext): void {
    const held = chatContextsStore.get(workspaceId);
    if (held.some((c) => c.sessionId === part.sessionId && c.turnId === part.turnId && c.text === part.text)) return;
    set(workspaceId, [...held, part]);
  },
  remove(workspaceId: string, index: number): void {
    set(
      workspaceId,
      chatContextsStore.get(workspaceId).filter((_, i) => i !== index),
    );
  },
  /** The parts to send with the message, forgotten once taken. */
  take(workspaceId: string): ReadonlyArray<ChatContext> {
    const held = chatContextsStore.get(workspaceId);
    if (held.length > 0) set(workspaceId, []);
    return held;
  },
};

export function useChatContexts(workspaceId: string): ReadonlyArray<ChatContext> {
  return useSyncExternalStore(chatContextsStore.subscribe, () => chatContextsStore.get(workspaceId));
}

export function contextCandidates(messages: readonly ContextCandidate[], filter: string): readonly ContextCandidate[] {
  const wanted = foldText(filter.trim());
  return wanted ? messages.filter((m) => foldText(m.text).includes(wanted)) : messages;
}

interface Source {
  readonly workspaceId: string;
  readonly sourceId: string;
  readonly messages: readonly ContextCandidate[];
  readonly failed: boolean;
}

/** Only the host can read and filter the other chat's log. */
export function useChatContextSource(workspaceId: string, sourceId: string | null) {
  const [state, setState] = useState<Source | null>(null);
  useEffect(() => {
    setState(null);
    if (!sourceId) return;
    let cancelled = false;
    void api().invoke('chat.context', { workspaceId, sourceId }).then(
      (messages) => {
        if (!cancelled) setState({ workspaceId, sourceId, messages, failed: false });
      },
      () => {
        if (!cancelled) setState({ workspaceId, sourceId, messages: [], failed: true });
      },
    );
    return () => { cancelled = true; };
  }, [workspaceId, sourceId]);
  const ready = state && state.workspaceId === workspaceId && state.sourceId === sourceId;
  return { messages: ready ? state.messages : [], loading: !!sourceId && !ready, failed: ready && state.failed };
}
