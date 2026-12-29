import { api } from '@moxxy/client-core';
import type { ChatMediaImage, ChatMediaThumbnail } from '@moxxy/desktop-ipc-contract';
import { workerDrawer, type DrawThumbnail } from './draw-in-worker';
import type { Drawing } from './drawing';
import { ThumbnailQueue } from './thumbnail-queue';

export interface ThumbnailChange {
  readonly workspaceId: string;
  /** The image shows a screen another one in the library shows too: the library now holds one item less. */
  readonly repeats: boolean;
}

/**
 * The small copies of the chats' images. The window draws each one once and
 * the host keeps it; from then on the library lists it with the image.
 */
export class Thumbnails {
  /** Drawn since the library was read, by the image's address, which changes with the image. */
  private readonly drawn = new Map<string, ChatMediaThumbnail>();
  private readonly listeners = new Set<(change: ThumbnailChange) => void>();
  private readonly queue = new ThumbnailQueue();

  constructor(private readonly draw: DrawThumbnail) {}

  /** The image's small copy; null while it has none. */
  of(image: ChatMediaImage): ChatMediaThumbnail | null {
    return image.thumbnail ?? this.drawn.get(image.src) ?? null;
  }

  /** Draws the images that have no small copy, behind any a tile waits for; resolves when all were tried. */
  async prepare(workspaceId: string, images: ReadonlyArray<ChatMediaImage>): Promise<void> {
    await Promise.all(images.map((image) => this.request(workspaceId, image)));
  }

  /** A tile in view waits for the image, until the returned function is called. */
  waitFor(workspaceId: string, image: ChatMediaImage): () => void {
    void this.request(workspaceId, image);
    return this.queue.prefer(image.src);
  }

  subscribe = (listener: (change: ThumbnailChange) => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private request(workspaceId: string, image: ChatMediaImage): Promise<void> {
    if (this.of(image)) return Promise.resolve();
    return this.queue.add(image.src, async () => {
      // An agent's screenshot is compared with its others (see the host's `saveThumbnail`).
      const drawing = await this.draw({ src: image.src, compare: image.id.startsWith('t:') });
      const kept = drawing && (await keep(workspaceId, image, drawing));
      this.drawn.set(image.src, kept?.thumbnail ?? standIn(image, drawing));
      for (const listener of this.listeners) listener({ workspaceId, repeats: kept?.repeats ?? false });
    });
  }
}

function keep(workspaceId: string, { id, version }: ChatMediaImage, drawing: Drawing) {
  return api()
    .invoke('chat.saveMediaThumbnail', { workspaceId, id, version, ...drawing })
    .catch(() => null);
}

/** What shows while the host keeps none: the drawing itself, or the image for one that cannot be drawn smaller. */
function standIn(image: ChatMediaImage, drawing: Drawing | null): ChatMediaThumbnail {
  return drawing ? { src: `data:${drawing.mediaType};base64,${drawing.base64}`, whole: drawing.whole } : { src: image.src };
}

/** This window's. */
export const thumbnails = new Thumbnails(workerDrawer());
