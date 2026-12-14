/**
 * Each chat's media library, kept as an index beside its log under
 * `~/.moxxy/cache/chat-media/<sessionId>/` so a year-long chat is not read from
 * its first line every time the pane opens.
 *
 * The log stays the truth. The index records how many bytes of the log it has
 * read and a fingerprint of the log's first line; a later read goes on from
 * there, and a log that shrank or begins differently (the chat was cleared)
 * is read again from the start. Bytes are never copied into the index: an
 * image is read back from its event's line when a thumbnail or a preview asks,
 * and a line that no longer holds the event it should is a reason to rebuild.
 *
 * Reads and writes of one chat run one after another, so two panes asking at
 * once cannot write the index over each other.
 */

import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, open, readdir, readFile, rm, stat, type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import { defaultSessionsDir, eventFromLogLine, isMoxxyEventShape, mediaDirOf } from '@moxxy/core';
import { ATTACHMENT_READ_CHUNK_CHARS, invariant, toolImagesOf, type MoxxyEvent } from '@moxxy/sdk';
import { moxxyPath, writeFileAtomic } from '@moxxy/sdk/server';
import type { ChatMediaImageChunk, ChatMediaImageData } from '@moxxy/desktop-ipc-contract';
import {
  ChatMediaCollector,
  imageKey,
  type ChatMediaEntry,
  type ChatMediaState,
  type ImageFingerprint,
} from './collect';
import { pictureId } from './local-file';

/** Makes a small copy of an image, or null when it cannot (a type Electron does not decode). */
export type Thumbnailer = (
  bytes: Buffer,
  mediaType: string,
) => Promise<{ readonly mediaType: string; readonly bytes: Buffer } | null>;

export interface ChatMediaStoreOptions {
  readonly sessionsDir?: string;
  readonly cacheDir?: string;
  readonly thumbnail: Thumbnailer;
  /** Lets the agent's screenshots of one screen show once; without it only identical bytes merge. */
  readonly fingerprint?: ImageFingerprint;
}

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
const WANTED_TYPES = ['user_prompt', 'assistant_message', 'tool_call_requested', 'tool_result'].map((type) =>
  Buffer.from(`"type":"${type}"`),
);
const READ_CHUNK = 1024 * 1024;
const HEAD_BYTES = 64 * 1024;
// A picture file's slices join only when each one is whole groups of four base64 characters.
invariant(ATTACHMENT_READ_CHUNK_CHARS % 4 === 0, 'a picture slice holds whole groups of three bytes');
/** A picture a message shows from a file is read up to this size; a larger one is not drawn. */
const PICTURE_MAX_BYTES = 32 * 1024 * 1024;
/** An image Electron cannot shrink is drawn whole up to this size. */
const WHOLE_THUMBNAIL_MAX_BYTES = 1536 * 1024;
/** One path segment: no separators, no dots. A leading `_` is the startup chat's `__unbound__`. */
const SAFE_SESSION_ID = /^[A-Za-z0-9_][A-Za-z0-9_-]{0,127}$/;

export class ChatMediaStore {
  private readonly sessionsDir: string;
  private readonly cacheDir: string;
  private readonly makeThumbnail: Thumbnailer;
  private readonly fingerprint: ImageFingerprint | undefined;
  private readonly loaded = new Map<string, Loaded>();
  private readonly queues = new Map<string, Promise<unknown>>();

  constructor(options: ChatMediaStoreOptions) {
    this.sessionsDir = options.sessionsDir ?? defaultSessionsDir();
    this.cacheDir = options.cacheDir ?? moxxyPath('cache', 'chat-media');
    this.makeThumbnail = options.thumbnail;
    this.fingerprint = options.fingerprint;
  }

  /** The chat's library, newest first, with the size of each linked file still on the disk. */
  async library(sessionId: string): Promise<ChatMediaEntry[]> {
    const entries = await this.serial(sessionId, async () =>
      (await this.catchUp(sessionId)).collector.entries(),
    );
    return Promise.all(entries.map(withFileSize));
  }

  async image(sessionId: string, id: string): Promise<ChatMediaImageData | null> {
    return this.serial(sessionId, () => this.readImage(sessionId, id));
  }

  /**
   * One slice of a library image from `offset` base64 characters. A picture
   * shown from a file is read only where the slice lies, so serving it holds
   * one slice in memory, however large the file and however many pictures the
   * chat reads at once.
   */
  async imageChunk(sessionId: string, id: string, offset: number): Promise<ChatMediaImageChunk | null> {
    return this.serial(sessionId, async () => {
      const found = await this.find(sessionId, id);
      if (!found || found.entry.item.kind !== 'image') return null;
      if (found.entry.file) return readPictureSlice(found.entry.file, found.entry.item.mediaType, offset);
      const image = await this.readImage(sessionId, id, found);
      if (!image) return null;
      return {
        mediaType: image.mediaType,
        data: image.base64.slice(offset, offset + ATTACHMENT_READ_CHUNK_CHARS),
        total: image.base64.length,
      };
    });
  }

  async thumbnail(sessionId: string, id: string): Promise<ChatMediaImageData | null> {
    return this.serial(sessionId, async () => {
      const image = await this.readImage(sessionId, id);
      if (!image) return null;
      const name = createHash('sha1').update(image.base64).digest('hex').slice(0, 20);
      const dir = path.join(this.sessionCache(sessionId), 'thumbs');
      for (const [ext, mediaType] of THUMB_TYPES) {
        const kept = await readFile(path.join(dir, `${name}.${ext}`)).catch(() => null);
        if (kept) return { mediaType, base64: kept.toString('base64') };
      }
      const bytes = Buffer.from(image.base64, 'base64');
      const small = await this.makeThumbnail(bytes, image.mediaType).catch(() => null);
      if (!small) return bytes.length <= WHOLE_THUMBNAIL_MAX_BYTES ? image : null;
      const ext = THUMB_TYPES.find(([, mediaType]) => mediaType === small.mediaType)?.[0];
      if (ext) {
        await mkdir(dir, { recursive: true });
        await writeFileAtomic(path.join(dir, `${name}.${ext}`), small.bytes);
      }
      return { mediaType: small.mediaType, base64: small.bytes.toString('base64') };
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

  /** Drop the index of every chat whose log is gone (a removed chat, from any surface). */
  async sweep(): Promise<void> {
    const names = await readdir(this.cacheDir).catch(() => [] as string[]);
    for (const name of names) {
      if (!SAFE_SESSION_ID.test(name)) continue;
      if (existsSync(path.join(this.sessionsDir, `${name}.jsonl`))) continue;
      await this.serial(name, async () => {
        this.loaded.delete(name);
        await rm(path.join(this.cacheDir, name), { recursive: true, force: true });
      });
    }
  }

  // ---------- reading the log -------------------------------------------------

  private async catchUp(sessionId: string): Promise<Loaded> {
    const log = this.logPath(sessionId);
    const info = await stat(log).catch(() => null);
    let current = this.loaded.get(sessionId) ?? (await this.readIndex(sessionId)) ?? this.fresh();
    if (!info) {
      current = this.fresh();
      this.loaded.set(sessionId, current);
      return current;
    }
    const head = await firstLineFingerprint(log);
    if (
      current.logSize > info.size ||
      (current.logSize > 0 && current.head !== head) ||
      (current.tail !== '' && current.tail !== (await fingerprintBefore(log, current.logSize)))
    )
      current = this.fresh();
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
    // A picture shown from a file is asked for by the address the message wrote.
    const wanted = id.startsWith('p:') ? pictureId(id.slice('p:'.length)) : id;
    return wanted ? (await this.catchUp(sessionId)).collector.find(wanted) : null;
  }

  /** Forget the chat's index, so the next look reads its log again. */
  private async rebuild(sessionId: string): Promise<void> {
    this.loaded.set(sessionId, this.fresh());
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
   * The picture a tile was listed with, or null. Its key names its bytes, so a
   * line that now holds another picture (the log was rewritten) rebuilds the
   * index, and the answer is still only ever that same picture.
   */
  private async readImage(
    sessionId: string,
    id: string,
    // A caller that has just looked the entry up passes it, so the log is not checked twice.
    known?: { readonly key: string; readonly entry: ChatMediaEntry },
  ): Promise<ChatMediaImageData | null> {
    const found = known ?? (await this.find(sessionId, id));
    if (!found || found.entry.item.kind !== 'image') return null;
    if (found.entry.file) return this.readPicture(found.entry.file, found.entry.item.mediaType);
    const image = await this.imageAt(sessionId, found.entry);
    if (image?.base64 === '') return null;
    if (image && imageKey(image.base64) === found.key) return image;
    await this.rebuild(sessionId);
    const again = await this.find(sessionId, id);
    if (!again || again.key !== found.key) return null;
    const reread = await this.imageAt(sessionId, again.entry);
    return reread?.base64 && imageKey(reread.base64) === again.key ? reread : null;
  }

  private async imageAt(sessionId: string, entry: ChatMediaEntry): Promise<ChatMediaImageData | null> {
    const event = await this.readEvent(sessionId, entry, false);
    if (event?.type === 'user_prompt') {
      const att = event.attachments?.[entry.index];
      return att && att.mediaType ? { mediaType: att.mediaType, base64: att.content } : null;
    }
    if (event?.type === 'tool_result') {
      const image = toolImagesOf(event.output)?.images[entry.index];
      return image ? { mediaType: image.mediaType, base64: image.base64 } : null;
    }
    return null;
  }

  /** A picture file a message showed, whole (for a small copy), while it is still a file of a size worth drawing. */
  private async readPicture(file: string, mediaType: string): Promise<ChatMediaImageData | null> {
    if (!(await pictureInfo(file))) return null;
    const bytes = await readFile(file).catch(() => null);
    return bytes ? { mediaType, base64: bytes.toString('base64') } : null;
  }

  private fresh(): Loaded {
    return {
      collector: new ChatMediaCollector(undefined, { fingerprint: this.fingerprint }),
      logSize: 0,
      head: '',
      tail: '',
    };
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
        collector: ChatMediaCollector.fromJSON(raw.state, { fingerprint: this.fingerprint }),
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
    if (!SAFE_SESSION_ID.test(sessionId))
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

const THUMB_TYPES: ReadonlyArray<readonly [string, string]> = [
  ['jpg', 'image/jpeg'],
  ['png', 'image/png'],
];

async function withFileSize(entry: ChatMediaEntry): Promise<ChatMediaEntry> {
  const { item } = entry;
  if (item.kind === 'image' && entry.file) {
    const info = await stat(entry.file).catch(() => null);
    return { ...entry, item: { ...item, bytes: info?.isFile() ? info.size : 0 } };
  }
  if (item.kind !== 'file' || item.path === null) return entry;
  const info = await stat(item.path).catch(() => null);
  return { ...entry, item: { ...item, bytes: info?.isFile() ? info.size : null } };
}



/** A picture file still on the disk and of a size worth drawing, or null. */
async function pictureInfo(file: string): Promise<{ readonly size: number; readonly mtimeMs: number } | null> {
  const info = await stat(file).catch(() => null);
  return info?.isFile() && info.size > 0 && info.size <= PICTURE_MAX_BYTES ? info : null;
}

/**
 * The slice of a picture file's base64 that starts at `offset` characters.
 * Four base64 characters are three bytes, so a slice that starts on a whole
 * group is the base64 of the bytes from `offset / 4 * 3`, and the slices join
 * to exactly the base64 of the whole file. Any other start is refused.
 */
async function readPictureSlice(file: string, mediaType: string, offset: number): Promise<ChatMediaImageChunk | null> {
  const info = await pictureInfo(file);
  if (!info || !Number.isSafeInteger(offset) || offset < 0 || offset % 4 !== 0) return null;
  const total = Math.ceil(info.size / 3) * 4;
  const start = (offset / 4) * 3;
  if (start >= info.size) return null;
  const length = Math.min((ATTACHMENT_READ_CHUNK_CHARS / 4) * 3, info.size - start);
  const handle = await open(file, 'r').catch(() => null);
  if (!handle) return null;
  try {
    const bytes = Buffer.alloc(length);
    const { bytesRead } = await handle.read(bytes, 0, length, start);
    if (bytesRead !== length) return null;
    return { mediaType, data: bytes.toString('base64'), total, version: `${info.size}:${info.mtimeMs}` };
  } finally {
    await handle.close();
  }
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
  if (!WANTED_TYPES.some((marker) => line.includes(marker))) return;
  const event = parseEvent(line);
  if (!event) return;
  // Attachment references already carry the digest and size needed by the index.
  collector.add(event.type === 'user_prompt' ? event : eventFromLogLine(event, at), { offset: at.offset, length: line.length });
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
