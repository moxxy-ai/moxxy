import { useCallback, useEffect, useRef, type RefObject } from 'react';
import type { VirtuosoHandle } from 'react-virtuoso';

/** Within this many pixels of the end the person is reading the newest text. */
const AT_END = 4;

/**
 * Keeps the newest text in view until the person scrolls up, and only then.
 *
 * Virtuoso's own follow stops as soon as the list grows by more than its
 * at-bottom slack in one go, which an agent's finished comment or a new step
 * easily does. So the person's intent is kept here instead: scrolling up
 * (the view moving up while nothing above it shrank) stops following;
 * reaching the end again, the jump-to-latest arrow or sending a message
 * starts it again.
 */
export function useStickToLatest(virtuosoRef: RefObject<VirtuosoHandle | null>) {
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

  const scrollerRef = useCallback(
    (el: HTMLElement | Window | null) => {
      element.current?.removeEventListener('scroll', onScroll);
      element.current = el instanceof HTMLElement ? el : null;
      if (!element.current) return;
      last.current = { top: element.current.scrollTop, height: element.current.scrollHeight };
      element.current.addEventListener('scroll', onScroll, { passive: true });
    },
    [onScroll],
  );
  useEffect(() => () => element.current?.removeEventListener('scroll', onScroll), [onScroll]);

  /** Call whenever the content may have grown: keeps the end in view while following. */
  const follow = useCallback(() => {
    if (sticky.current) virtuosoRef.current?.scrollToIndex({ index: 'LAST', align: 'end', behavior: 'auto' });
  }, [virtuosoRef]);

  /** Go to the newest text and follow it from here. */
  const stick = useCallback(() => {
    sticky.current = true;
    virtuosoRef.current?.scrollToIndex({ index: 'LAST', align: 'end', behavior: 'auto' });
  }, [virtuosoRef]);

  return { scrollerRef, follow, stick, isFollowing: () => sticky.current };
}
