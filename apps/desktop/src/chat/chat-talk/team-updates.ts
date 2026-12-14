import { chatMessageOfCall, incomingChatMessage } from '@moxxy/chat-model';
import type { RenderNode } from '@moxxy/client-core';
import type { AssistantMessageEvent } from '@moxxy/sdk';

export interface Peer {
  readonly chatId: string;
  readonly chatName: string;
}

export interface ChatGroup {
  readonly members: RenderNode[];
  readonly peers: Peer[];
  readonly label: string;
  readonly duration?: string;
}

export function eventOf(node: RenderNode) {
  return node.kind === 'block' && node.block.kind === 'event' ? node.block.event : undefined;
}

interface Sent extends Peer {
  readonly batch: string;
  readonly node: RenderNode;
}

interface Reply {
  readonly conversationId: string;
  readonly answer: AssistantMessageEvent;
  readonly sent: Sent;
  readonly rows: RenderNode[];
}

/** Only simple, successfully answered exchanges can be receipts. Keep steps and failures visible. */
function receipt(rows: RenderNode[], batches: Map<string, Sent>): Reply | undefined {
  const [first, last] = rows;
  if (rows.length !== 2 || !first || !last) return;
  const prompt = eventOf(first);
  const answer = eventOf(last);
  if (prompt?.type !== 'user_prompt' || answer?.type !== 'assistant_message'
    || answer.turnId !== prompt.turnId || answer.stopReason !== 'end_turn') return;
  const incoming = incomingChatMessage(prompt);
  if (incoming?.role !== 'reply' || incoming.outcome !== 'answered' || incoming.workId) return;
  const sent = batches.get(incoming.messageId);
  if (!sent || sent.chatId !== incoming.chatId || prompt.origin?.kind !== 'chat') return;
  if (prompt.text.length > 200 || /[\n?!]/.test(prompt.text) || !isReceipt(answer.content)) return;
  if (!/(?:\bwaiting for\b|\bawaiting\b|\bczekam na\b)/iu.test(prompt.text)) return;
  const chat = prompt.origin.chat;
  if (!chat) return;
  return { conversationId: chat.conversationId, answer, sent, rows };
}

/** A repeated acknowledgement to parallel replies is one expandable row, never a discarded event. */
export function teamUpdates(nodes: readonly RenderNode[]): ChatGroup[] {
  const batches = new Map<string, Sent>();
  const groups: ChatGroup[] = [];
  let batch: Reply[] = [];
  let rows: RenderNode[] = [];
  function flush() {
    const peers = new Map(batch.map(({ sent }) => [sent.chatId, sent]));
    if (peers.size > 1) {
      const members = [...batch.map((item) => item.sent.node), ...batch.flatMap((item) => item.rows)];
      groups.push({ members, label: `${batch.length} updates`, peers: [...peers.values()] });
    }
    batch = [];
  }
  function finish() {
    const next = receipt(rows, batches);
    const prev = batch[0];
    if (!next || prev && (
      next.conversationId !== prev.conversationId ||
      next.sent.batch !== prev.sent.batch ||
      next.answer.content !== prev.answer.content
    )) flush();
    if (next) batch.push(next);
    rows = [];
  }
  for (const node of nodes) {
    const event = eventOf(node);
    if (event?.type === 'user_prompt') {
      finish();
      if (!event.origin?.chat) batches.clear();
    }
    if (node.kind === 'block' && node.block.kind === 'tool-call') {
      const sent = chatMessageOfCall(node.block);
      if (sent) batches.set(sent.messageId, { ...sent, node, batch: node.block.request.turnId });
    }
    rows.push(node);
  }
  finish();
  flush();
  return groups;
}

/** A follow-up question or new work stays below the report. */
export function isReceipt(text: string): boolean {
  if (text.length > 160 || /[?!\n]|\b(but|except|blocked|failed|error|ale|jednak|problem|brakuje|błąd)\b/iu.test(text)) return false;
  return /^(thanks?\b|thank you\b|sent\b|received\b|done\b|dzięki\b|dziękuję|wysła[łl]|przekaza[łl]|potwierdzam\b)/iu.test(text);
}
