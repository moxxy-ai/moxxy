import { chatMentionsStore, composerDraftStore, deskForWorkspace, useDesks } from '@moxxy/client-core';
import { useChatTalk } from './ChatTalkContext';
import type { PausedMessage } from './chat-limit';

export function usePausedMessage({ recipient, text }: PausedMessage) {
  const { workspaceId } = useChatTalk();
  const { desks } = useDesks();
  const desk = deskForWorkspace(desks, workspaceId);
  const others = desk?.sessions.filter((chat) => chat.id !== workspaceId) ?? [];
  const named = others.filter((chat) => chat.name.trim().toLowerCase() === recipient.toLowerCase());
  const target = others.find((chat) => chat.id === recipient) ?? (named.length === 1 ? named[0] : undefined);
  if (!workspaceId || !target || recipient === workspaceId) return null;
  return {
    name: target.name,
    prepare: () => {
      chatMentionsStore.add(workspaceId, { sessionId: target.id, name: target.name, joined: false });
      composerDraftStore.prefill(workspaceId, `#${target.name} ${text}`);
    },
  };
}
