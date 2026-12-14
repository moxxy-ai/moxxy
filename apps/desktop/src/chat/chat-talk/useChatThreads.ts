import { teamReports } from './team-report';
import type { ThreadHeader } from './ChatThreadHeader';
import { eventOf, teamUpdates, type Peer } from './team-updates';
import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { TranscriptNavigation } from '../useTranscriptViewport';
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

export function useChatThreads(
  nodes: readonly RenderNode[],
  outcomes: ReadonlyMap<string, unknown>,
  searching: boolean,
  navigation: RefObject<TranscriptNavigation | null>,
) {
  const opening = useRef<string | null>(null);
  const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set());
  const view = useMemo(() => {
    const headers = new Map<RenderNode, ThreadHeader>();
    const hidden = new Set<RenderNode>();
    const grouped = new Set<RenderNode>();
    const hiddenTurns = new Map<string, () => void>();
    function group(messages: RenderNode[], label: string, peers?: readonly Peer[], duration?: string) {
      const first = messages[0];
      const last = messages.at(-1);
      if (!first || !last) return;
      const id = peers ? 'team:' + keyOfNode(first) : 'chat:' + keyOfNode(last);
      const toggle = () => setToggled((prev) => {
        const next = new Set(prev);
        if (!next.delete(id)) next.add(id);
        return next;
      });
      const expanded = peers ? toggled.has(id) : !toggled.has(id);
      for (const node of messages) {
        grouped.add(node);
        if (expanded) continue;
        if (node !== first) hidden.add(node);
        const event = eventOf(node);
        if (event) hiddenTurns.set(event.turnId, toggle);
      }
      headers.set(first, {
        label,
        expanded,
        ...(peers ? { peers } : {}),
        ...(duration ? { duration } : {}),
        toggle: () => {
          if (!expanded) opening.current = keyOfNode(first);
          toggle();
        },
      });
    }
    const { reports, groups } = teamReports(nodes, outcomes);
    if (searching) return { headers, hiddenTurns, nodes, reports: new Map<RenderNode, never>() };
    for (const { members, label, peers, duration } of groups) group(members, label, peers, duration);
    for (const { members, label, peers } of teamUpdates(nodes)) {
      if (!members.some((node) => grouped.has(node))) group(members, label, peers);
    }
    for (const { messages, name } of threadsOf(nodes)) {
      if (messages.length >= 4 && !messages.some((node) => grouped.has(node))) {
        group(messages, `Conversation with #${name} · ${messages.length} messages`);
      }
    }
    return { headers, hiddenTurns, reports, nodes: hidden.size ? nodes.filter((node) => !hidden.has(node)) : nodes };
  }, [nodes, outcomes, searching, toggled]);
  // Revealing past messages is a navigation, not an incoming turn to follow.
  useLayoutEffect(() => {
    const key = opening.current;
    if (!key) return undefined;
    opening.current = null;
    const index = view.nodes.findIndex((node) => keyOfNode(node) === key);
    if (index < 0) return undefined;
    const frame = requestAnimationFrame(() => navigation.current?.scrollToIndex({ index, align: 'start', behavior: 'auto' }));
    return () => cancelAnimationFrame(frame);
  }, [navigation, view.nodes]);
  return view;
}
