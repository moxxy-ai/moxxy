import { useState, useSyncExternalStore } from 'react';
import { chatContextsStore, contextCandidates, useChatContexts, useChatContextSource } from '@moxxy/client-core';
import type { JoinableChat } from './useComposerChats';

let request: { recipient: string; source: string } | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function openChatContext(recipient: string, source: string | null): void {
  request = source ? { recipient, source } : null;
  for (const listener of listeners) listener();
}

export function useComposerContexts(workspaceId: string, chats: readonly JoinableChat[]) {
  const current = useSyncExternalStore(subscribe, () => request);
  const source = current?.recipient === workspaceId ? chats.find((c) => c.id === current.source) : undefined;
  const { messages, loading, failed } = useChatContextSource(workspaceId, source?.id ?? null);
  const parts = useChatContexts(workspaceId);
  const [filter, setFilter] = useState('');
  const choices = contextCandidates(messages, filter);
  const close = () => {
    setFilter('');
    openChatContext(workspaceId, null);
  };
  return {
    open: (id: string) => openChatContext(workspaceId, id),
    parts,
    remove: (index: number) => chatContextsStore.remove(workspaceId, index),
    picker: source ? {
      title: 'Context from #' + source.name,
      filter,
      setFilter,
      close,
      loading,
      notice: failed ? 'Could not read this chat.' : !choices.length ? 'No matching messages.' :
        parts.length >= 10 ? 'You can attach up to 10 messages.' : null,
      rows: choices.map(({ id, turnId, text, who }) => {
        const index = parts.findIndex((p) => p.sessionId === source.id && p.turnId === turnId && p.text === text);
        const selected = index >= 0;
        const tooLong = text.length > 20_000;
        return {
          id, text, selected,
          author: who === 'person' ? 'You' : '#' + source.name,
          label: (selected ? 'Remove: ' : 'Take: ') + text.slice(0, 100),
          disabled: tooLong || (!selected && parts.length >= 10),
          tooLong,
          toggle: () => {
            if (selected) chatContextsStore.remove(workspaceId, index);
            else chatContextsStore.add(workspaceId, { sessionId: source.id, name: source.name, text, turnId });
          },
        };
      }),
    } : null,
  };
}
