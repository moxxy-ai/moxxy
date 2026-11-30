import { useState } from 'react';
import { keyOfNode, type RenderNode } from '@moxxy/client-core';

export function containsToolAnchor(node: RenderNode, eventId: string): boolean {
  if (node.kind === 'work') return node.nodes.some((step) => containsToolAnchor(step, eventId));
  if (node.kind === 'tool-group') return node.tools.some((tool) => tool.id === eventId);
  if (node.kind === 'thinking') return node.events.some((event) => event.id === eventId);
  return node.kind === 'block' && node.block.id === eventId;
}

function lastStepId(node: RenderNode): string {
  if (node.kind === 'tool-group') return node.tools.at(-1)?.id ?? node.id;
  if (node.kind === 'thinking') return node.events.at(-1)?.id ?? node.id;
  if (node.kind === 'block' && node.block.kind === 'live-tools') return node.block.calls.at(-1)?.id ?? node.block.id;
  return keyOfNode(node);
}

interface RowKeys {
  readonly nodes: readonly RenderNode[];
  readonly keys: readonly string[];
  readonly replies: ReadonlyMap<string, string>;
  readonly pendingReply?: string;
  readonly planKeys: ReadonlyMap<string, string>;
  readonly workKeys: ReadonlyMap<string, string>;
}

/**
 * A closed work row ends at a known message even before its prompt is loaded.
 * A live row has no such end yet. Carry its mounted key across completion so
 * the disclosure, focus and scroll position survive both kinds of update.
 */
function rowKeys(nodes: readonly RenderNode[], streamingReply: boolean, previous?: RowKeys): RowKeys {
  const workKeys = new Map<string, string>();
  const replies = new Map<string, string>();
  // A plan lives at its first update. Paging can reveal an earlier first
  // update, while a live append can change its last update.
  const planKeys = new Map<string, string>();
  for (const node of nodes) {
    if (node.kind !== 'block' || node.block.kind !== 'step-list') continue;
    const first = node.block.id;
    const last = node.block.calls.at(-1)?.id ?? first;
    const key = previous?.planKeys.get(first) ?? previous?.planKeys.get(last) ?? first;
    planKeys.set(first, key);
    planKeys.set(last, key);
  }
  const stableKey = (node: RenderNode) => planKeys.get(keyOfNode(node)) ?? keyOfNode(node);
  const keys = nodes.map((node, index) => {
    if (node.kind !== 'work') {
      const id = stableKey(node);
      const e = node.kind === 'block' && node.block.kind === 'event' ? node.block.event : undefined;
      if (e?.type !== 'assistant_message' || e.stopReason === 'tool_use') return id;
      const key = previous?.replies.get(id) ?? (index === nodes.length - 1 && !streamingReply ? previous?.pendingReply : undefined);
      if (!key) return id;
      replies.set(id, key);
      return key;
    }
    const next = nodes[index + 1];
    const last = node.nodes.at(-1);
    const boundary = next ? 'before:' + stableKey(next) : last && 'through:' + lastStepId(last);
    const key = previous?.workKeys.get(node.id) ?? (boundary && previous?.workKeys.get(boundary))
      ?? (boundary ? 'work:' + boundary : node.id);
    workKeys.set(node.id, key);
    if (boundary) workKeys.set(boundary, key);
    return key;
  });
  const pendingReply = streamingReply ? previous?.pendingReply ?? 'reply:after:' + (keys.at(-1) ?? 'start') : undefined;
  if (pendingReply) keys.push(pendingReply);
  return { nodes, keys, planKeys, workKeys, replies, pendingReply };
}

export function useTranscriptKeys(nodes: readonly RenderNode[], workspaceId?: string, streamingReply = false): readonly string[] {
  const [last, setLast] = useState(() => ({ workspaceId, streamingReply, rows: rowKeys(nodes, streamingReply) }));
  if (last.rows.nodes === nodes && last.workspaceId === workspaceId && streamingReply === last.streamingReply) return last.rows.keys;
  const rows = rowKeys(nodes, streamingReply, workspaceId === last.workspaceId ? last.rows : undefined);
  setLast({ workspaceId, streamingReply, rows });
  return rows.keys;
}
