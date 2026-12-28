/**
 * Each chat's media library, kept as an index beside its log under
 * `~/.moxxy/cache/chat-media/<sessionId>/` so a year-long chat is not read from
 * its first line every time the pane opens.
 *
 * The log stays the truth. The index records how many bytes of the log it has
 * read and a fingerprint of the log's first line; a later read goes on from
 * there, and a log that shrank or begins differently (the chat was cleared)
 * is read again from the start. An image is never opened for the index: the
 * window draws it, whole or small, from an address (`chat-media-links.ts`) that
 * {@link ChatMediaStore.whole} and {@link ChatMediaStore.thumbnailFile} answer.
 *
 * Reads and writes of one chat run one after another, so two panes asking at
 * once cannot write the index over each other.
 */

import { createHash } from 'node:crypto';
import { existsSync, statSync } from 'node:fs';
import { mkdir, open, readdir, readFile, rm, stat, type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import { defaultSessionsDir, eventFromLogLine, isMoxxyEventShape, mediaDirOf } from '@moxxy/core';
import { TURN_SETTLED_SUBTYPE, toolImagesOf, type MoxxyEvent } from '@moxxy/sdk';
import { moxxyPath, writeFileAtomic } from '@moxxy/sdk/server';
import {
  smallPictureLink,
  wholePictureLink,
  type ChatMediaImage,
  type ChatMediaItem,
  type ChatMediaThumbnail,
  type KeptChatMediaThumbnail,
} from '@moxxy/desktop-ipc-contract';
import { ChatMediaCollector, type ChatMediaEntry, type ChatMediaState } from './collect';
import { imageKey } from './image-key';
import { pictureId } from './local-file';
import { isSafeChatId, ThumbnailFiles, thumbnailName, type DrawnThumbnail, type KeptThumbnail } from './thumbnails';

export interface ChatMediaStoreOptions {
  readonly sessionsDir?: string;
  readonly cacheDir?: string;
  /**
   * The room every chat's thumbnails are kept to together; those shown
   * longest ago go first. Checked at start and every few thumbnails written,
   * so it can be passed by those written in between. 500 MiB when not given.
   */
  readonly thumbnailCacheBytes?: number;
}

/** An image to serve whole: a file, or bytes that lie in the log. */
export type WholePicture = { readonly mediaType: string } & ({ readonly path: string } | { readonly bytes: Buffer });

interface Loaded {
  readonly collector: ChatMediaCollector;
  /** Bytes of the log read so far; always the end of a whole line. */
  logSize: number;
  /** Fingerprint of the log's first line, to notice a cleared chat. */
  head: string;
  /** Fingerprint of the bytes just before `logSize`, to notice a log rewritten under the index; empty when unknown. */
  tail: string;
}

interface IndexFile {
  readonly logSize: number;
  readonly head: string;
  /** Absent in an index from before it was kept. */
  readonly tail?: string;
  readonly state: ChatMediaState;
}

/** Only these events can add to the library; the rest are skipped unparsed. */
const WANTED = [
  ...['user_prompt', 'assistant_message', 'tool_call_requested', 'tool_result'].map((type) => `"type":"${type}"`),
  `"subtype":"${TURN_SETTLED_SUBTYPE}"`,
].map((marker) => Buffer.from(marker));
const READ_CHUNK = 1024 * 1024;
const HEAD_BYTES = 64 * 1024;
/** A picture a message shows from a file is read up to this size; a larger one is not drawn. */
const PICTURE_MAX_BYTES = 32 * 1024 * 1024;
/** Images the window draws a thumbnail of whatever their size. */
const ALWAYS_DRAWN = new Set(['image/png', 'image/jpeg', 'image/jpg']);
/** An image of any other type (a GIF may move) is its own thumbnail up to this size. */
const OWN_THUMBNAIL_MAX_BYTES = 1536 * 1024;

export class ChatMediaStore {
  private readonly sessionsDir: string;
  private readonly cacheDir: string;
  private readonly thumbnails: ThumbnailFiles;
  private readonly loaded = new Map<string, Loaded>();
  private readonly queues = new Map<string, Promise<unknown>>();

  constructor(options: ChatMediaStoreOptions = {}) {
    this.sessionsDir = options.sessionsDir ?? defaultSessionsDir();
    this.cacheDir = options.cacheDir ?? moxxyPath('cache', 'chat-media');
    this.thumbnails = new ThumbnailFiles(this.cacheDir, options.thumbnailCacheBytes);
  }

  /** The chat's library, newest first, with the size of each linked file still on the disk. */
  async library(sessionId: string): Promise<Array<{ readonly item: ChatMediaItem }>> {
    return (await this.listed(sessionId)).items;
  }

  /** The images that have no thumbnail yet, newest first, without a running turn's working screenshots. */
  async toDraw(sessionId: string): Promise<ChatMediaImage[]> {
    const { items, working } = await this.listed(sessionId);
    return items.flatMap(({ item }) =>
      item.kind === 'image' && item.thumbnail === null && item.bytes > 0 && !working.has(item.seq) ? [item] : [],
    );
  }

  /** An image to serve whole, or null when the chat does not hold it. */
  async whole(sessionId: string, id: string): Promise<WholePicture | null> {
    // The library the window draws from is never newer than the index it was listed from.
    const wanted = libraryId(id);
    const found =
      (wanted && this.loaded.get(sessionId)?.collector.find(wanted)) ??
      (await this.serial(sessionId, () => this.find(sessionId, id)));
    if (!found || found.entry.item.kind !== 'image') return null;
    const { mediaType } = found.entry.item;
    if (found.entry.file) return (await pictureInfo(found.entry.file)) ? { mediaType, path: found.entry.file } : null;
    if (found.entry.stored) return { mediaType, path: path.join(this.mediaDir(sessionId), found.entry.stored) };
    const image = await this.serial(sessionId, () => this.readImage(sessionId, id));
    return image && { mediaType, bytes: Buffer.from(image.base64, 'base64') };
  }

  /** Where a thumbnail named in the library is, or null when it was removed since. */
  async thumbnailFile(sessionId: string, file: string): Promise<{ readonly path: string; readonly mediaType: string } | null> {
    return this.thumbnails.open(sessionId, file);
  }

  /**
   * Keep the thumbnail the window drew of a library image. A picture file's is
   * kept only while the file is still the `version` it was drawn from.
   */
  async saveThumbnail(
    sessionId: string,
    id: string,
    drawing: DrawnThumbnail & { readonly version?: string },
  ): Promise<KeptChatMediaThumbnail | null> {
    return this.serial(sessionId, async () => {
      const found = await this.find(sessionId, id);
      if (!found || found.entry.item.kind !== 'image') return null;
      const { file } = found.entry;
      const info = file ? await pictureInfo(file) : null;
      const version = info ? pictureVersion(info) : undefined;
      if ((file && !info) || version !== drawing.version) return null;
      const kept = await this.thumbnails.keep(sessionId, thumbnailName(found.key, version), drawing);
      if (!kept) return null;
      const looks = await this.thumbnails.of(sessionId);
      const repeats =
        isScreenshot(found.entry) &&
        kept.look !== undefined &&
        (await this.catchUp(sessionId)).collector
          .keyed()
          .some(([key, entry]) => key !== found.key && isScreenshot(entry) && looks.get(thumbnailName(key, undefined))?.look === kept.look);
      return { thumbnail: thumbnailOf(sessionId, kept), repeats };
    });
  }

  /**
   * A path to open for a library file: where a linked file is, or a copy of an
   * attached one written out once under the cache, with its own name.
   */
  async file(sessionId: string, id: string): Promise<string | null> {
    return this.serial(sessionId, async () => {
      const found = await this.find(sessionId, id);
      if (!found || found.entry.item.kind !== 'file') return null;
      if (found.entry.item.path) return found.entry.item.path;
      const event = await this.readEvent(sessionId, found.entry);
      const att = event?.type === 'user_prompt' ? event.attachments?.[found.entry.index] : undefined;
      if (!att) return null;
      const target = path.join(
        this.sessionCache(sessionId),
        'files',
        `${found.entry.item.seq}-${found.entry.index}-${createHash('sha256').update(att.content).digest('hex').slice(0, 20)}`,
        safeFileName(found.entry.item.name),
      );
      if (!existsSync(target)) {
        await mkdir(path.dirname(target), { recursive: true });
        await writeFileAtomic(
          target,
          att.kind === 'file' || att.kind === 'stdin'
            ? Buffer.from(att.content, 'utf8')
            : Buffer.from(att.content, 'base64'),
        );
      }
      return target;
    });
  }

  /**
   * Drop the index of every chat whose log is gone (a removed chat, from any
   * surface), and the thumbnails shown longest ago while all of them take
   * more than their room.
   */
  async sweep(): Promise<void> {
    const names = await readdir(this.cacheDir).catch(() => [] as string[]);
    for (const name of names) {
      if (!isSafeChatId(name)) continue;
      if (existsSync(path.join(this.sessionsDir, `${name}.jsonl`))) {
        // Thumbnails as an earlier version named them: nothing asks for them any more.
        await rm(path.join(this.cacheDir, name, 'thumbs'), { recursive: true, force: true }).catch(() => undefined);
        continue;
      }
      await this.serial(name, async () => {
        this.loaded.delete(name);
        this.thumbnails.forget(name);
        await rm(path.join(this.cacheDir, name), { recursive: true, force: true });
      });
    }
    await this.thumbnails.makeRoom().catch(() => undefined);
  }

  /** What the library holds, and which of it a running turn may still remove. */
  private async listed(
    sessionId: string,
  ): Promise<{ readonly items: Array<{ readonly item: ChatMediaItem }>; readonly working: ReadonlySet<number> }> {
    const { found, working, thumbnails } = await this.serial(sessionId, async () => {
      const { collector } = await this.catchUp(sessionId);
      return {
        found: collector.keyed().reverse(),
        working: collector.openWorking(),
        thumbnails: await this.thumbnails.of(sessionId),
      };
    });
    const looks = new Set<string>();
    const listed = await Promise.all(found.map(([key, entry]) => listedItem(sessionId, key, entry, thumbnails)));
    const items = listed.filter((_, at) => {
      const [key, entry] = found[at] ?? [];
      const look = key && entry && isScreenshot(entry) ? thumbnails.get(thumbnailName(key, undefined))?.look : undefined;
      if (look === undefined) return true;
      if (looks.has(look)) return false;
      looks.add(look);
      return true;
    });
    return { items: items.map((item) => ({ item })), working };
  }

  // ---------- reading the log -------------------------------------------------

  private async catchUp(sessionId: string): Promise<Loaded> {
    const log = this.logPath(sessionId);
    const info = await stat(log).catch(() => null);
    let current = this.loaded.get(sessionId) ?? (await this.readIndex(sessionId)) ?? this.fresh(sessionId);
    if (!info) {
      current = this.fresh(sessionId);
      this.loaded.set(sessionId, current);
      return current;
    }
    const head = await firstLineFingerprint(log);
    if (
      current.logSize > info.size ||
      (current.logSize > 0 && current.head !== head) ||
      (current.tail !== '' && current.tail !== (await fingerprintBefore(log, current.logSize)))
    )
      current = this.fresh(sessionId);
    this.loaded.set(sessionId, current);
    if (info.size > current.logSize) {
      const before = current.logSize;
      current.logSize = await scan(log, this.mediaDir(sessionId), current.logSize, info.size, current.collector);
      current.head = head;
      current.tail = await fingerprintBefore(log, current.logSize);
      if (current.logSize !== before) await this.writeIndex(sessionId, current);
    }
    return current;
  }

  private async find(
    sessionId: string,
    id: string,
  ): Promise<{ readonly key: string; readonly entry: ChatMediaEntry } | null> {
    const wanted = libraryId(id);
    return wanted ? (await this.catchUp(sessionId)).collector.find(wanted) : null;
  }

  /** Forget the chat's index, so the next look reads its log again. */
  private async rebuild(sessionId: string): Promise<void> {
    this.loaded.set(sessionId, this.fresh(sessionId));
    await rm(this.indexPath(sessionId), { force: true });
  }

  /**
   * The event behind an entry, read from its line. A line that holds another
   * event means the log was rewritten under the index: rebuild, and look once
   * more.
   */
  private async readEvent(
    sessionId: string,
    entry: ChatMediaEntry,
    retry = true,
  ): Promise<MoxxyEvent | null> {
    const event = await readLine(this.logPath(sessionId), this.mediaDir(sessionId), entry.at.offset, entry.at.length);
    if (event && event.seq === entry.item.seq) return event;
    if (!retry) return null;
    await this.rebuild(sessionId);
    const again = await this.find(sessionId, entry.item.id);
    return again ? this.readEvent(sessionId, again.entry, false) : null;
  }

  /**
   * A picture inside the log, or null. Its key names its bytes, so a line that
   * now holds another picture (the log was rewritten) rebuilds the index, and
   * the answer is still only ever the picture the library listed.
   */
  private async readImage(sessionId: string, id: string): Promise<LogImage | null> {
    const found = await this.find(sessionId, id);
    if (!found || found.entry.item.kind !== 'image') return null;
    const image = await this.imageAt(sessionId, found.entry);
    if (image?.base64 === '') return null;
    if (image && imageKey(image.base64) === found.key) return image;
    await this.rebuild(sessionId);
    const again = await this.find(sessionId, id);
    if (!again || again.key !== found.key) return null;
    const reread = await this.imageAt(sessionId, again.entry);
    return reread?.base64 && imageKey(reread.base64) === again.key ? reread : null;
  }

  private async imageAt(sessionId: string, entry: ChatMediaEntry): Promise<LogImage | null> {
    const event = await this.readEvent(sessionId, entry, false);
    if (event?.type === 'user_prompt') {
      const att = event.attachments?.[entry.index];
      return att && att.mediaType ? { base64: att.content } : null;
    }
    if (event?.type === 'tool_result') {
      const image = toolImagesOf(event.output)?.images[entry.index];
      return image ? { base64: image.base64 } : null;
    }
    return null;
  }

  private fresh(sessionId: string): Loaded {
    return {
      collector: new ChatMediaCollector(undefined, this.storedBytes(sessionId)),
      logSize: 0,
      head: '',
      tail: '',
    };
  }

  private storedBytes(sessionId: string): { readonly storedBytes: (file: string) => number | null } {
    const dir = this.mediaDir(sessionId);
    return { storedBytes: (file) => statSync(path.join(dir, file), { throwIfNoEntry: false })?.size ?? null };
  }

  // ---------- the index file --------------------------------------------------

  private async readIndex(sessionId: string): Promise<Loaded | null> {
    try {
      const raw = JSON.parse(await readFile(this.indexPath(sessionId), 'utf8')) as Partial<IndexFile>;
      if (
        !Number.isSafeInteger(raw.logSize) ||
        typeof raw.logSize !== 'number' ||
        raw.logSize < 0 ||
        typeof raw.head !== 'string'
      )
        return null;
      return {
        collector: ChatMediaCollector.fromJSON(raw.state, this.storedBytes(sessionId)),
        logSize: raw.logSize,
        head: raw.head,
        tail: typeof raw.tail === 'string' ? raw.tail : '',
      };
    } catch {
      // Missing or unreadable: read the log again.
      return null;
    }
  }

  private async writeIndex(sessionId: string, current: Loaded): Promise<void> {
    const body: IndexFile = {
      logSize: current.logSize,
      head: current.head,
      tail: current.tail,
      state: current.collector.toJSON(),
    };
    await mkdir(this.sessionCache(sessionId), { recursive: true });
    await writeFileAtomic(this.indexPath(sessionId), JSON.stringify(body));
  }

  // ---------- paths and order -------------------------------------------------

  private logPath(sessionId: string): string {
    return path.join(this.sessionsDir, `${sessionId}.jsonl`);
  }

  private mediaDir(sessionId: string): string {
    return mediaDirOf(this.sessionsDir, sessionId);
  }

  private sessionCache(sessionId: string): string {
    return path.join(this.cacheDir, sessionId);
  }

  private indexPath(sessionId: string): string {
    return path.join(this.sessionCache(sessionId), 'index.json');
  }

  private serial<T>(sessionId: string, run: () => Promise<T>): Promise<T> {
    if (!isSafeChatId(sessionId))
      return Promise.reject(new Error(`invalid session id: ${sessionId}`));
    const previous = this.queues.get(sessionId) ?? Promise.resolve();
    const next = previous.then(run, run);
    const settled = next.catch(() => undefined);
    this.queues.set(sessionId, settled);
    void settled.then(() => {
      if (this.queues.get(sessionId) === settled) this.queues.delete(sessionId);
    });
    return next;
  }
}

/** A picture inside the log, as it is written there. */
interface LogImage {
  readonly base64: string;
}

/** The id the library keeps an item under: a picture shown from a file may be asked for by the address the message wrote. */
function libraryId(id: string): string | null {
  return id.startsWith('p:') ? pictureId(id.slice('p:'.length)) : id;
}

/** An image a tool showed the agent: captures of one unchanged screen show once. */
function isScreenshot(entry: ChatMediaEntry): boolean {
  return entry.item.kind === 'image' && entry.item.owner === 'agent' && entry.file === undefined;
}

function thumbnailOf(sessionId: string, kept: KeptThumbnail): ChatMediaThumbnail {
  return { src: smallPictureLink(sessionId, kept.file), whole: kept.whole };
}

/** An entry as the window gets it: with what the disk says now, and the addresses its image is drawn from. */
async function listedItem(
  sessionId: string,
  key: string,
  entry: ChatMediaEntry,
  thumbnails: ReadonlyMap<string, KeptThumbnail>,
): Promise<ChatMediaItem> {
  const { item, file } = entry;
  if (item.kind === 'link') return item;
  if (item.kind === 'file') return item.path === null ? item : { ...item, bytes: (await fileInfo(item.path))?.size ?? null };
  const info = file ? await fileInfo(file) : null;
  const version = info ? pictureVersion(info) : undefined;
  const bytes = file ? (info?.size ?? 0) : item.bytes;
  const src = wholePictureLink(sessionId, item.id, version ?? thumbnailName(key, undefined));
  const kept = thumbnails.get(thumbnailName(key, version));
  const isOwn = !ALWAYS_DRAWN.has(item.mediaType.toLowerCase()) && bytes > 0 && bytes <= OWN_THUMBNAIL_MAX_BYTES;
  return { ...item, bytes, version, src, thumbnail: kept ? thumbnailOf(sessionId, kept) : isOwn ? { src } : null };
}

/** Which version of a picture file is on the disk: its address and its kept thumbnail name it so. */
function pictureVersion(info: { readonly size: number; readonly mtimeMs: number }): string {
  return `${info.size}:${info.mtimeMs}`;
}

/** A file still on the disk, or null. */
async function fileInfo(file: string): Promise<{ readonly size: number; readonly mtimeMs: number } | null> {
  const info = await stat(file).catch(() => null);
  return info?.isFile() ? info : null;
}

/** A picture file still on the disk and of a size worth drawing, or null. */
async function pictureInfo(file: string): Promise<{ readonly size: number; readonly mtimeMs: number } | null> {
  const info = await fileInfo(file);
  return info && info.size > 0 && info.size <= PICTURE_MAX_BYTES ? info : null;
}

/** Feed the whole lines of `[from, to)` to the collector; returns where the last whole line ends. */
async function scan(
  log: string,
  mediaDir: string,
  from: number,
  to: number,
  collector: ChatMediaCollector,
): Promise<number> {
  const handle = await open(log, 'r');
  try {
    let consumed = from;
    let pending: Buffer[] = [];
    let pendingStart = from;
    let position = from;
    while (position < to) {
      const chunk = Buffer.alloc(Math.min(READ_CHUNK, to - position));
      const { bytesRead } = await handle.read(chunk, 0, chunk.length, position);
      if (bytesRead === 0) break;
      const data = chunk.subarray(0, bytesRead);
      let lineStart = 0;
      let newline = data.indexOf(0x0a, lineStart);
      while (newline !== -1) {
        const piece = data.subarray(lineStart, newline);
        const line = pending.length > 0 ? Buffer.concat([...pending, piece]) : piece;
        consumeLine(line, { logPath: log, offset: pendingStart, mediaDir }, collector);
        pending = [];
        pendingStart = position + newline + 1;
        consumed = pendingStart;
        lineStart = newline + 1;
        newline = data.indexOf(0x0a, lineStart);
      }
      if (lineStart < data.length) pending.push(Buffer.from(data.subarray(lineStart)));
      position += bytesRead;
    }
    return consumed;
  } finally {
    await handle.close();
  }
}

interface LinePlace {
  readonly logPath: string;
  readonly offset: number;
  readonly mediaDir: string;
}

function consumeLine(line: Buffer, at: LinePlace, collector: ChatMediaCollector): void {
  if (!WANTED.some((marker) => line.includes(marker))) return;
  const event = parseEvent(line);
  if (event) collector.add(event, { offset: at.offset, length: line.length });
}

function parseEvent(bytes: Buffer): MoxxyEvent | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(bytes.toString('utf8'));
  } catch {
    // A corrupt or half-written line: the rest of the log still counts.
    return null;
  }
  return isMoxxyEventShape(parsed) ? parsed : null;
}

async function readLine(log: string, mediaDir: string, offset: number, length: number): Promise<MoxxyEvent | null> {
  let handle: FileHandle | null = null;
  try {
    handle = await open(log, 'r');
    const buffer = Buffer.alloc(length);
    const { bytesRead } = await handle.read(buffer, 0, length, offset);
    const event = parseEvent(buffer.subarray(0, bytesRead));
    return event ? eventFromLogLine(event, { logPath: log, offset, mediaDir }) : null;
  } catch {
    return null;
  } finally {
    await handle?.close();
  }
}

/** Fingerprint of the bytes that end at `end`; empty for an empty prefix. */
async function fingerprintBefore(log: string, end: number): Promise<string> {
  if (end <= 0) return '';
  const handle = await open(log, 'r');
  try {
    const length = Math.min(HEAD_BYTES, end);
    const buffer = Buffer.alloc(length);
    const { bytesRead } = await handle.read(buffer, 0, length, end - length);
    return createHash('sha1').update(buffer.subarray(0, bytesRead)).digest('hex');
  } finally {
    await handle.close();
  }
}

async function firstLineFingerprint(log: string): Promise<string> {
  const handle = await open(log, 'r');
  try {
    const buffer = Buffer.alloc(HEAD_BYTES);
    const { bytesRead } = await handle.read(buffer, 0, HEAD_BYTES, 0);
    const data = buffer.subarray(0, bytesRead);
    const newline = data.indexOf(0x0a);
    // Only a whole first line is a fingerprint; a log still writing its first
    // line has none yet, and nothing has been read from it either.
    if (newline === -1) return '';
    return createHash('sha1').update(data.subarray(0, newline)).digest('hex');
  } finally {
    await handle.close();
  }
}

/** A name every file system takes: no separators, no characters Windows refuses. */
function safeFileName(name: string): string {
  const cleaned = path
    .basename(name)
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .trim();
  return cleaned === '' || cleaned === '.' || cleaned === '..' ? 'file' : cleaned;
}
