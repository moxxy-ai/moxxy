import { useState, useSyncExternalStore } from 'react';
import { askStore, chatStore, endChatExchange } from '@moxxy/client-core';
import { chatMessageStatus, type ChatMessageStatus } from '@moxxy/chat-model';
import type { ChatMessageDisplay } from '@moxxy/sdk';
import { useChatTalk } from './ChatTalkContext';

function subscribe(listener: () => void): () => void {
  const offChats = chatStore.subscribe(listener);
  const offAsks = askStore.subscribe(listener);
  return () => {
    offChats();
    offAsks();
  };
}

/**
 * Where a message this chat sent stands, kept current: the answer in this
 * chat, the other chat's queue, and what the other chat is doing now. The
 * stores tick on every streamed chunk, so the status is read as a string and
 * changes identity only when it changes.
 */
export function useChatMessageStatus(message: ChatMessageDisplay) {
  const { events, pending, workspaceId } = useChatTalk();
  const [failed, setFailed] = useState(false);
  const live = pending?.includes(message.messageId);
  const read = (): string => {
    const other = chatStore.getChat(message.chatId);
    const status = chatMessageStatus(message, events, {
      events: other.events,
      activeTurnId: other.activeTurnId,
      queue: chatStore.getQueue(message.chatId),
      asking: askStore.getAll().some((ask) => ask.workspaceId === message.chatId),
    }, live);
    return JSON.stringify(status);
  };
  const status = JSON.parse(useSyncExternalStore(subscribe, read, read)) as ChatMessageStatus;
  const end = live && workspaceId ? () => {
    setFailed(false);
    void endChatExchange(workspaceId, message.messageId).catch(() => setFailed(true));
  } : undefined;
  return { status, end, failed: live && failed };
}
