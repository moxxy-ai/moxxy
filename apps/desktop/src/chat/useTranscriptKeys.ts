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
  readonly workKeys: ReadonlyMap<string, string>;
}

/**
 * A closed work row ends at a known message even before its prompt is loaded.
 * A live row has no such end yet. Carry its mounted key across completion so
 * the disclosure, focus and scroll position survive both kinds of update.
 */
function rowKeys(nodes: readonly RenderNode[], previous?: RowKeys): RowKeys {
  const workKeys = new Map<string, string>();
  const keys = nodes.map((node, index) => {
    if (node.kind !== 'work') return keyOfNode(node);
    const next = nodes[index + 1];
    const last = node.nodes.at(-1);
    const boundary = next ? 'before:' + keyOfNode(next) : last && 'through:' + lastStepId(last);
    const key = previous?.workKeys.get(node.id) ?? (boundary && previous?.workKeys.get(boundary))
      ?? (boundary ? 'work:' + boundary : node.id);
    workKeys.set(node.id, key);
    if (boundary) workKeys.set(boundary, key);
    return key;
  });
  return { nodes, keys, workKeys };
}

export function useTranscriptKeys(nodes: readonly RenderNode[], workspaceId?: string): readonly string[] {
  const [last, setLast] = useState(() => ({ workspaceId, rows: rowKeys(nodes) }));
  if (last.rows.nodes === nodes && last.workspaceId === workspaceId) return last.rows.keys;
  const rows = rowKeys(nodes, workspaceId === last.workspaceId ? last.rows : undefined);
  setLast({ workspaceId, rows });
  return rows.keys;
}
