import { useCallback, useImperativeHandle, useLayoutEffect, useRef, type ForwardedRef } from 'react';
import { useReducedMotion } from '../shell/useReducedMotion';
import { useVirtualizer } from '@tanstack/react-virtual';
import type { RenderNode } from '@moxxy/client-core';

/**
 * How many screens above the reader older history starts loading. A page
 * landing while a wheel gesture still carries the reader towards the top can
 * lose its position correction to that gesture in Chromium, so a page should
 * land screens before the reader gets there, not at the top itself.
 */
export const OLDER_HISTORY_SCREENS = 4;

export interface TranscriptNavigation {
  scrollToIndex(options: { index: number | 'LAST'; align: 'start' | 'end' | 'center'; behavior: 'auto' }): void;
}

export interface TranscriptWindowOptions {
  readonly nodes: readonly RenderNode[];
  readonly streaming: boolean;
  readonly rowKeys: readonly string[];
  readonly onNearStart: (near: boolean) => void;
  readonly onAtEnd: (atEnd: boolean) => void;
  readonly scrollerRef: (element: HTMLElement | null) => void;
}

export function useTranscriptViewport(
  { nodes, rowKeys, streaming, onNearStart, onAtEnd, scrollerRef }: TranscriptWindowOptions,
  hasTail: boolean,
  ref: ForwardedRef<TranscriptNavigation>,
) {
  const reducedMotion = useReducedMotion();
  const element = useRef<HTMLDivElement | null>(null);
  const attach = useCallback((el: HTMLDivElement | null) => {
    element.current = el;
    scrollerRef(el);
  }, [scrollerRef]);
  const getItemKey = useCallback((index: number) => rowKeys[index] ?? 'transcript:stream', [rowKeys]);
  const virtual = useVirtualizer<HTMLDivElement, HTMLDivElement>({
    count: nodes.length + (hasTail ? 1 : 0),
    getScrollElement: () => element.current,
    getItemKey,
    estimateSize: (i) => nodes[i]?.kind === 'work' ? 36 : 120,
    anchorTo: 'end',
    followOnAppend: streaming || reducedMotion ? 'auto' : 'smooth',
    scrollEndThreshold: 4,
    paddingStart: 4,
    paddingEnd: 12,
    overscan: 5,
    directDomUpdates: true,
    directDomUpdatesMode: 'position',
  });
  useLayoutEffect(() => {
    // Loading an attachment or its older prompt can resize an already measured
    // row. Preserve the reading position even during an upward wheel gesture.
    virtual.shouldAdjustScrollPositionOnItemSizeChange = (item, _delta, list) => {
      const offset = list.scrollOffset ?? 0;
      if (list.itemSizeCache.has(item.key)) return item.end <= offset;
      return item.start < offset;
    };
    return () => { virtual.shouldAdjustScrollPositionOnItemSizeChange = undefined; };
  }, [virtual]);
  useImperativeHandle(ref, () => ({
    scrollToIndex({ index, align }) {
      if (index === 'LAST') virtual.scrollToEnd();
      else virtual.scrollToIndex(index, { align });
    },
  }), [virtual]);
  useLayoutEffect(() => { virtual.scrollToEnd(); }, [virtual]);
  const edges = useCallback(() => {
    const el = element.current;
    if (!el || !el.clientHeight) return;
    onNearStart(el.scrollTop < el.clientHeight * OLDER_HISTORY_SCREENS);
    onAtEnd(el.scrollHeight - el.scrollTop - el.clientHeight < 80);
  }, [onNearStart, onAtEnd]);
  useLayoutEffect(() => {
    edges();
    const el = element.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(edges);
    observer.observe(el);
    return () => observer.disconnect();
  }, [edges]);
  useLayoutEffect(edges, [edges, nodes.length]);
  return { attach, virtual, edges };
}
