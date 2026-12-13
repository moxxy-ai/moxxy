/**
 * The chats a message being written points to, per chat: picked from the #
 * menu (kept only while their `#name` is still in the text) or joined to the
 * message (kept until removed). Sending takes them with the message, so every
 * surface that sends through `useChat` sends them the same way.
 */
import { useSyncExternalStore } from 'react';
import type { MentionedChat } from '@moxxy/sdk';

export interface ChatMention extends MentionedChat {
  /** Joined to the message by the person, not written in it. */
  readonly joined: boolean;
}

const NONE: ReadonlyArray<ChatMention> = Object.freeze([]);
const byChat = new Map<string, ReadonlyArray<ChatMention>>();
const listeners = new Set<() => void>();

function set(workspaceId: string, next: ReadonlyArray<ChatMention>): void {
  if (next.length === 0) byChat.delete(workspaceId);
  else byChat.set(workspaceId, next);
  for (const listener of listeners) listener();
}

export const chatMentionsStore = {
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  get(workspaceId: string): ReadonlyArray<ChatMention> {
    return byChat.get(workspaceId) ?? NONE;
  },
  /** Point to a chat; joining one already picked keeps it joined. */
  add(workspaceId: string, mention: ChatMention): void {
    const current = this.get(workspaceId);
    const had = current.find((m) => m.sessionId === mention.sessionId);
    if (!had) {
      set(workspaceId, [...current, mention]);
      return;
    }
    const kept = { ...mention, joined: mention.joined || had.joined };
    set(workspaceId, current.map((m) => (m === had ? kept : m)));
  },
  remove(workspaceId: string, sessionId: string): void {
    set(workspaceId, this.get(workspaceId).filter((m) => m.sessionId !== sessionId));
  },
  /** The chats `prompt` points to, in the order they were picked; the chat's list is then empty. */
  take(workspaceId: string, prompt: string): MentionedChat[] {
    const selected = this.get(workspaceId);
    const present = new Set(chatMentionRanges(prompt, selected).map(({ chat }) => chat.sessionId));
    const chats = selected
      .filter((m) => m.joined || present.has(m.sessionId))
      .map(({ sessionId, name }) => ({ sessionId, name }));
    set(workspaceId, NONE);
    return chats;
  },
};

/** Match only picked chats. A longer name owns its whole span, including spaces. */
export function chatMentionRanges(text: string, chats: readonly MentionedChat[]) {
  const ranges: { start: number; end: number; chat: MentionedChat }[] = [];
  if (!chats.length || !text.includes('#')) return ranges;
  const candidates = [...chats].sort((a, b) => b.name.length - a.name.length);
  const used = new Set<string>();
  let end = 0;
  for (const match of text.matchAll(/(?:^|(?<=[\s(]))#/gu)) {
    const start = match.index;
    if (start < end) continue;
    const first = candidates.find(({ name }) => text.startsWith(name, start + 1)
      && !/^[\p{L}\p{N}_-]/u.test(text.slice(start + 1 + name.length)));
    if (!first) continue;
    const chat = candidates.find((c) => c.name === first.name && !used.has(c.sessionId)) ?? first;
    used.add(chat.sessionId);
    end = start + 1 + chat.name.length;
    ranges.push({ start, end, chat });
  }
  return ranges;
}

export function useChatMentions(workspaceId: string): ReadonlyArray<ChatMention> {
  return useSyncExternalStore(chatMentionsStore.subscribe, () => chatMentionsStore.get(workspaceId));
}
