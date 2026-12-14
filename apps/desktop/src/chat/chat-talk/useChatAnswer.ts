import { useMemo } from 'react';
import { replyGoesBackTo } from '@moxxy/chat-model';
import { useChatTalk } from './ChatTalkContext';

/** Separate the lead's update after sending from the answer that returns in a new turn. */
export function useChatAnswer(turnId: string | undefined) {
  const { events, exchange } = useChatTalk();
  return useMemo(() => {
    if (!turnId) return null;
    const preview = exchange.previews.get(turnId);
    if (preview?.role === 'request') return { preview };
    if (exchange.sentTurns.has(turnId)) return { update: true };
    if (preview) return null;
    // Shared work steps keep their destination label without quoting the step instructions.
    const destination = replyGoesBackTo(events, turnId);
    return destination ? { destination } : null;
  }, [events, exchange, turnId]);
}
