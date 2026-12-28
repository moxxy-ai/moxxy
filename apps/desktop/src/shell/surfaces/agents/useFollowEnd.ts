import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react';

/** Within this many pixels of the end the person is reading the newest lines. */
const AT_END = 4;

/** Keeps the end of a growing text in view, until the person scrolls up from it. */
export function useFollowEnd<T extends HTMLElement>(text: string): { readonly ref: RefObject<T>; readonly onScroll: () => void } {
  const ref = useRef<T>(null);
  const following = useRef(true);
  const onScroll = useCallback(() => {
    const el = ref.current;
    if (el) following.current = el.scrollHeight - el.scrollTop - el.clientHeight <= AT_END;
  }, []);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && following.current) el.scrollTop = el.scrollHeight;
  }, [text]);
  return { ref, onScroll };
}
