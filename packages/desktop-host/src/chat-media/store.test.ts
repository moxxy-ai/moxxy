import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { appendFile, mkdir, mkdtemp, readdir, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { EventLog, SessionPersistence } from '@moxxy/core';
import type { MoxxyEvent } from '@moxxy/sdk';
import { removeDir } from '@moxxy/vitest-preset/fs';
import { ATTACHMENT_READ_CHUNK_CHARS } from '@moxxy/sdk';
import { ChatMediaStore, type Thumbnailer } from './store';

const SESSION = '01JCHATMEDIA0000000000000A';

let root: string;
let sessionsDir: string;
let cacheDir: string;
let seq: number;

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'moxxy-chat-media-'));
  sessionsDir = path.join(root, 'sessions');
  cacheDir = path.join(root, 'cache', 'chat-media');
  await mkdir(sessionsDir, { recursive: true });
  seq = 0;
});

afterEach(async () => {
  await removeDir(root);
});

function event(body: Record<string, unknown>): MoxxyEvent {
  const n = seq++;
  return {
    id: `e${n}`,
    seq: n,
    ts: 1_000 + n,
    sessionId: SESSION,
    turnId: 't',
    source: 'model',
    ...body,
  } as unknown as MoxxyEvent;
}

const logPath = (): string => path.join(sessionsDir, `${SESSION}.jsonl`);

async function append(...events: MoxxyEvent[]): Promise<void> {
  await appendFile(logPath(), events.map((e) => `${JSON.stringify(e)}\n`).join(''));
}

const say = (content: string): MoxxyEvent =>
  event({ type: 'assistant_message', content, stopReason: 'end_turn' });
const png = (text: string): string => Buffer.from(text).toString('base64');

/** Stands in for Electron's image resizing at the host boundary. */
const halve: Thumbnailer = async (bytes) => ({
  mediaType: 'image/jpeg',
  bytes: bytes.subarray(0, Math.ceil(bytes.length / 2)),
});

const urls = async (store: ChatMediaStore): Promise<string[]> =>
  (await store.library(SESSION)).flatMap((entry) => (entry.item.kind === 'link' ? [entry.item.url] : []));

describe('ChatMediaStore', () => {
  it.each([true, false])('opens the restored file on the next try (initially present: %s)', async (present) => {
    const image = Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64');
    const base64 = image.toString('base64');
    const file = createHash('sha256').update(image).digest('hex') + '.gif';
    const dir = path.join(sessionsDir, SESSION + '.media');
    const target = path.join(dir, file);
    await mkdir(dir);
    await append(event({
      type: 'user_prompt', text: 'my picture',
      attachments: [{
        kind: 'image', name: 'picture.gif', mediaType: 'image/gif', content: '',
        omittedBytes: image.length, storedContent: { file, chars: base64.length },
      }],
    }));
    const store = new ChatMediaStore({ sessionsDir, cacheDir, thumbnail: async () => null });
    const expected = { mediaType: 'image/gif', base64 };
    if (present) {
      await writeFile(target, image);
      expect(await store.image(SESSION, 'a:0:0')).toEqual(expected);
      await rm(target);
    }
    expect((await store.library(SESSION)).map(entry => entry.item.id)).toEqual(['a:0:0']);
    expect(await store.image(SESSION, 'a:0:0')).toBeNull();
    expect(await store.thumbnail(SESSION, 'a:0:0')).toBeNull();
    await writeFile(target, image);
    expect(await store.image(SESSION, 'a:0:0')).toEqual(expected);
    expect(await store.thumbnail(SESSION, 'a:0:0')).toEqual(expected);
  });

  it('replaces extracted attachments after clearing a chat and reusing its sequence numbers', async () => {
    const attach = (text: string) =>
      event({
        type: 'user_prompt',
        text: '',
        attachments: [{ kind: 'file', name: 'report.txt', content: text }],
      });
    await append(attach('old'));
    const store = new ChatMediaStore({ sessionsDir, cacheDir, thumbnail: halve });
    const oldFile = await store.file(SESSION, 'a:0:0');
    expect(oldFile).not.toBeNull();
    seq = 0;
    await writeFile(logPath(), '');
    await append(attach('new report content'));
    const newFile = await store.file(SESSION, 'a:0:0');
    expect(newFile).not.toBeNull();
    expect(await readFile(newFile ?? '', 'utf8')).toBe('new report content');
  });

  it('recovers from a syntactically valid but malformed cached entry', async () => {
    await append(say('https://safe.example'));
    const store = new ChatMediaStore({ sessionsDir, cacheDir, thumbnail: halve });
    await store.library(SESSION);
    const indexPath = path.join(cacheDir, SESSION, 'index.json');
    const index = JSON.parse(await readFile(indexPath, 'utf8'));
    index.state.entries = [['bad', {}]];
    await writeFile(indexPath, JSON.stringify(index));
    expect(await urls(new ChatMediaStore({ sessionsDir, cacheDir, thumbnail: halve }))).toEqual([
      'https://safe.example/',
    ]);
  });
  it('reads a log once, then only what was appended since', async () => {
    await append(say('first https://one.example'));
    const store = new ChatMediaStore({ sessionsDir, cacheDir, thumbnail: halve });
    expect(await urls(store)).toEqual(['https://one.example/']);

    await append(
      event({ type: 'assistant_chunk', delta: 'https://chunk.example' }),
      say('then https://two.example'),
    );
    expect(await urls(store)).toEqual(['https://two.example/', 'https://one.example/']);

    const index = JSON.parse(await readFile(path.join(cacheDir, SESSION, 'index.json'), 'utf8')) as {
      logSize: number;
    };
    expect(index.logSize).toBe((await stat(logPath())).size);
  });

  it('keeps the index across restarts and goes on from it', async () => {
    await append(say('https://one.example'));
    await new ChatMediaStore({ sessionsDir, cacheDir, thumbnail: halve }).library(SESSION);
    await append(say('https://two.example'));
    expect(await urls(new ChatMediaStore({ sessionsDir, cacheDir, thumbnail: halve }))).toEqual([
      'https://two.example/',
      'https://one.example/',
    ]);
  });

  it('leaves a half-written last line for the next read', async () => {
    await append(say('https://one.example'));
    const half = JSON.stringify(say('https://two.example'));
    await appendFile(logPath(), half.slice(0, 20));
    const store = new ChatMediaStore({ sessionsDir, cacheDir, thumbnail: halve });
    expect(await urls(store)).toEqual(['https://one.example/']);
    await appendFile(logPath(), `${half.slice(20)}\n`);
    expect(await urls(store)).toEqual(['https://two.example/', 'https://one.example/']);
  });

  it('skips a corrupt line and keeps the rest', async () => {
    await append(say('https://one.example'));
    await appendFile(logPath(), '{"not json\n');
    await append(say('https://two.example'));
    expect(await urls(new ChatMediaStore({ sessionsDir, cacheDir, thumbnail: halve }))).toEqual([
      'https://two.example/',
      'https://one.example/',
    ]);
  });

  it('starts over when the chat was cleared, even once the new log outgrew the old one', async () => {
    await append(say('old https://old.example'));
    const store = new ChatMediaStore({ sessionsDir, cacheDir, thumbnail: halve });
    expect(await urls(store)).toEqual(['https://old.example/']);

    await writeFile(logPath(), '');
    seq = 0;
    await append(
      say(
        'a much longer new conversation about https://new.example and more words to grow past the old size',
      ),
    );
    expect(await urls(store)).toEqual(['https://new.example/']);
  });

  it('serves an image and a small copy of it, and keeps the copy', async () => {
    await append(
      event({ type: 'tool_call_requested', callId: 'c1', name: 'browser_capture', input: {} }),
      event({
        type: 'tool_result',
        callId: 'c1',
        ok: true,
        output: { mediaType: 'image/png', base64: png('0123456789') },
      }),
    );
    let made = 0;
    const store = new ChatMediaStore({
      sessionsDir,
      cacheDir,
      thumbnail: async (bytes, mediaType) => {
        made += 1;
        return halve(bytes, mediaType);
      },
    });
    const [entry] = await store.library(SESSION);
    expect(entry?.item.id).toBe('t:1:0');

    expect(await store.image(SESSION, 't:1:0')).toEqual({
      mediaType: 'image/png',
      base64: png('0123456789'),
    });
    expect(await store.thumbnail(SESSION, 't:1:0')).toEqual({
      mediaType: 'image/jpeg',
      base64: png('01234'),
    });
    expect(
      await new ChatMediaStore({ sessionsDir, cacheDir, thumbnail: halve }).thumbnail(SESSION, 't:1:0'),
    ).toEqual({
      mediaType: 'image/jpeg',
      base64: png('01234'),
    });
    expect(made).toBe(1);
  });

  it('keeps a tile and its picture together when the log was rewritten in place', async () => {
    const attach = (name: string, text: string) =>
      event({
        type: 'user_prompt',
        text: 'look',
        attachments: [{ kind: 'image', content: png(text), name, mediaType: 'image/gif' }],
      });
    await append(say('hello'), attach('alpha.gif', 'alpha'));
    const store = new ChatMediaStore({ sessionsDir, cacheDir, thumbnail: halve });
    const [tile] = await store.library(SESSION);
    expect(tile?.item).toMatchObject({ id: 'a:1:0', name: 'alpha.gif' });

    // A repair or another writer put a different picture on the same line:
    // same size, same first line, same sequence number.
    const before = (await stat(logPath())).size;
    seq = 0;
    await writeFile(logPath(), '');
    await append(say('hello'), attach('bravo.gif', 'bravo'));
    expect((await stat(logPath())).size).toBe(before);

    const [after] = await store.library(SESSION);
    expect(after?.item).toMatchObject({ id: 'a:1:0', name: 'bravo.gif' });
    expect(await store.image(SESSION, 'a:1:0')).toEqual({ mediaType: 'image/gif', base64: png('bravo') });
  });

  it('notices a log rewritten under the index once it grew past where the index stopped', async () => {
    const attach = (name: string, text: string) =>
      event({
        type: 'user_prompt',
        text: 'look',
        attachments: [{ kind: 'image', content: png(text), name, mediaType: 'image/gif' }],
      });
    await append(say('hello'), attach('alpha.gif', 'alpha'));
    const store = new ChatMediaStore({ sessionsDir, cacheDir, thumbnail: halve });
    expect((await store.library(SESSION)).map((e) => e.item.kind === 'image' && e.item.name)).toEqual(['alpha.gif']);

    seq = 0;
    await writeFile(logPath(), '');
    await append(say('hello'), attach('bravo.gif', 'bravo'), attach('carol.gif', 'carol'));

    expect((await store.library(SESSION)).map((e) => e.item.kind === 'image' && e.item.name)).toEqual([
      'carol.gif',
      'bravo.gif',
    ]);
    expect(await store.image(SESSION, 'a:1:0')).toEqual({ mediaType: 'image/gif', base64: png('bravo') });
  });

  it('draws a small image whole when it cannot be resized', async () => {
    await append(
      event({
        type: 'user_prompt',
        text: '',
        attachments: [{ kind: 'image', content: png('gif'), name: 'a.gif', mediaType: 'image/gif' }],
      }),
    );
    const store = new ChatMediaStore({ sessionsDir, cacheDir, thumbnail: async () => null });
    expect(await store.thumbnail(SESSION, 'a:0:0')).toEqual({ mediaType: 'image/gif', base64: png('gif') });
  });

  describe('an image Electron cannot shrink', () => {
    const big = randomBytes(1536 * 1024 + 3);
    /** Counts the images handed to Electron: one handed over was read whole first. */
    const counting = () => {
      const seen: string[] = [];
      const thumbnail: Thumbnailer = async (_bytes, mediaType) => {
        seen.push(mediaType);
        return null;
      };
      return { seen, thumbnail };
    };
    const onlyPngAndJpeg = (mediaType: string): boolean => mediaType === 'image/png' || mediaType === 'image/jpeg';

    it('answers no thumbnail for a large one without reading it, so the window can draw it', async () => {
      await append(
        event({
          type: 'user_prompt',
          text: '',
          attachments: [{ kind: 'image', content: big.toString('base64'), name: 'a.bmp', mediaType: 'image/bmp' }],
        }),
      );
      const { seen, thumbnail } = counting();
      const store = new ChatMediaStore({ sessionsDir, cacheDir, thumbnail, canThumbnail: onlyPngAndJpeg });
      expect(await store.thumbnail(SESSION, 'a:0:0')).toBeNull();
      expect(seen).toEqual([]);
    });

    it('answers no thumbnail for a large picture file without reading it', async () => {
      const picture = path.join(root, 'Scan.bmp');
      await writeFile(picture, big);
      await append(say(`![scan](${picture})`));
      const { seen, thumbnail } = counting();
      const store = new ChatMediaStore({ sessionsDir, cacheDir, thumbnail, canThumbnail: onlyPngAndJpeg });
      expect(await store.thumbnail(SESSION, `p:${picture}`)).toBeNull();
      expect(seen).toEqual([]);
    });

    it('still draws a small one whole', async () => {
      await append(
        event({
          type: 'user_prompt',
          text: '',
          attachments: [{ kind: 'image', content: png('gif'), name: 'a.gif', mediaType: 'image/gif' }],
        }),
      );
      const { thumbnail } = counting();
      const store = new ChatMediaStore({ sessionsDir, cacheDir, thumbnail, canThumbnail: onlyPngAndJpeg });
      expect(await store.thumbnail(SESSION, 'a:0:0')).toEqual({ mediaType: 'image/gif', base64: png('gif') });
    });

    it('still shrinks a large one of a type Electron reads', async () => {
      await append(
        event({
          type: 'user_prompt',
          text: '',
          attachments: [{ kind: 'image', content: big.toString('base64'), name: 'a.png', mediaType: 'image/png' }],
        }),
      );
      const { seen, thumbnail } = counting();
      const store = new ChatMediaStore({ sessionsDir, cacheDir, thumbnail, canThumbnail: onlyPngAndJpeg });
      await store.thumbnail(SESSION, 'a:0:0');
      expect(seen).toEqual(['image/png']);
    });
  });

  describe('the room thumbnails take', () => {
    const thumbsDir = (): string => path.join(cacheDir, SESSION, 'thumbs');
    /** Counts the thumbnails made: one made again was dropped from the disk. */
    const making = () => {
      const made: string[] = [];
      const thumbnail: Thumbnailer = async (bytes) => {
        made.push(bytes.toString());
        return { mediaType: 'image/jpeg', bytes: Buffer.from(`small ${bytes.toString()}`) };
      };
      return { made, thumbnail };
    };
    const attach = (...names: string[]) =>
      append(
        ...names.map((name) =>
          event({ type: 'user_prompt', text: '', attachments: [{ kind: 'image', content: png(name), name, mediaType: 'image/png' }] }),
        ),
      );
    /** The thumbnail written last, dated `seconds`, as if last shown then. */
    const dateNewest = async (seconds: number, before: ReadonlySet<string>) => {
      const added = (await readdir(thumbsDir())).filter((name) => !before.has(name));
      for (const name of added) await utimes(path.join(thumbsDir(), name), seconds, seconds);
    };
    const listed = async () => new Set(await readdir(thumbsDir()).catch(() => [] as string[]));

    it('drops the thumbnails shown longest ago once they take more than the limit', async () => {
      await attach('img-a', 'img-b', 'img-c', 'img-d');
      const { made, thumbnail } = making();
      // Room for three of them: each is "small img-x", 11 bytes.
      const store = new ChatMediaStore({ sessionsDir, cacheDir, thumbnail, thumbnailCacheBytes: 33 });
      for (const [at, id] of ['a:0:0', 'a:1:0', 'a:2:0', 'a:3:0'].entries()) {
        const before = await listed();
        await store.thumbnail(SESSION, id);
        await dateNewest(1_000 * (at + 1), before);
      }
      // a was shown again just now; b is now the one shown longest ago.
      await store.thumbnail(SESSION, 'a:0:0');
      await store.sweep();

      made.length = 0;
      for (const id of ['a:0:0', 'a:1:0', 'a:2:0', 'a:3:0']) await store.thumbnail(SESSION, id);
      expect(made).toEqual(['img-b']);
    });

    it('checks the room as thumbnails are written, not only at start', async () => {
      const names = Array.from({ length: 40 }, (_, n) => `img-${String(n).padStart(2, '0')}`);
      await attach(...names);
      const { thumbnail } = making();
      const store = new ChatMediaStore({ sessionsDir, cacheDir, thumbnail, thumbnailCacheBytes: 10 * 12 });
      for (let seq = 0; seq < names.length; seq++) await store.thumbnail(SESSION, `a:${seq}:0`);
      expect((await readdir(thumbsDir())).length).toBeLessThan(names.length);
    });
  });

  describe('a thumbnail the window drew', () => {
    const big = randomBytes(1536 * 1024 + 3);
    const onlyPngAndJpeg = (mediaType: string): boolean => mediaType === 'image/png' || mediaType === 'image/jpeg';
    /** Stands in for Electron: reads only what starts "drawing", and writes its own copy of it. */
    const electron = () => {
      const calls = { count: 0 };
      const thumbnail: Thumbnailer = async (bytes) => {
        calls.count += 1;
        if (!bytes.subarray(0, 7).equals(Buffer.from('drawing'))) return null;
        return { mediaType: 'image/jpeg', bytes: Buffer.concat([Buffer.from('host copy of '), bytes]) };
      };
      return { calls, thumbnail };
    };
    const drawing = Buffer.from('drawing of the scan');
    const hostCopy = { mediaType: 'image/jpeg', base64: Buffer.concat([Buffer.from('host copy of '), drawing]).toString('base64') };
    const storeWith = (thumbnail: Thumbnailer, extra: Partial<ConstructorParameters<typeof ChatMediaStore>[0]> = {}) =>
      new ChatMediaStore({ sessionsDir, cacheDir, thumbnail, canThumbnail: onlyPngAndJpeg, ...extra });
    const attachBmp = () =>
      append(
        event({
          type: 'user_prompt',
          text: '',
          attachments: [{ kind: 'image', content: big.toString('base64'), name: 'scan.bmp', mediaType: 'image/bmp' }],
        }),
      );

    it('keeps its own copy of it, and serves that after a restart without reading the image', async () => {
      await attachBmp();
      const first = electron();
      expect(await storeWith(first.thumbnail).saveThumbnail(SESSION, 'a:0:0', { bytes: drawing })).toBe(true);

      const restarted = electron();
      expect(await storeWith(restarted.thumbnail).thumbnail(SESSION, 'a:0:0')).toEqual(hostCopy);
      expect(restarted.calls.count).toBe(0);
    });

    it('keeps nothing it cannot read itself, nor anything too large', async () => {
      await attachBmp();
      const { thumbnail, calls } = electron();
      const store = storeWith(thumbnail);
      expect(await store.saveThumbnail(SESSION, 'a:0:0', { bytes: Buffer.from('<script>not a picture') })).toBe(false);
      const huge = Buffer.concat([Buffer.from('drawing'), Buffer.alloc(2 * 1024 * 1024)]);
      expect(await store.saveThumbnail(SESSION, 'a:0:0', { bytes: huge })).toBe(false);
      expect(calls.count).toBe(1);
      expect(await store.thumbnail(SESSION, 'a:0:0')).toBeNull();
    });

    it('keeps nothing for an image the host shrinks itself, or one the chat does not hold', async () => {
      await append(
        event({
          type: 'user_prompt',
          text: '',
          attachments: [{ kind: 'image', content: big.toString('base64'), name: 'a.png', mediaType: 'image/png' }],
        }),
      );
      const store = storeWith(electron().thumbnail);
      expect(await store.saveThumbnail(SESSION, 'a:0:0', { bytes: drawing })).toBe(false);
      expect(await store.saveThumbnail(SESSION, 'a:7:0', { bytes: drawing })).toBe(false);
      expect(await store.saveThumbnail(SESSION, `p:${path.join(root, 'elsewhere.bmp')}`, { bytes: drawing })).toBe(false);
    });

    it('keeps a drawing of a picture file only for the version it was drawn from', async () => {
      const picture = path.join(root, 'Scan.bmp');
      await writeFile(picture, big);
      await utimes(picture, 1_000, 1_000);
      await append(say(`![scan](${picture})`));
      const store = storeWith(electron().thumbnail);
      const versionOf = async () => {
        const [entry] = await store.library(SESSION);
        return entry?.item.kind === 'image' ? entry.item.version : undefined;
      };
      const drawnFrom = await versionOf();

      // The file changed while the window drew it.
      await writeFile(picture, Buffer.concat([big, Buffer.from('more')]));
      await utimes(picture, 2_000, 2_000);
      expect(await store.saveThumbnail(SESSION, `p:${picture}`, { version: drawnFrom, bytes: drawing })).toBe(false);
      expect(await store.saveThumbnail(SESSION, `p:${picture}`, { bytes: drawing })).toBe(false);

      expect(await store.saveThumbnail(SESSION, `p:${picture}`, { version: await versionOf(), bytes: drawing })).toBe(true);
      expect(await store.thumbnail(SESSION, `p:${picture}`)).toEqual(hostCopy);

      // Rewritten again: the kept drawing is of the old picture, so there is none.
      await writeFile(picture, big);
      await utimes(picture, 3_000, 3_000);
      expect(await store.thumbnail(SESSION, `p:${picture}`)).toBeNull();
    });
  });

  it('answers null for an id the chat does not hold', async () => {
    await append(say('nothing here'));
    const store = new ChatMediaStore({ sessionsDir, cacheDir, thumbnail: halve });
    expect(await store.image(SESSION, 't:0:0')).toBeNull();
    expect(await store.thumbnail(SESSION, 'a:9:0')).toBeNull();
    expect(await store.file(SESSION, 'a:9:0')).toBeNull();
  });

  it('writes an attached file out once under its own name, and points at a linked file where it is', async () => {
    await append(
      event({
        type: 'user_prompt',
        text: 'here',
        attachments: [
          {
            kind: 'document',
            content: png('%PDF-1.7'),
            name: '/Users/me/Umowa.pdf',
            mediaType: 'application/pdf',
          },
          { kind: 'file', content: 'plain notes', name: 'notes.txt' },
        ],
      }),
      say('Saved [it](/Users/me/report.pdf)'),
    );
    const store = new ChatMediaStore({ sessionsDir, cacheDir, thumbnail: halve });
    const pdf = await store.file(SESSION, 'a:0:0');
    expect(pdf && path.basename(pdf)).toBe('Umowa.pdf');
    expect(pdf && (await readFile(pdf, 'utf8'))).toBe('%PDF-1.7');
    const notes = await store.file(SESSION, 'a:0:1');
    expect(notes && (await readFile(notes, 'utf8'))).toBe('plain notes');
    expect(await store.file(SESSION, 'f:/Users/me/report.pdf')).toBe('/Users/me/report.pdf');
  });

  it('gives a linked file its size while it is on the disk', async () => {
    const real = path.join(root, 'real.txt');
    await writeFile(real, 'twelve bytes');
    await append(say(`[a](${real}) and [b](${path.join(root, 'gone.txt')})`));
    const library = await new ChatMediaStore({ sessionsDir, cacheDir, thumbnail: halve }).library(SESSION);
    expect(
      library.map((entry) => (entry.item.kind === 'file' ? [entry.item.name, entry.item.bytes] : null)),
    ).toEqual([
      ['gone.txt', null],
      ['real.txt', 12],
    ]);
  });

  it('names the version of a picture file, so a rewritten file is told apart', async () => {
    const picture = path.join(root, 'mockup.png');
    await writeFile(picture, 'first');
    await utimes(picture, 1_000, 1_000);
    await append(say(`![mockup](${picture})`));
    const store = new ChatMediaStore({ sessionsDir, cacheDir, thumbnail: halve });
    const versionOf = async () => {
      const [entry] = await store.library(SESSION);
      return entry?.item.kind === 'image' ? entry.item.version : 'not an image';
    };
    const first = await versionOf();
    expect(first).toEqual(expect.any(String));

    await writeFile(picture, 'second');
    await utimes(picture, 2_000, 2_000);
    const second = await versionOf();
    expect(second).toEqual(expect.any(String));
    expect(second).not.toBe(first);
    // The same version the slices of the file name.
    expect((await store.imageChunk(SESSION, `p:${picture}`, 0))?.version).toBe(second);
  });

  it('lists a picture a message shows from a file on the disk, and serves it for the chat to draw', async () => {
    const folder = path.join(root, 'Moxxy Film');
    await mkdir(folder);
    const picture = path.join(folder, 'Rozmowa.png');
    const bytes = Buffer.from('a picture of the conversation');
    await writeFile(picture, bytes);
    await append(say(`Here is the mockup:\n\n![Group chat](<${picture}>)`));
    const store = new ChatMediaStore({ sessionsDir, cacheDir, thumbnail: halve });

    const library = await store.library(SESSION);
    expect(library.map((entry) => entry.item)).toEqual([
      expect.objectContaining({ kind: 'image', owner: 'agent', name: 'Rozmowa.png', mediaType: 'image/png', bytes: bytes.length }),
    ]);
    const id = library[0]!.item.id;
    expect(await store.image(SESSION, id)).toEqual({ mediaType: 'image/png', base64: bytes.toString('base64') });
    expect(await store.thumbnail(SESSION, id)).not.toBeNull();
    // The chat names the picture by the address it was written with.
    const escaped = `p:${picture.replaceAll(' ', '%20')}`;
    expect(await store.image(SESSION, escaped)).toEqual({ mediaType: 'image/png', base64: bytes.toString('base64') });
    expect(await store.image(SESSION, `p:file://${picture.replaceAll(' ', '%20')}`)).toEqual({ mediaType: 'image/png', base64: bytes.toString('base64') });
  });

  it('serves only pictures the chat showed, and only image files', async () => {
    const shown = path.join(root, 'shown.png');
    const secret = path.join(root, 'secret.png');
    const notes = path.join(root, 'notes.txt');
    await writeFile(shown, 'shown');
    await writeFile(secret, 'never shown');
    await writeFile(notes, 'text');
    await append(say(`![a](${shown}) ![b](${notes}) [link only](${secret})`));
    const store = new ChatMediaStore({ sessionsDir, cacheDir, thumbnail: halve });

    expect(await store.image(SESSION, `p:${secret}`)).toBeNull();
    expect(await store.image(SESSION, `p:${notes}`)).toBeNull();
    expect(await store.image(SESSION, `p:${shown}`)).not.toBeNull();
    const kinds = (await store.library(SESSION)).map((entry) => [entry.item.kind, path.basename(entry.item.kind === 'link' ? entry.item.url : (entry.item.name ?? ''))]);
    expect(kinds).toContainEqual(['image', 'shown.png']);
    expect(kinds).not.toContainEqual(['image', 'notes.txt']);
  });

  it('serves a shown picture again after its file is rewritten', async () => {
    const picture = path.join(root, 'mockup.png');
    await writeFile(picture, 'first version');
    await append(say(`![mockup](${picture})`));
    const store = new ChatMediaStore({ sessionsDir, cacheDir, thumbnail: halve });
    expect(await store.image(SESSION, `p:${picture}`)).toEqual({ mediaType: 'image/png', base64: png('first version') });
    await writeFile(picture, 'other version');
    await utimes(picture, new Date(), new Date(Date.now() + 5_000));
    expect(await store.image(SESSION, `p:${picture}`)).toEqual({ mediaType: 'image/png', base64: png('other version') });
  });

  it('serves a shown picture in slices that join to its exact bytes, two pictures read in turns', async () => {
    // Two slices and a remainder, and a size that is not a multiple of three.
    const sizes = [(ATTACHMENT_READ_CHUNK_CHARS / 4) * 3 * 2 + 1, 1234];
    const pictures = await Promise.all(
      sizes.map(async (size, i) => {
        const file = path.join(root, `mockup-${i}.png`);
        const bytes = randomBytes(size);
        await writeFile(file, bytes);
        return { id: `p:${file}`, file, base64: bytes.toString('base64') };
      }),
    );
    await append(say(pictures.map((p) => `![m](${p.file})`).join('\n\n')));
    const store = new ChatMediaStore({ sessionsDir, cacheDir, thumbnail: halve });
    const got = pictures.map(() => '');
    for (let round = 0; got.some((g, i) => g.length < pictures[i]!.base64.length); round++) {
      expect(round).toBeLessThan(10);
      for (const [i, picture] of pictures.entries()) {
        if (got[i]!.length >= picture.base64.length) continue;
        const chunk = await store.imageChunk(SESSION, picture.id, got[i]!.length);
        expect(chunk).toMatchObject({ mediaType: 'image/png', total: picture.base64.length });
        expect(chunk!.data.length).toBeLessThanOrEqual(ATTACHMENT_READ_CHUNK_CHARS);
        got[i] += chunk!.data;
      }
    }
    expect(got).toEqual(pictures.map((p) => p.base64));
  });

  it('names the version of a picture file, so a reader notices it changed between slices', async () => {
    const picture = path.join(root, 'changing.png');
    await writeFile(picture, randomBytes((ATTACHMENT_READ_CHUNK_CHARS / 4) * 3 + 10));
    await append(say(`![m](${picture})`));
    const store = new ChatMediaStore({ sessionsDir, cacheDir, thumbnail: halve });
    const first = await store.imageChunk(SESSION, `p:${picture}`, 0);
    expect(first?.version).toEqual(expect.any(String));
    await writeFile(picture, randomBytes((ATTACHMENT_READ_CHUNK_CHARS / 4) * 3 + 10));
    await utimes(picture, new Date(), new Date(Date.now() + 5_000));
    const second = await store.imageChunk(SESSION, `p:${picture}`, ATTACHMENT_READ_CHUNK_CHARS);
    expect(second?.version).not.toBe(first?.version);
  });

  it('refuses a slice that does not start on a whole group of bytes', async () => {
    const picture = path.join(root, 'odd.png');
    await writeFile(picture, randomBytes(100));
    await append(say(`![m](${picture})`));
    const store = new ChatMediaStore({ sessionsDir, cacheDir, thumbnail: halve });
    expect(await store.imageChunk(SESSION, `p:${picture}`, 3)).toBeNull();
    expect(await store.imageChunk(SESSION, `p:${picture}`, 1_000_000)).toBeNull();
  });

  it('serves an image kept in the log in slices too', async () => {
    const base64 = png('a screenshot');
    await append(event({ type: 'tool_call_requested', callId: 'c', name: 'view_image', input: {} }), event({ type: 'tool_result', callId: 'c', ok: true, output: { mediaType: 'image/png', base64 } }));
    const store = new ChatMediaStore({ sessionsDir, cacheDir, thumbnail: halve });
    expect(await store.imageChunk(SESSION, 't:1:0', 0)).toEqual({ mediaType: 'image/png', data: base64, total: base64.length });
  });

  it('answers null for a shown picture that is no longer on the disk', async () => {
    const picture = path.join(root, 'gone.png');
    await writeFile(picture, 'soon gone');
    await append(say(`![gone](${picture})`));
    const store = new ChatMediaStore({ sessionsDir, cacheDir, thumbnail: halve });
    expect(await store.image(SESSION, `p:${picture}`)).not.toBeNull();
    await rm(picture);
    expect(await store.image(SESSION, `p:${picture}`)).toBeNull();
    expect(await store.thumbnail(SESSION, `p:${picture}`)).toBeNull();
  });

  it("reads the startup chat, whose id is '__unbound__'", async () => {
    await appendFile(path.join(sessionsDir, '__unbound__.jsonl'), `${JSON.stringify(say('https://one.example'))}\n`);
    const store = new ChatMediaStore({ sessionsDir, cacheDir, thumbnail: halve });
    expect((await store.library('__unbound__')).map((entry) => entry.item.id)).toEqual(['l:https://one.example/']);
  });

  it('refuses a session id that could leave the sessions folder', async () => {
    const store = new ChatMediaStore({ sessionsDir, cacheDir, thumbnail: halve });
    await expect(store.library('../../etc')).rejects.toThrow();
  });

  it('forgets the index of a chat whose log is gone', async () => {
    await append(say('https://one.example'));
    const store = new ChatMediaStore({ sessionsDir, cacheDir, thumbnail: halve });
    await store.library(SESSION);
    await rm(logPath());
    await store.sweep();
    expect(existsSync(path.join(cacheDir, SESSION))).toBe(false);
    expect(await readdir(cacheDir)).toEqual([]);
  });

  it('shows and opens pictures the conversation keeps in files of their own', async () => {
    const quiet = { debug() {}, info() {}, warn() {}, error() {}, child: () => quiet };
    const log = new EventLog();
    const persistence = new SessionPersistence({ sessionId: SESSION as never, cwd: '/tmp/p', dir: sessionsDir, logger: quiet });
    persistence.attach(log);
    const [shot, more, photo] = [0, 1, 2].map(() => randomBytes(40 * 1024).toString('base64'));
    await log.append({ type: 'tool_call_requested', sessionId: SESSION, turnId: 't', source: 'model', callId: 'c1', name: 'browser_capture', input: {} } as never);
    await log.append({
      type: 'tool_result',
      sessionId: SESSION,
      turnId: 't',
      source: 'tool',
      callId: 'c1',
      ok: true,
      output: { mediaType: 'image/png', base64: shot, moreImages: [{ mediaType: 'image/png', base64: more }] },
    } as never);
    await log.append({
      type: 'user_prompt',
      sessionId: SESSION,
      turnId: 't2',
      source: 'user',
      text: 'and this one',
      attachments: [{ kind: 'image', content: photo, name: 'photo.png', mediaType: 'image/png' }],
    } as never);
    await persistence.settleWrites();
    await persistence.flush();
    expect(await readFile(logPath(), 'utf8')).not.toContain(shot);

    const store = new ChatMediaStore({ sessionsDir, cacheDir, thumbnail: halve });
    const library = await store.library(SESSION);

    expect(library.map((entry) => entry.item.id)).toEqual(['a:2:0', 't:1:1', 't:1:0']);
    expect(await store.image(SESSION, 't:1:0')).toEqual({ mediaType: 'image/png', base64: shot });
    expect(await store.image(SESSION, 't:1:1')).toEqual({ mediaType: 'image/png', base64: more });
    expect(await store.image(SESSION, 'a:2:0')).toEqual({ mediaType: 'image/png', base64: photo });
  });
});
