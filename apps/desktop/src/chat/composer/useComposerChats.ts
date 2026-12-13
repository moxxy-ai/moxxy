/**
 * The composer's # menu and its joined chats. `#` offers the other chats of
 * this chat's workspace; a pick goes into the draft and is remembered for the
 * message (`chatMentionsStore`, client-core), and "Join chats" adds one without
 * writing its name. Sending takes them with the message.
 */
import { useMemo, useState, type RefObject } from 'react';
import {
  chatMentionsStore,
  useChatMentions,
  useChatPicker,
  useDesks,
  type ChatMention,
  type ChatOption,
} from '@moxxy/client-core';
import { useWordMenuInDraft, type WordMenuInDraft } from './useWordMenuInDraft';

/** Another chat of the workspace that can be joined to the message. */
export interface JoinableChat {
  readonly id: string;
  readonly name: string;
  readonly model: string | null;
}

export interface ComposerChats extends WordMenuInDraft<ChatOption> {
  /** The other chats of this workspace. */
  readonly others: ReadonlyArray<JoinableChat>;
  readonly mentions: readonly ChatMention[];
  /** The chats joined to the message, shown as chips. */
  readonly joined: ReadonlyArray<ChatMention>;
  join(chatId: string): void;
  unjoin(chatId: string): void;
}

export function useComposerChats(
  workspaceId: string,
  draft: string,
  setDraft: (text: string) => void,
  textarea: RefObject<HTMLTextAreaElement | null>,
): ComposerChats {
  const { desks } = useDesks();
  const sessions = useMemo(
    () => desks.find((desk) => desk.sessions.some((s) => s.id === workspaceId))?.sessions ?? [],
    [desks, workspaceId],
  );
  const others = useMemo(
    () => sessions.filter((s) => s.id !== workspaceId).map((s) => ({ id: s.id, name: s.name, model: s.model ?? null })),
    [sessions, workspaceId],
  );
  const [caret, setCaret] = useState(0);
  const picker = useChatPicker(sessions, workspaceId, draft, caret);
  const menu = useWordMenuInDraft(picker, setDraft, setCaret, textarea, (option) =>
    chatMentionsStore.add(workspaceId, { sessionId: option.id, name: option.name, joined: false }),
  );
  const mentions = useChatMentions(workspaceId);
  const joined = useMemo(() => mentions.filter((m) => m.joined), [mentions]);
  return {
    ...menu,
    others,
    mentions,
    joined,
    join: (chatId) => {
      const chat = others.find((c) => c.id === chatId);
      if (chat) chatMentionsStore.add(workspaceId, { sessionId: chat.id, name: chat.name, joined: true });
    },
    unjoin: (chatId) => chatMentionsStore.remove(workspaceId, chatId),
  };
}
