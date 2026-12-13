import { useMemo } from 'react';
import { replyGoesBackTo } from '@moxxy/chat-model';
import { useChatTalk } from './ChatTalkContext';

/** The chat a final answer of this turn goes back to, when another chat's message started it. */
export function useReplyGoesBack(turnId: string | undefined): { readonly chatId: string; readonly chatName: string } | null {
  const { events } = useChatTalk();
  return useMemo(() => (turnId ? replyGoesBackTo(events, turnId) : null), [events, turnId]);
}
