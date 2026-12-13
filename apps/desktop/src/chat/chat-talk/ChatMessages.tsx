import { chatMessageStatusText, incomingChatMessage, type ChatMessageStatus } from '@moxxy/chat-model';
import type { ChatMessageDisplay, MoxxyEvent } from '@moxxy/sdk';
import { ChatMessageBubble, type ChatMessageTone } from './ChatMessageBubble';
import { useChatMessageStatus } from './useChatMessageStatus';
import { useOpenChat } from './useOpenChat';

const TONE: Record<ChatMessageStatus['kind'], ChatMessageTone> = {
  unconfirmed: 'dim',
  sent: 'dim',
  queued: 'dim',
  reading: 'live',
  'needs-you': 'warn',
  answered: 'done',
  'no-answer': 'dim',
  unread: 'dim',
};

/** A message this chat's agent sent to another chat, with where it stands. */
export function OutgoingChatMessage({ message }: { readonly message: ChatMessageDisplay }): JSX.Element {
  const { status, end, failed } = useChatMessageStatus(message);
  const openChat = useOpenChat();
  return (
    <ChatMessageBubble
      direction="out"
      chatId={message.chatId}
      chatName={message.chatName}
      text={message.message}
      status={{ text: chatMessageStatusText(status), tone: TONE[status.kind] }}
      onEnd={end}
      endFailed={failed}
      onOpenChat={openChat}
    />
  );
}

/** A message another chat wrote to this one, or its answer to this chat's message. */
export function IncomingChatMessage({ event }: { readonly event: MoxxyEvent }): JSX.Element | null {
  const openChat = useOpenChat();
  const incoming = incomingChatMessage(event);
  if (!incoming || event.type !== 'user_prompt') return null;
  return (
    <ChatMessageBubble
      direction="in"
      answer={incoming.role === 'reply'}
      step={incoming.workId !== undefined}
      chatId={incoming.chatId}
      chatName={incoming.chatName}
      text={event.text}
      onOpenChat={openChat}
    />
  );
}
