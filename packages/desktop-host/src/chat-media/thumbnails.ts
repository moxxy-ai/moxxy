/**
 * The small copies of every chat's images, drawn once by the window and kept
 * under `<cache>/<chat>/small/`, one file each. Everything known about one is
 * in its name, `<image>-<width>x<height>[-<look>].<jpg|png>`: which image it
 * is of, how large that image is, and the digest of its pixels. So a library
 * is listed from one folder's names, without opening an image.
 */

import { createHash } from 'node:crypto';
import { mkdir, readdir, rm, stat, utimes } from 'node:fs/promises';
import path from 'node:path';
import { writeFileAtomic } from '@moxxy/sdk/server';

export interface PictureSize {
  readonly width: number;
  readonly height: number;
}

export interface KeptThumbnail {
  readonly file: string;
  /** The size of the whole image. */
  readonly whole: PictureSize;
  /** Digest of the whole image's pixels: equal for two captures of one unchanged screen. */
  readonly look?: string;
}

export interface DrawnThumbnail {
  readonly whole: PictureSize;
  readonly look?: string;
  readonly mediaType: string;
  readonly bytes: Buffer;
}

/** The room every chat's thumbnails are kept to: about ten thousand of them. */
const ROOM_BYTES = 500 * 1024 * 1024;
/** How many thumbnails are written between checks of their room (it is also checked at start). */
const WRITES_PER_ROOM_CHECK = 32;
/** The largest thumbnail the window may hand over. */
const MAX_BYTES = 2 * 1024 * 1024;
/** A thumbnail is dated when it is shown, at most this often. */
const DATED_EVERY_MS = 60 * 60 * 1000;
/** One path segment: no separators, no dots. A leading `_` is the startup chat's `__unbound__`. */
const SAFE_CHAT_ID = /^[A-Za-z0-9_][A-Za-z0-9_-]{0,127}$/;
const FILE_NAME = /^([0-9a-f]{20})-(\d{1,6})x(\d{1,6})(?:-([0-9a-f]{32}))?\.(?:jpg|png)$/;
/** What a file of each type begins with. */
const TYPES = [
  { mediaType: 'image/jpeg', ext: 'jpg', head: Buffer.from([0xff, 0xd8, 0xff]) },
  { mediaType: 'image/png', ext: 'png', head: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) },
] as const;

/** The name an image's thumbnail is kept under: its library key and, for a picture file, the version drawn. */
export function thumbnailName(key: string, version: string | undefined): string {
  return createHash('sha1').update(`${key}\u0000${version ?? ''}`).digest('hex').slice(0, 20);
}

export function isSafeChatId(chat: string): boolean {
  return SAFE_CHAT_ID.test(chat);
}

export class ThumbnailFiles {
  /** Each chat's thumbnails by the name of their image, once its folder was read. */
  private readonly known = new Map<string, Map<string, KeptThumbnail>>();
  private writesSinceCheck = 0;

  constructor(
    private readonly cacheDir: string,
    private readonly roomBytes = ROOM_BYTES,
  ) {}

  /** The chat's thumbnails by {@link thumbnailName}. */
  async of(chat: string): Promise<ReadonlyMap<string, KeptThumbnail>> {
    const known = this.known.get(chat);
    if (known) return known;
    const found = new Map<string, KeptThumbnail>();
    for (const file of await readdir(this.folder(chat)).catch(() => [] as string[])) {
      const [, image, width, height, look] = FILE_NAME.exec(file) ?? [];
      if (image) found.set(image, { file, whole: { width: Number(width), height: Number(height) }, look });
    }
    this.known.set(chat, found);
    return found;
  }

  /** Keep a thumbnail of `image`; null for bytes that are not a small PNG or JPEG. */
  async keep(chat: string, image: string, drawn: DrawnThumbnail): Promise<KeptThumbnail | null> {
    const type = TYPES.find(({ mediaType }) => mediaType === drawn.mediaType);
    if (!type || drawn.bytes.length > MAX_BYTES || !drawn.bytes.subarray(0, type.head.length).equals(type.head)) return null;
    const { width, height } = drawn.whole;
    const file = `${image}-${width}x${height}${drawn.look ? `-${drawn.look}` : ''}.${type.ext}`;
    if (!FILE_NAME.test(file)) return null;
    await mkdir(this.folder(chat), { recursive: true });
    await writeFileAtomic(path.join(this.folder(chat), file), drawn.bytes);
    const kept: KeptThumbnail = { file, whole: drawn.whole, look: drawn.look };
    (await this.of(chat) as Map<string, KeptThumbnail>).set(image, kept);
    this.writesSinceCheck += 1;
    // A thumbnail written is served even when making room fails.
    if (this.writesSinceCheck >= WRITES_PER_ROOM_CHECK) await this.makeRoom().catch(() => undefined);
    return kept;
  }

  /** The path of a thumbnail asked for by its file name, dated as shown now; null when there is none. */
  async open(chat: string, file: string): Promise<{ readonly path: string; readonly mediaType: string } | null> {
    if (!isSafeChatId(chat) || !FILE_NAME.test(file)) return null;
    const target = path.join(this.folder(chat), file);
    const info = await stat(target).catch(() => null);
    if (!info?.isFile()) {
      this.known.delete(chat);
      return null;
    }
    const now = Date.now();
    if (now - info.mtimeMs > DATED_EVERY_MS) await utimes(target, now / 1000, now / 1000).catch(() => undefined);
    return { path: target, mediaType: file.endsWith('.png') ? 'image/png' : 'image/jpeg' };
  }

  /** Forget what is known of a chat whose folder was removed. */
  forget(chat: string): void {
    this.known.delete(chat);
  }

  /** Remove the thumbnails shown longest ago until every chat's together fit their room. */
  async makeRoom(): Promise<void> {
    this.writesSinceCheck = 0;
    const kept: Array<{ readonly chat: string; readonly path: string; readonly size: number; readonly shown: number }> = [];
    for (const chat of await readdir(this.cacheDir).catch(() => [] as string[])) {
      if (!isSafeChatId(chat)) continue;
      for (const file of await readdir(this.folder(chat)).catch(() => [] as string[])) {
        const target = path.join(this.folder(chat), file);
        const info = await stat(target).catch(() => null);
        if (info?.isFile()) kept.push({ chat, path: target, size: info.size, shown: info.mtimeMs });
      }
    }
    let total = kept.reduce((sum, thumbnail) => sum + thumbnail.size, 0);
    kept.sort((a, b) => a.shown - b.shown);
    for (const thumbnail of kept) {
      if (total <= this.roomBytes) break;
      // Windows refuses to remove a file being read: it stays until the next check.
      if (!(await rm(thumbnail.path, { force: true }).then(() => true, () => false))) continue;
      total -= thumbnail.size;
      this.known.delete(thumbnail.chat);
    }
  }

  private folder(chat: string): string {
    return path.join(this.cacheDir, chat, 'small');
  }
}
