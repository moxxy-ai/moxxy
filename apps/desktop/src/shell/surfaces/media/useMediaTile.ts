import { useEffect, useRef, useState } from 'react';
import { useChatMediaThumbnail } from '@moxxy/client-core';
import type { ChatMediaImage } from '@moxxy/desktop-ipc-contract';
import { shrinkImage } from './shrink-image';

/**
 * A tile requests its small image only while it is near the visible scroll
 * area. When the host has none (a large image of a type it cannot shrink),
 * the window draws one itself.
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
  const src = useChatMediaThumbnail(workspaceId, item.id, shown, {
    mediaType: item.mediaType,
    bytes: item.bytes,
    seq: item.seq,
    version: item.version,
    shrink: shrinkImage,
  });
  return { ref, src: shown ? src : null };
}
