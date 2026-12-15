import { useEffect, useState } from 'react';
import type { ChatMediaItem } from '@moxxy/desktop-ipc-contract';
import { api } from './transport.js';
import { toErrorMessage } from './errors.js';
import { thumbnailQueueOf } from './thumbnail-queue.js';

/** Events after which the library can hold something new. */
const CHANGING_EVENTS = new Set(['user_prompt', 'assistant_message', 'tool_result']);

export interface ChatMediaState {
  /** Newest first; empty until the chat's library is read. */
  readonly items: ReadonlyArray<ChatMediaItem>;
  readonly loading: boolean;
  readonly error: string | null;
}

/**
 * One chat's photos, files and links, read from its whole log by the host. It
 * is read again when the chat records something that can add to it (a prompt,
 * an answer, a tool's result, a finished turn, a cleared chat), never on a
 * timer; a burst of those while a read runs makes one more read after it.
 */
export function useChatMedia(workspaceId: string | null): ChatMediaState {
  const [snapshot, setSnapshot] = useState<{
    readonly workspaceId: string | null;
    readonly items: ReadonlyArray<ChatMediaItem>;
    readonly error: string | null;
    readonly loaded: boolean;
  }>({ workspaceId: null, items: [], error: null, loaded: false });
  useEffect(() => {
    if (!workspaceId) return undefined;
    let live = true;
    let inFlight = false;
    let again = false;
    const read = async (): Promise<void> => {
      if (inFlight) {
        again = true;
        return;
      }
      inFlight = true;
      try {
        do {
          again = false;
          try {
            const library = await api().invoke('chat.media', { workspaceId });
            if (!live) return;
            setSnapshot({ workspaceId, items: library?.items ?? [], error: null, loaded: true });
          } catch (e) {
            if (!live) return;
            setSnapshot((prev) => ({
              workspaceId,
              items: prev.workspaceId === workspaceId ? prev.items : [],
              error: toErrorMessage(e),
              loaded: true,
            }));
          }
        } while (again && live);
      } finally {
        inFlight = false;
      }
    };
    const mine = (payload: { workspaceId: string }): boolean => payload.workspaceId === workspaceId;
    const offs = [
      api().subscribe('runner.event', (payload) => {
        if (mine(payload) && CHANGING_EVENTS.has(payload.event.type)) void read();
      }),
      api().subscribe('runner.turn.complete', (payload) => {
        if (mine(payload)) void read();
      }),
      api().subscribe('chat.cleared', (payload) => {
        if (!mine(payload)) return;
        __clearChatMediaThumbnails();
        setSnapshot({ workspaceId, items: [], error: null, loaded: false });
        void read();
      }),
    ];
    void read();
    return () => {
      live = false;
      offs.forEach((off) => off());
    };
  }, [workspaceId]);

  const ours = snapshot.workspaceId === workspaceId;
  return {
    items: ours ? snapshot.items : [],
    loading: Boolean(workspaceId) && !(ours && snapshot.loaded),
    error: ours ? snapshot.error : null,
  };
}

/** Thumbnails already read, by chat and item: scrolling back draws them at once. */
const thumbnails = new Map<string, string>();
/** Images the window's decoder refused, so scrolling past one does not read it again. */
const cannotDraw = new Set<string>();
let thumbnailGeneration = 0;
/** Enough for a long scroll through one library; the oldest go first. */
const MAX_THUMBNAILS = 400;
/** Types the host shrinks itself: when it has no thumbnail of one, the window cannot draw one either. */
const HOST_SHRINKS = new Set(['image/png', 'image/jpeg', 'image/jpg']);
/** The largest image a tile reads whole to draw its own thumbnail: the host's limit for a picture file. */
const OWN_THUMBNAIL_MAX_BYTES = 32 * 1024 * 1024;

/** Test seam: forget the thumbnails read so far. */
export function __clearChatMediaThumbnails(): void {
  thumbnails.clear();
  cannotDraw.clear();
  thumbnailGeneration += 1;
}

/** A whole image as the slices it was read in. Each slice is whole groups of four base64 characters, so it decodes alone. */
export interface ImageSlices {
  readonly mediaType: string;
  readonly parts: ReadonlyArray<string>;
  /** For a picture file: the version its slices were read from. */
  readonly version?: string;
}

/**
 * Draws a small copy of a whole image in the window, as a PNG (when it has
 * transparency) or a JPEG, the types the host keeps; null when it cannot.
 */
export type ShrinkImage = (
  image: ImageSlices,
) => Promise<{ readonly mediaType: 'image/png' | 'image/jpeg'; readonly base64: string } | null>;

/** What a tile knows of its image, besides its id. */
export interface TileImage {
  readonly mediaType: string;
  readonly bytes: number;
  /** The message that carried it; with `bytes`, tells a changed image from one already tried. */
  readonly seq: number;
  /** A picture file's version on the disk: a rewritten file gets a new thumbnail. */
  readonly version?: string;
  /**
   * Draws a small copy in the window when the host has none (an image of a
   * type the host cannot shrink, too large to be sent whole). Without it such
   * a tile keeps its icon.
   */
  readonly shrink?: ShrinkImage;
}

function remember(key: string, src: string): void {
  thumbnails.set(key, src);
  while (thumbnails.size > MAX_THUMBNAILS) {
    const oldest = thumbnails.keys().next().value;
    if (oldest === undefined) break;
    thumbnails.delete(oldest);
  }
}

/**
 * A library image's thumbnail as a data URL, asked for only once `shown` (the
 * tile scrolled into view) and kept for the next time. `null` until then, and
 * when there is none. When the host has none and the window can do better
 * (`image.shrink`), the image is read slice by slice and drawn here; that
 * read stops at the next slice when the tile leaves the view, and while a
 * whole image is opened, after which it starts over.
 */
export function useChatMediaThumbnail(
  workspaceId: string | null,
  id: string,
  shown: boolean,
  image?: TileImage,
): string | null {
  const generation = thumbnailGeneration;
  const key = `${generation}\u0000${workspaceId ?? ''}\u0000${id}\u0000${image?.version ?? ''}`;
  const [loaded, setLoaded] = useState<{ readonly key: string; readonly src: string } | null>(null);
  const kept = thumbnails.get(key) ?? null;
  const ownMediaType = image?.mediaType;
  const ownBytes = image?.bytes ?? 0;
  const ownSeq = image?.seq;
  const shrink = image?.shrink;

  useEffect(() => {
    if (!shown) {
      setLoaded(null);
      return undefined;
    }
    if (!workspaceId || !shown || thumbnails.has(key)) return undefined;
    let live = true;
    const queue = thumbnailQueueOf(workspaceId);
    const keep = (src: string): void => {
      if (generation !== thumbnailGeneration) return;
      remember(key, src);
      if (live) setLoaded({ key, src });
    };
    const tried = `${key}\u0000${ownSeq ?? ''}\u0000${ownBytes}`;
    const drawsOwn =
      shrink !== undefined &&
      ownMediaType !== undefined &&
      !HOST_SHRINKS.has(ownMediaType.toLowerCase()) &&
      ownBytes > 0 &&
      ownBytes <= OWN_THUMBNAIL_MAX_BYTES;
    const drawOwn = async (): Promise<void> => {
      if (!drawsOwn || cannotDraw.has(tried)) return;
      const stop: StopSignal = {
        get aborted() {
          return !live || queue.held;
        },
      };
      const read = await readWhole(workspaceId, id, stop);
      if (read === 'stopped') {
        // Opened images go first; this tile asks again, unless it has left the view.
        if (live) drop = queue.request(drawOwn);
        return;
      }
      // Not read this time (gone, or its log was being written): the next look tries again.
      if (!read) return;
      const small = await shrink(read).catch(() => null);
      if (!small) {
        // The window's decoder refused it: reading it again would not help until it changes.
        cannotDraw.add(tried);
        return;
      }
      keep(`data:${small.mediaType};base64,${small.base64}`);
      // The host keeps its own copy for the next look, also after a restart; the tile does not wait for it.
      void api()
        .invoke('chat.saveMediaThumbnail', { workspaceId, id, version: read.version, ...small })
        .catch(() => undefined);
    };
    // In the chat's queue: a tile that scrolls away before its turn is never asked for.
    let drop = queue.request(async () => {
      let small: { readonly mediaType: string; readonly base64: string } | null;
      try {
        small = await api().invoke('chat.mediaThumbnail', { workspaceId, id });
      } catch {
        return;
      }
      if (small) keep(`data:${small.mediaType};base64,${small.base64}`);
      else if (live) await drawOwn();
    });
    return () => {
      live = false;
      drop();
    };
  }, [workspaceId, id, key, shown, generation, ownMediaType, ownBytes, ownSeq, shrink]);

  return shown ? (kept ?? (loaded?.key === key ? loaded.src : null)) : null;
}

/** Says when a read is no longer wanted; an `AbortSignal` is one. */
export interface StopSignal {
  readonly aborted: boolean;
}

/** How many times a picture file that changes while it is read is read again from the start. */
const READ_ATTEMPTS = 3;

/**
 * A library image whole, read slice by slice; null when the chat no longer has
 * it. A picture read from a file names its version on every slice: when the
 * file changes between slices the read starts over, so slices of two versions
 * are never joined into one broken picture. While it is read the chat's
 * thumbnails wait, and once `signal` aborts no further slice is asked for
 * (the answer is then null).
 */
export async function readChatMediaImage(
  workspaceId: string,
  id: string,
  signal?: StopSignal,
): Promise<{ readonly mediaType: string; readonly base64: string } | null> {
  // The chat's thumbnails wait, so this image is not served behind them.
  const release = thumbnailQueueOf(workspaceId).hold();
  try {
    const read = await readWhole(workspaceId, id, signal);
    return read && read !== 'stopped' ? { mediaType: read.mediaType, base64: read.parts.join('') } : null;
  } finally {
    release();
  }
}

/** The image's slices, read again from the start when it changes on the way; 'stopped' once `signal` aborts. */
async function readWhole(
  workspaceId: string,
  id: string,
  signal: StopSignal | undefined,
): Promise<ImageSlices | null | 'stopped'> {
  for (let attempt = 0; attempt < READ_ATTEMPTS; attempt++) {
    const read = await readOnce(workspaceId, id, signal);
    if (read !== 'changed') return read;
  }
  return null;
}

async function readOnce(
  workspaceId: string,
  id: string,
  signal: StopSignal | undefined,
): Promise<ImageSlices | null | 'changed' | 'stopped'> {
  const parts: string[] = [];
  let length = 0;
  let version: string | undefined;
  for (;;) {
    if (signal?.aborted) return 'stopped';
    const chunk = await api().invoke('chat.readMediaImage', { workspaceId, id, offset: length });
    if (!chunk?.data) return null;
    if (length === 0) version = chunk.version;
    else if (chunk.version !== version) return 'changed';
    parts.push(chunk.data);
    length += chunk.data.length;
    if (length === chunk.total) return { mediaType: chunk.mediaType, parts, version };
    if (length > chunk.total) return null;
  }
}
