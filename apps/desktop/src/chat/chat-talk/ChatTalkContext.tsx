import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { chatExchangeIndex, type ChatExchangeIndex } from '@moxxy/chat-model';
import type { MoxxyEvent } from '@moxxy/sdk';
import { useChatExchanges } from '@moxxy/client-core';

interface ChatTalk {
  /** The chat on screen. */
  readonly workspaceId: string | null;
  /** Its events: the answers to its messages, and the prompts its answers go back to. */
  readonly events: ReadonlyArray<MoxxyEvent>;
  readonly name: string;
  readonly exchange: ChatExchangeIndex;
  readonly pending: readonly string[] | undefined;
}

const NONE: ChatTalk = { workspaceId: null, name: 'This chat', events: [], exchange: chatExchangeIndex([]), pending: undefined };
const ChatTalkContext = createContext<ChatTalk>(NONE);

/** What the messages between chats in a transcript read about the chat on screen. */
export function ChatTalkProvider({
  workspaceId,
  name = 'This chat',
  events,
  children,
}: {
  readonly workspaceId: string | null;
  readonly events: ReadonlyArray<MoxxyEvent>;
  readonly name?: string | undefined;
  readonly children: ReactNode;
}): JSX.Element {
  const pending = useChatExchanges(workspaceId);
  const exchange = useMemo(() => chatExchangeIndex(events), [events]);
  return <ChatTalkContext.Provider value={{ workspaceId, name, events, exchange, pending }}>{children}</ChatTalkContext.Provider>;
}

export function useChatTalk(): ChatTalk {
  return useContext(ChatTalkContext);
}
