import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ChatMediaImage } from '@moxxy/desktop-ipc-contract';
import { thumbnails } from './thumbnails/thumbnails';

/**
 * A tile holds its image only while it is near the visible scroll area, and
 * an image with no small copy yet is drawn before those out of view. A small
 * copy that is no longer on the disk gives way to the image itself.
 */
export function useMediaTile(workspaceId: string | null, item: ChatMediaImage) {
  const ref = useRef<HTMLButtonElement>(null);
  const [shown, setShown] = useState(typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver(([entry]) => setShown(entry?.isIntersecting ?? false), {
      rootMargin: '120px',
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const thumbnail = useSyncExternalStore(thumbnails.subscribe, () => thumbnails.of(item));
  const waits = shown && thumbnail === null;
  useEffect(() => (workspaceId && waits ? thumbnails.waitFor(workspaceId, item) : undefined), [workspaceId, waits, item]);

  const [broken, setBroken] = useState<ReadonlyArray<string>>([]);
  const src = (thumbnail && [thumbnail.src, item.src].find((address) => !broken.includes(address))) ?? null;
  const onError = (): void => {
    if (src) setBroken((addresses) => [...addresses, src]);
  };
  return { ref, src: shown ? src : null, onError };
}
