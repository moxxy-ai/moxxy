import { chatMessageOfCall, incomingChatMessage } from '@moxxy/chat-model';
import type { ChatSnapshot } from '@moxxy/client-core';
import { plainLine } from '@/lib/plain-line';
import { turnInFlight } from '@/lib/turn-in-flight';
import { depthLimit } from './chat-limit';
import { isReceipt } from './team-updates';
import { readReport } from './team-report';

interface Activity {
  readonly preview: string;
  readonly quiet: boolean;
}

/** Read the turn that just ran. Never infer activity from an older turn or a chat name. */
export function teamActivity(chat: ChatSnapshot): Activity | undefined {
  const { events, activeTurnId, error } = chat;
  if (error) return;
  const running = turnInFlight(chat);
  const recipients = new Set<string>();
  let answer = '';
  let paused = false;
  for (let index = events.length - 1; index >= 0; index--) {
    const event = events[index];
    if (!event) continue;
    if (event.type === 'error' || event.type === 'abort' || event.type === 'tool_call_denied') return;
    if (event.type === 'assistant_message' && event.stopReason === 'end_turn') answer = event.content;
    if (event.type === 'tool_result') {
      if (!event.ok) return;
      if (depthLimit(event.output)) paused = true;
      const sent = chatMessageOfCall({ outcome: event });
      if (sent) recipients.add(sent.chatName);
    }
    if (event.type !== 'user_prompt') continue;
    if (activeTurnId && event.turnId !== activeTurnId) return;
    if (paused) return { preview: 'Paused · Message not sent', quiet: false };
    const peer = incomingChatMessage(event);
    if (peer?.workId || (peer?.outcome && peer.outcome !== 'answered')) return;
    if (recipients.size) {
      const who = recipients.size === 1 ? '#' + [...recipients][0] : `${recipients.size} chats`;
      return { preview: `Sent to ${who}`, quiet: true };
    }
    if (!peer) return;
    if (running) {
      const verb = peer.role === 'request' ? 'Working for' : 'Reviewing reply from';
      return { preview: `${verb} #${peer.chatName}`, quiet: true };
    }
    const root = event.origin?.chat;
    const lead = root && events.some((item) => item.type === 'user_prompt' && !item.origin && item.turnId === root.conversationId);
    if (lead && root) {
      const late = isReceipt(answer) && peer.role === 'reply' && isReceipt(event.text);
      const title = reportTitle(events, root.conversationId, late ? index - 1 : events.length - 1);
      if (title) return { preview: 'Team response · ' + title, quiet: late };
    }
    if (peer.role === 'request') {
      const preview = answer ? `Replied to #${peer.chatName} · ${plainLine(answer)}` : `From #${peer.chatName}`;
      return { preview, quiet: true };
    }
    if (!lead || isReceipt(answer)) return { preview: `Reply from #${peer.chatName} · ${plainLine(event.text)}`, quiet: true };
    return;
  }
}

function reportTitle(events: ChatSnapshot['events'], conversationId: string, from: number): string | undefined {
  for (let i = from; i >= 0; i--) {
    const event = events[i];
    if (!event) continue;
    if (event.type === 'user_prompt') {
      const chat = event.origin?.chat;
      if (chat?.conversationId !== conversationId || !isReceipt(event.text)) return;
    }
    if (event.type !== 'assistant_message' || event.stopReason !== 'end_turn') continue;
    const report = readReport(event.content);
    if (report) return plainLine(report.introduction.split('\n', 1)[0] ?? '');
    if (!isReceipt(event.content)) return;
  }
}
