import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import type { ChatMediaImage } from '@moxxy/desktop-ipc-contract';
import { thumbnails } from './thumbnails/thumbnails';

/** How far outside the visible part of the list a tile already holds its image, so scrolling meets it drawn. */
const AHEAD = '600px';

/**
 * A tile holds its image only while it is near the visible part of the list,
 * and an image with no small copy yet is drawn first for the tiles in view. A
 * small copy that is no longer on the disk gives way to the image itself.
 */
export function useMediaTile(workspaceId: string | null, item: ChatMediaImage) {
  const ref = useRef<HTMLButtonElement>(null);
  const near = useInView(ref, AHEAD);
  const inView = useInView(ref);

  const thumbnail = useSyncExternalStore(thumbnails.subscribe, () => thumbnails.of(item));
  const waits = inView && thumbnail === null;
  useEffect(() => (workspaceId && waits ? thumbnails.waitFor(workspaceId, item) : undefined), [workspaceId, waits, item]);

  const [broken, setBroken] = useState<ReadonlyArray<string>>([]);
  const src = (thumbnail && [thumbnail.src, item.src].find((address) => !broken.includes(address))) ?? null;
  const onError = (): void => {
    if (src) setBroken((addresses) => [...addresses, src]);
  };
  return { ref, src: near ? src : null, onError };
}

/** Whether the element is in the visible part of the list it scrolls in, or within `margin` of it. */
function useInView(ref: RefObject<HTMLElement>, margin = '0px'): boolean {
  const [inView, setInView] = useState(typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof IntersectionObserver === 'undefined') return undefined;
    // `rootMargin` widens the window only: a list scrolling inside it still ends at its own edge.
    const observer = new IntersectionObserver(([entry]) => setInView(entry?.isIntersecting ?? false), {
      scrollMargin: margin,
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, margin]);
  return inView;
}
