import { useState, useSyncExternalStore } from 'react';
import { chatContextsStore, contextCandidates, useChatContexts, useChatContextSource, type ContextCandidate } from '@moxxy/client-core';
import type { JoinableChat } from './useComposerChats';

let request: { recipient: string; source: string } | null = null;
const listeners = new Set<() => void>();
const MAX_QUOTES = 10;
const MAX_QUOTE_CHARS = 20_000;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function openChatContext(recipient: string, source: string | null): void {
  request = source ? { recipient, source } : null;
  for (const listener of listeners) listener();
}

// Textareas count CRLF as one character. The host checks the original quote verbatim.
function originalOffset(text: string, index: number): number {
  let offset = index;
  for (let from = 0; from < offset;) {
    const pair = text.indexOf('\r\n', from);
    if (pair < 0 || pair >= offset) break;
    offset += 1;
    from = pair + 2;
  }
  return offset;
}

export function useComposerContexts(workspaceId: string, chats: readonly JoinableChat[]) {
  const current = useSyncExternalStore(subscribe, () => request);
  const source = current?.recipient === workspaceId ? chats.find((c) => c.id === current.source) : undefined;
  const { messages, loading, failed } = useChatContextSource(workspaceId, source?.id ?? null);
  const parts = useChatContexts(workspaceId);
  const full = parts.length >= MAX_QUOTES;
  const [filter, setFilter] = useState('');
  const [selection, setSelection] = useState<{ message: ContextCandidate; text: string } | null>(null);
  const passage = selection && messages.includes(selection.message) ? selection : null;
  const choices = contextCandidates(messages, filter);
  const close = () => {
    setSelection(null);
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
      passage: passage ? {
        text: passage.message.text,
        select: (start: number, end: number) => {
          const { message } = passage;
          const { text } = message;
          setSelection({ message, text: text.slice(originalOffset(text, start), originalOffset(text, end)) });
        },
        disabled: !passage.text.trim() || passage.text.length > MAX_QUOTE_CHARS || full,
        notice: passage.text.length > MAX_QUOTE_CHARS ? 'Select up to 20,000 characters.' : 'Select the words you want to share.',
        back: () => setSelection(null),
        take: () => {
          chatContextsStore.add(workspaceId, {
            sessionId: source.id, name: source.name, text: passage.text, turnId: passage.message.turnId,
          });
          setSelection(null);
        },
      } : null,
      notice: failed ? 'Could not read this chat.' : !choices.length ? 'No matching messages.' :
        full ? 'You can attach up to 10 messages.' : null,
      rows: choices.map((message) => {
        const { id, turnId, text, who } = message;
        const index = parts.findIndex((p) => p.sessionId === source.id && p.turnId === turnId && p.text === text);
        const selected = index >= 0;
        const tooLong = text.length > MAX_QUOTE_CHARS;
        return {
          id, text, selected,
          author: who === 'person' ? 'You' : '#' + source.name,
          selectLabel: 'Select text: ' + text.slice(0, 100),
          select: full ? undefined : () => setSelection({ message, text: '' }),
          label: (selected ? 'Remove: ' : 'Take: ') + text.slice(0, 100),
          disabled: tooLong || (!selected && full),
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
