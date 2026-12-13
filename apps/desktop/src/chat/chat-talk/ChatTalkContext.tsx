import { createContext, useContext, type ReactNode } from 'react';
import type { MoxxyEvent } from '@moxxy/sdk';

interface ChatTalk {
  /** The chat on screen. */
  readonly workspaceId: string | null;
  /** Its events: the answers to its messages, and the prompts its answers go back to. */
  readonly events: ReadonlyArray<MoxxyEvent>;
}

const NONE: ChatTalk = { workspaceId: null, events: [] };
const ChatTalkContext = createContext<ChatTalk>(NONE);

/** What the messages between chats in a transcript read about the chat on screen. */
export function ChatTalkProvider({
  workspaceId,
  events,
  children,
}: {
  readonly workspaceId: string | null;
  readonly events: ReadonlyArray<MoxxyEvent>;
  readonly children: ReactNode;
}): JSX.Element {
  return <ChatTalkContext.Provider value={{ workspaceId, events }}>{children}</ChatTalkContext.Provider>;
}

export function useChatTalk(): ChatTalk {
  return useContext(ChatTalkContext);
}
