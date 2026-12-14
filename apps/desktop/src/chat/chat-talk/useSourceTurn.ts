import { useEffect, useSyncExternalStore, type RefObject } from 'react';
import type { RenderNode } from '@moxxy/client-core';
import type { TranscriptNavigation } from '../useTranscriptViewport';

let target: { chatId: string; turnId: string } | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Unlike a jump inside the visible chat, the request must survive mounting the other transcript. */
export function requestSourceTurn(chatId: string, turnId?: string): void {
  target = turnId ? { chatId, turnId } : null;
  for (const listener of listeners) listener();
}

export function useSourceTurn(
  chatId: string | undefined,
  nodes: readonly RenderNode[],
  navigation: RefObject<TranscriptNavigation | null>,
  hiddenTurns: ReadonlyMap<string, () => void>,
  older: { hasOlder?: boolean; loading: boolean; load?: () => void; cursor?: number | null },
) {
  const request = useSyncExternalStore(subscribe, () => target);
  const { hasOlder, loading, load, cursor } = older;
  useEffect(() => {
    if (!request || chatId !== request.chatId || loading || !nodes.length) return;
    const reveal = hiddenTurns.get(request.turnId);
    if (reveal) {
      reveal();
      return;
    }
    const index = nodes.findIndex((node) =>
      node.kind === 'block' && node.block.kind === 'event' && node.block.event.turnId === request.turnId,
    );
    if (index < 0 && hasOlder && load) {
      load();
      return;
    }
    const frame = requestAnimationFrame(() => {
      if (target !== request) return;
      if (index >= 0) navigation.current?.scrollToIndex({ index, align: 'center', behavior: 'auto' });
      requestSourceTurn(chatId);
    });
    return () => cancelAnimationFrame(frame);
  }, [chatId, request, nodes, hiddenTurns, navigation, loading, hasOlder, load, cursor]);
}
