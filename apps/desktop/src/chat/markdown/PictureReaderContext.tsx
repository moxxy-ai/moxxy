import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { readChatMediaImage } from '@moxxy/client-core';
import { PictureCache, type Picture } from './picture-cache';

export type { Picture };

/**
 * Reads a picture a message shows from a file on this computer, or null when
 * the chat cannot show it. The renderer cannot read files, so the
 * host serves it through the chat's media library, and only a picture this
 * chat's own messages showed. Null outside a transcript.
 */
export type PictureReader = (src: string) => Promise<Picture | null>;

const PictureReaderContext = createContext<PictureReader | null>(null);

/** About 20 MB of pictures kept per window (base64 is one byte a character). */
const CACHE_BUDGET_CHARS = 20 * 1024 * 1024;
const cache = new PictureCache(CACHE_BUDGET_CHARS);

function cachedRead(workspaceId: string, src: string): Promise<Picture | null> {
  const key = `${workspaceId}\u0000${src}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const read = readChatMediaImage(workspaceId, `p:${src}`);
  cache.set(key, read);
  return read;
}

export function PictureReaderProvider({
  workspaceId,
  children,
}: {
  readonly workspaceId?: string;
  readonly children: ReactNode;
}): JSX.Element {
  const reader = useMemo<PictureReader | null>(
    () => (workspaceId ? (src) => cachedRead(workspaceId, src) : null),
    [workspaceId],
  );
  return <PictureReaderContext.Provider value={reader}>{children}</PictureReaderContext.Provider>;
}

export function usePictureReader(): PictureReader | null {
  return useContext(PictureReaderContext);
}
