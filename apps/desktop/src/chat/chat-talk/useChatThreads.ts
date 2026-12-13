import { useMemo, useState } from 'react';
import { chatMessageOfCall, incomingChatMessage } from '@moxxy/chat-model';
import { keyOfNode, type RenderNode } from '@moxxy/client-core';

interface Thread {
  readonly chatId: string;
  readonly name: string;
  readonly messages: RenderNode[];
}

/** Only fold the messages exchanged with a peer. Personal prompts and summaries stay in place. */
function threadsOf(nodes: readonly RenderNode[]): Thread[] {
  const threads: Thread[] = [];
  const replies = new Map<string, { chatId: string; chatName: string }>();
  let current: Thread | undefined;
  for (const node of nodes) {
    if (node.kind !== 'block') continue;
    const block = node.block;
    let peer: { chatId: string; chatName: string } | undefined;
    if (block.kind === 'tool-call') {
      peer = chatMessageOfCall(block) ?? undefined;
      if (!peer) current = undefined;
    } else if (block.kind === 'event') {
      const event = block.event;
      const incoming = incomingChatMessage(event);
      if (incoming && !incoming.workId) {
        peer = incoming;
        if (incoming.role === 'request') replies.set(event.turnId, incoming);
      } else if (event.type === 'assistant_message' && event.stopReason === 'end_turn') {
        peer = replies.get(event.turnId);
      } else if (event.type === 'user_prompt' && event.origin) {
        current = undefined;
      }
    }
    if (!peer) continue;
    if (current?.chatId !== peer.chatId) {
      current = { chatId: peer.chatId, name: peer.chatName, messages: [] };
      threads.push(current);
    }
    current.messages.push(node);
  }
  return threads;
}

export function useChatThreads(nodes: readonly RenderNode[]) {
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  return useMemo(() => {
    const headers = new Map<RenderNode, { label: string; expanded: boolean; toggle: () => void }>();
    const hidden = new Set<RenderNode>();
    for (const { messages, name } of threadsOf(nodes)) {
      const [first, ...rest] = messages;
      const last = messages.at(-1);
      if (!first || !last || messages.length < 4) continue;
      // A new message always opens the thread again.
      const id = keyOfNode(last);
      const expanded = !collapsed.has(id);
      if (!expanded) for (const node of rest) hidden.add(node);
      headers.set(first, {
        label: `Conversation with #${name} · ${messages.length} messages`,
        expanded,
        toggle: () => setCollapsed((prev) => {
          const next = new Set(prev);
          if (!next.delete(id)) next.add(id);
          return next;
        }),
      });
    }
    return { headers, nodes: hidden.size ? nodes.filter((node) => !hidden.has(node)) : nodes };
  }, [nodes, collapsed]);
}
