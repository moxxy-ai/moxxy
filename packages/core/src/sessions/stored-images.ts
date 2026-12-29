/**
 * Pictures in a session log, kept out of memory.
 *
 * Screenshots and attached pictures are most of a long conversation's log (one
 * 1.1 GB log was 860 MB of tool screenshots), and a restored conversation used
 * to hold every one of them as a string. Readers never needed them all: the
 * model sees the newest, a client draws a page, Media opens one.
 *
 * - An old log keeps its pictures inline as base64. A restored tool picture
 *   is read from its place in the log when something reads it, and checked
 *   against a checksum taken when the line was read, so a log changed under it
 *   reads as no picture rather than another one.
 * - A new picture is written once to `<sessions>/<id>.media/<sha256>.<ext>`,
 *   with its original bytes, before the line that names it is appended. On
 *   restore it is read from that file on demand (an attached picture at once:
 *   the model budget weighs every attachment on every request).
 *
 * Every reader keeps getting the event it always got: the restored object has
 * the same keys in the same order, and `base64` / `data` / `content` give the
 * same string, so `JSON.stringify` of it is the line as it was first written.
 *
 * On disk a stored picture's string is replaced, in place, by
 * `storedBase64` / `storedData` (`{ file, chars }`); an attachment keeps an
 * empty `content` and gains `storedContent` and `omittedBytes`. An older
 * Moxxy reading such a line finds no picture there: its model sees the text
 * of the result, or the "attached earlier" note, never an empty image.
 */

import { createHash } from 'node:crypto';
import { closeSync, openSync, promises as fs, readFileSync, readSync, statSync } from 'node:fs';
import * as path from 'node:path';
import { crc32 } from 'node:zlib';
import { isWorkingScreenshot, LAZY_STRING_LENGTHS, type MoxxyEvent } from '@moxxy/sdk';
import { ensurePrivateDir, PRIVATE_FILE_MODE, writeFileAtomic } from '@moxxy/sdk/server';
import type { Logger } from '../logger.js';

/** A picture under this many base64 characters stays where it is: it costs less to keep than to look up. */
export const STORED_IMAGE_MIN_CHARS = 16 * 1024;

/** The folder a session keeps its pictures in, beside its log. */
export function mediaDirOf(dir: string, sessionId: string): string {
  return path.join(dir, `${sessionId}.media`);
}

/** What a log line says in place of a stored picture's base64. */
interface StoredRef {
  readonly file: string;
  readonly chars: number;
  /** A working screenshot: its file is deleted once a finished turn closes it, so a missing file is expected. */
  readonly working?: true;
}

/** Where a restored picture's base64 is read from. */
type Source =
  | { readonly kind: 'log'; readonly file: string; readonly offset: number; readonly length: number; readonly crc: number }
  | { readonly kind: 'media'; readonly dir: string; readonly ref: StoredRef };

/** One line of a log, as {@link eventFromLogLine} needs it. */
export interface LogLineAt {
  /** The log file, for a picture read back from its place in it. */
  readonly logPath: string;
  /**
   * The line's bytes and where they start in the file. Without them an inline
   * picture stays the string it was parsed as: for a reader that holds the
   * event only briefly, reading it back from the disk would cost twice.
   */
  readonly bytes?: Buffer;
  readonly offset: number;
  readonly mediaDir: string;
  readonly logger?: Logger;
}

const STORED_KEY = { base64: 'storedBase64', data: 'storedData', content: 'storedContent' } as const;
type Slot = keyof typeof STORED_KEY;

/** Restored holders and where each of their pictures comes from. */
const origins = new WeakMap<object, Map<Slot, Source>>();

const STORED_FILE = /^[0-9a-f]{64}\.[a-z0-9]{1,8}$/;

// ---- reading ----------------------------------------------------------------

/**
 * The event a log line holds, with its pictures read on demand. `event` is the
 * parsed line, already known to be event-shaped; returned unchanged when it
 * holds no picture worth keeping apart.
 */
export function eventFromLogLine(event: MoxxyEvent, at: LogLineAt): MoxxyEvent {
  if (event.type === 'tool_result') {
    const output = toolOutputFromDisk(event.output, at);
    return output === event.output ? event : ({ ...event, output } as MoxxyEvent);
  }
  if (event.type === 'user_prompt' && Array.isArray(event.attachments)) {
    let changed = false;
    const attachments = event.attachments.map((att) => {
      const restored = attachmentFromDisk(att as unknown, at);
      if (restored !== att) changed = true;
      return restored;
    });
    return changed ? ({ ...event, attachments } as MoxxyEvent) : event;
  }
  return event;
}

function toolOutputFromDisk(output: unknown, at: LogLineAt): unknown {
  if (!isRecord(output) || typeof output['mediaType'] !== 'string') return output;
  const replace: Record<string, unknown> = {};
  const more = output['moreImages'];
  if (Array.isArray(more)) {
    const restored = more.map((item: unknown) =>
      isRecord(item) && typeof item['mediaType'] === 'string' ? lazyHolder(item, 'base64', at) : item,
    );
    if (restored.some((item, i) => item !== more[i])) replace['moreImages'] = restored;
  }
  return lazyHolder(output, output['type'] === 'image' ? 'data' : 'base64', at, replace);
}

/** An attached picture from its own file, at once; the line as it is when the file cannot be read. */
function attachmentFromDisk(att: unknown, at: LogLineAt): unknown {
  if (!isRecord(att)) return att;
  const ref = storedRefOf(att[STORED_KEY.content]);
  if (!ref) return att;
  const source: Source = { kind: 'media', dir: at.mediaDir, ref };
  const content = readSource(source, at.logger);
  if (content === '') return att;
  const restored: Record<string, unknown> = {};
  for (const key of Object.keys(att)) {
    if (key === STORED_KEY.content || key === 'omittedBytes') continue;
    restored[key] = key === 'content' ? content : att[key];
  }
  origins.set(restored, new Map([['content', source]]));
  return restored;
}

/**
 * `holder` with its picture at `slot` read on demand, its keys in the same
 * order; `holder` itself when it has nothing to keep apart and nothing in
 * `replace`.
 */
function lazyHolder(
  holder: Record<string, unknown>,
  slot: Slot,
  at: LogLineAt,
  replace: Record<string, unknown> = {},
): Record<string, unknown> {
  const source = sourceOf(holder, slot, at);
  if (!source && Object.keys(replace).length === 0) return holder;
  // Only the logger goes into the getter: `at` holds the whole line's bytes.
  const logger = at.logger;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(holder)) {
    if (source && (key === slot || key === STORED_KEY[slot])) {
      Object.defineProperty(out, slot, {
        enumerable: true,
        configurable: true,
        get: () => readSource(source, logger),
      });
      continue;
    }
    out[key] = key in replace ? replace[key] : holder[key];
  }
  if (source) {
    origins.set(out, new Map([[slot, source]]));
    // Sizing the result (elision, context estimates) must not read the picture.
    Object.defineProperty(out, LAZY_STRING_LENGTHS, {
      value: { [slot]: source.kind === 'log' ? source.length : source.ref.chars },
    });
  }
  return out;
}

function sourceOf(holder: Record<string, unknown>, slot: Slot, at: LogLineAt): Source | null {
  const ref = storedRefOf(holder[STORED_KEY[slot]]);
  if (ref) return { kind: 'media', dir: at.mediaDir, ref };
  const value = holder[slot];
  if (!at.bytes || typeof value !== 'string' || value.length < STORED_IMAGE_MIN_CHARS) return null;
  // Base64 is ASCII and JSON writes it unescaped, so its bytes are in the line
  // as they are. Any place holding the same bytes holds the same picture.
  const index = at.bytes.indexOf(value, 0, 'latin1');
  if (index === -1) return null;
  return { kind: 'log', file: at.logPath, offset: at.offset + index, length: value.length, crc: crc32(value) };
}

function storedRefOf(value: unknown): StoredRef | null {
  if (!isRecord(value)) return null;
  const { file, chars, working } = value;
  if (typeof file !== 'string' || typeof chars !== 'number' || !Number.isSafeInteger(chars) || chars < 0) return null;
  return working === true ? { file, chars, working } : { file, chars };
}

/** Recently read pictures, so one reader asking twice (a size, then the bytes) reads the disk once. */
const recent = new Map<string, string>();
const RECENT_MAX_CHARS = 32 * 1024 * 1024;
let recentChars = 0;

/**
 * The file (`<sha256>.<ext>`) a picture of a log line is kept in, from the
 * line alone: it names the picture without reading it, also once the file is
 * gone. Undefined for a picture inside the line.
 */
export function storedPictureFile(picture: unknown): string | undefined {
  if (!isRecord(picture)) return undefined;
  for (const key of Object.values(STORED_KEY)) {
    const ref = storedRefOf(picture[key]);
    if (ref && STORED_FILE.test(ref.file)) return ref.file;
  }
  return undefined;
}

function sourceCacheKey(source: Source): string | null {
  if (source.kind === 'log') return `${source.file}\0${source.offset}\0${source.crc}`;
  if (!STORED_FILE.test(source.ref.file)) return null;
  const file = path.join(source.dir, source.ref.file);
  // A removed or replaced picture must not still open from the previous click's cache.
  const info = statSync(file);
  return `${file}\0${source.ref.chars}\0${info.ino}\0${info.size}\0${info.mtimeMs}\0${info.ctimeMs}`;
}

function readSource(source: Source, logger: Logger | undefined): string {
  let key: string | null = null;
  let value: string | null;
  try {
    key = sourceCacheKey(source);
    const cached = key === null ? undefined : recent.get(key);
    if (key !== null && cached !== undefined) {
      recent.delete(key);
      recent.set(key, cached);
      return cached;
    }
    value = source.kind === 'log' ? readFromLog(source) : readFromMedia(source);
  } catch (err) {
    // A closed working screenshot's file is deleted on purpose: no picture, nothing to warn about.
    if (source.kind === 'media' && source.ref.working && (err as NodeJS.ErrnoException).code === 'ENOENT') return '';
    value = null;
  }
  if (value === null) {
    logger?.warn('a picture of this conversation could not be read; it is left out', {
      ...(source.kind === 'log' ? { path: source.file, offset: source.offset } : { path: path.join(source.dir, source.ref.file) }),
    });
    return '';
  }
  if (key !== null) remember(key, value);
  return value;
}

function readFromLog(source: Extract<Source, { kind: 'log' }>): string | null {
  const bytes = Buffer.alloc(source.length);
  // Opened for each read and closed at once: a held handle would stop a
  // repair from replacing the log on Windows.
  const fd = openSync(source.file, 'r');
  let read: number;
  try {
    read = readSync(fd, bytes, 0, source.length, source.offset);
  } finally {
    closeSync(fd);
  }
  if (read !== source.length || crc32(bytes) !== source.crc) return null;
  return bytes.toString('latin1');
}

function readFromMedia(source: Extract<Source, { kind: 'media' }>): string | null {
  const { file, chars } = source.ref;
  if (!STORED_FILE.test(file)) return null;
  const bytes = readFileSync(path.join(source.dir, file));
  if (sha256(bytes) !== file.slice(0, 64)) return null;
  const base64 = bytes.toString('base64');
  return base64.length === chars ? base64 : null;
}

function remember(key: string, value: string): void {
  if (value.length > RECENT_MAX_CHARS) return;
  recent.set(key, value);
  recentChars += value.length;
  for (const [oldest, kept] of recent) {
    if (recentChars <= RECENT_MAX_CHARS) break;
    recent.delete(oldest);
    recentChars -= kept.length;
  }
}

// ---- writing ----------------------------------------------------------------

interface PictureSlot {
  readonly holder: Record<string, unknown>;
  readonly slot: Slot;
  readonly mediaType: string;
  /** Part of a working screenshot result (see the SDK's `working-screenshots.ts`). */
  readonly working: boolean;
}

/** Every picture of an event that could be kept apart, where it sits. */
function pictureSlots(event: MoxxyEvent): PictureSlot[] {
  const slots: PictureSlot[] = [];
  if (event.type === 'tool_result') {
    const output = event.output;
    if (!isRecord(output) || typeof output['mediaType'] !== 'string') return slots;
    const working = event.ok && isWorkingScreenshot(output);
    slots.push({ holder: output, slot: output['type'] === 'image' ? 'data' : 'base64', mediaType: output['mediaType'], working });
    const more = output['moreImages'];
    if (Array.isArray(more)) {
      for (const item of more as unknown[]) {
        if (isRecord(item) && typeof item['mediaType'] === 'string') {
          slots.push({ holder: item, slot: 'base64', mediaType: item['mediaType'], working });
        }
      }
    }
  } else if (event.type === 'user_prompt' && Array.isArray(event.attachments)) {
    for (const att of event.attachments as unknown[]) {
      if (isRecord(att) && att['kind'] === 'image' && typeof att['mediaType'] === 'string') {
        slots.push({ holder: att, slot: 'content', mediaType: att['mediaType'], working: false });
      }
    }
  }
  return slots;
}

/** The stored file a restored picture already has in `mediaDir`, if any. */
function storedIn(holder: object, slot: Slot, mediaDir: string): StoredRef | null {
  const source = origins.get(holder)?.get(slot);
  return source?.kind === 'media' && source.dir === mediaDir ? source.ref : null;
}

/**
 * Write each picture of `event` that is not in `mediaDir` yet to a file of its
 * own there, and say which string went to which file. A picture whose base64
 * would not come back byte for byte from its bytes stays inline.
 */
export async function storePictures(event: MoxxyEvent, mediaDir: string): Promise<ReadonlyMap<string, StoredRef>> {
  const stored = new Map<string, StoredRef>();
  for (const { holder, slot, mediaType, working } of pictureSlots(event)) {
    if (storedIn(holder, slot, mediaDir)) continue;
    const base64 = holder[slot];
    // A working screenshot goes to a file whatever its size: only a file can be deleted once it is closed.
    if (typeof base64 !== 'string' || base64 === '' || (!working && base64.length < STORED_IMAGE_MIN_CHARS) || stored.has(base64)) continue;
    const bytes = Buffer.from(base64, 'base64');
    if (bytes.toString('base64') !== base64) continue;
    const file = `${sha256(bytes)}.${extensionOf(mediaType)}`;
    const target = path.join(mediaDir, file);
    const existing = await fs.stat(target).catch(() => null);
    if (!existing || existing.size !== bytes.length) {
      await ensurePrivateDir(mediaDir);
      await writeFileAtomic(target, bytes, { mode: PRIVATE_FILE_MODE });
    }
    stored.set(base64, working ? { file, chars: base64.length, working } : { file, chars: base64.length });
  }
  return stored;
}

/**
 * The event as its log line holds it: each picture already stored in
 * `mediaDir`, or named in `stored`, as a reference; everything else as it is.
 * `event` itself when no picture is stored, so its line is what it always was.
 */
export function diskForm(event: MoxxyEvent, mediaDir: string, stored: ReadonlyMap<string, StoredRef> = new Map()): MoxxyEvent {
  const refs = new Map<object, StoredRef>();
  for (const { holder, slot } of pictureSlots(event)) {
    const known = storedIn(holder, slot, mediaDir);
    const value = known ? null : holder[slot];
    const ref = known ?? (typeof value === 'string' ? stored.get(value) : undefined);
    if (ref) refs.set(holder, ref);
  }
  if (refs.size === 0) return event;
  if (event.type === 'tool_result') {
    const output = event.output as Record<string, unknown>;
    const more = output['moreImages'];
    const replace: Record<string, unknown> = {};
    if (Array.isArray(more) && more.some((item: unknown) => isRecord(item) && refs.has(item))) {
      replace['moreImages'] = more.map((item: unknown) => {
        const ref = isRecord(item) ? refs.get(item) : undefined;
        return ref && isRecord(item) ? withRef(item, 'base64', ref) : item;
      });
    }
    const slot: Slot = output['type'] === 'image' ? 'data' : 'base64';
    const ref = refs.get(output);
    const base = ref ? withRef(output, slot, ref) : { ...output };
    return { ...event, output: { ...base, ...replace } } as MoxxyEvent;
  }
  if (event.type === 'user_prompt' && event.attachments) {
    const attachments = event.attachments.map((att) => {
      const ref = refs.get(att);
      if (!ref) return att;
      const bytes = Math.floor((ref.chars * 3) / 4) - padding(String((att as unknown as Record<string, unknown>)['content']));
      return { ...att, content: '', [STORED_KEY.content]: ref, omittedBytes: bytes };
    });
    return { ...event, attachments } as MoxxyEvent;
  }
  return event;
}

/**
 * The files in `mediaDir` an event's pictures are kept in: read from a restored
 * event's origins, or from the references of an event in its disk form.
 */
export function storedFilesOf(event: MoxxyEvent, mediaDir: string): string[] {
  const files: string[] = [];
  for (const { holder, slot } of pictureSlots(event)) {
    const ref = storedIn(holder, slot, mediaDir) ?? storedRefOf(holder[STORED_KEY[slot]]);
    if (ref && STORED_FILE.test(ref.file) && !files.includes(ref.file)) files.push(ref.file);
  }
  return files;
}

/** `holder` with its string at `slot` replaced, in the same place, by the reference. */
function withRef(holder: Record<string, unknown>, slot: Slot, ref: StoredRef): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(holder)) {
    if (key === slot) out[STORED_KEY[slot]] = ref;
    else out[key] = holder[key];
  }
  return out;
}

function padding(base64: string): number {
  return base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
}

const EXTENSIONS: Readonly<Record<string, string>> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/bmp': 'bmp',
  'image/tiff': 'tif',
  'image/heic': 'heic',
  'image/avif': 'avif',
  'image/svg+xml': 'svg',
};

function extensionOf(mediaType: string): string {
  return EXTENSIONS[mediaType.toLowerCase()] ?? 'img';
}

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
