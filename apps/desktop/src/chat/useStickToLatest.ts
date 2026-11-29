import { useCallback, useEffect, useRef, type RefObject } from 'react';
import type { TranscriptNavigation } from './useTranscriptViewport';

/** Within this many pixels of the end the person is reading the newest text. */
const AT_END = 4;

/**
 * Keeps the newest text in view until the person scrolls up, and only then.
 */
export function useStickToLatest(navigationRef: RefObject<TranscriptNavigation | null>) {
  const sticky = useRef(true);
  const last = useRef({ top: 0, height: 0 });
  const element = useRef<HTMLElement | null>(null);

  const onScroll = useCallback(() => {
    const el = element.current;
    if (!el) return;
    const { scrollTop: top, scrollHeight: height, clientHeight } = el;
    if (height - top - clientHeight <= AT_END) sticky.current = true;
    else if (top < last.current.top - 1 && height >= last.current.height) sticky.current = false;
    last.current = { top, height };
  }, []);

  const onWheel = useCallback((event: WheelEvent) => {
    if (event.deltaY < 0) sticky.current = false;
  }, []);
  const detach = useCallback(() => {
    element.current?.removeEventListener('scroll', onScroll);
    element.current?.removeEventListener('wheel', onWheel);
  }, [onScroll, onWheel]);

  const scrollerRef = useCallback(
    (el: HTMLElement | Window | null) => {
      detach();
      element.current = el instanceof HTMLElement ? el : null;
      if (!element.current) return;
      last.current = { top: element.current.scrollTop, height: element.current.scrollHeight };
      sticky.current = true;
      element.current.addEventListener('scroll', onScroll, { passive: true });
      element.current.addEventListener('wheel', onWheel, { passive: true });
    },
    [detach, onScroll, onWheel],
  );
  useEffect(() => detach, [detach]);

  /** Call whenever the content may have grown: keeps the end in view while following. */
  const follow = useCallback(() => {
    if (sticky.current) navigationRef.current?.scrollToIndex({ index: 'LAST', align: 'end', behavior: 'auto' });
  }, [navigationRef]);

  /** Go to the newest text and follow it from here. */
  const stick = useCallback(() => {
    sticky.current = true;
    navigationRef.current?.scrollToIndex({ index: 'LAST', align: 'end', behavior: 'auto' });
  }, [navigationRef]);

  return { scrollerRef, follow, stick, isFollowing: () => sticky.current };
}
