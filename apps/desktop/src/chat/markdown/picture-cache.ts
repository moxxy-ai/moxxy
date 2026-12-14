import type { ImagePreviewItem } from '../image-preview/types';

export type Picture = Pick<ImagePreviewItem, 'mediaType' | 'base64'>;

/**
 * The pictures a window keeps, by how much they hold (base64 characters)
 * rather than by count: a few large files must not fill the window's memory,
 * while dozens of small mockups stay, so scrolling back does not read them
 * again. The least recently shown goes first. A read still in flight is
 * shared; one that found nothing is not kept, so it is asked for again.
 */
export class PictureCache {
  private readonly entries = new Map<string, { readonly read: Promise<Picture | null>; chars: number }>();
  private held = 0;

  constructor(private readonly budgetChars: number) {}

  /** Characters held by the pictures read so far. */
  get size(): number {
    return this.held;
  }

  get(key: string): Promise<Picture | null> | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.read;
  }

  set(key: string, read: Promise<Picture | null>): void {
    this.drop(key);
    const entry = { read, chars: 0 };
    this.entries.set(key, entry);
    read.then(
      (picture) => {
        if (this.entries.get(key) !== entry) return;
        if (!picture || picture.base64.length > this.budgetChars) {
          this.drop(key);
          return;
        }
        entry.chars = picture.base64.length;
        this.held += entry.chars;
        this.fit(key);
      },
      () => {
        if (this.entries.get(key) === entry) this.drop(key);
      },
    );
  }

  /** Let the least recently shown pictures go until the rest fit; `keep` stays. */
  private fit(keep: string): void {
    for (const key of this.entries.keys()) {
      if (this.held <= this.budgetChars) return;
      if (key !== keep) this.drop(key);
    }
  }

  private drop(key: string): void {
    const entry = this.entries.get(key);
    if (!entry) return;
    this.held -= entry.chars;
    this.entries.delete(key);
  }
}
