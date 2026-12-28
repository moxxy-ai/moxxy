import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { appendFile, mkdir, mkdtemp, readdir, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { EventLog, SessionPersistence } from '@moxxy/core';
import type { MoxxyEvent } from '@moxxy/sdk';
import { readChatMediaLink } from '@moxxy/desktop-ipc-contract';
import { removeDir } from '@moxxy/vitest-preset/fs';
import { ChatMediaStore } from './store';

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

/** An image as the window gets it whole, or null when there is none to serve. */
async function wholeOf(store: ChatMediaStore, id: string): Promise<{ mediaType: string; base64: string } | null> {
  const whole = await store.whole(SESSION, id);
  if (!whole) return null;
  const bytes = 'path' in whole ? await readFile(whole.path).catch(() => null) : whole.bytes;
  return bytes && { mediaType: whole.mediaType, base64: bytes.toString('base64') };
}

const JPEG = Buffer.from([0xff, 0xd8, 0xff]);
/** A thumbnail as the window hands it over. */
const drawing = (words = 'a small copy', extra: Record<string, unknown> = {}) => ({
  whole: { width: 3840, height: 2160 },
  mediaType: 'image/jpeg',
  bytes: Buffer.concat([JPEG, Buffer.from(words)]),
  ...extra,
});
const imageItem = async (store: ChatMediaStore, id: string) => {
  const item = (await store.library(SESSION)).find((entry) => entry.item.id === id)?.item;
  return item?.kind === 'image' ? item : null;
};
/** The bytes behind an image's thumbnail address. */
async function small(store: ChatMediaStore, id: string): Promise<Buffer | null> {
  const target = readChatMediaLink((await imageItem(store, id))?.thumbnail?.src ?? '');
  const file = target?.part === 'small' ? await store.thumbnailFile(SESSION, target.file) : null;
  return file && readFile(file.path);
}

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
    const store = new ChatMediaStore({ sessionsDir, cacheDir });
    const expected = { mediaType: 'image/gif', base64 };
    if (present) {
      await writeFile(target, image);
      expect(await wholeOf(store, 'a:0:0')).toEqual(expected);
      await rm(target);
    }
    expect((await store.library(SESSION)).map(entry => entry.item.id)).toEqual(['a:0:0']);
    expect(await wholeOf(store, 'a:0:0')).toBeNull();
    await writeFile(target, image);
    expect(await wholeOf(store, 'a:0:0')).toEqual(expected);
  });

  it('replaces extracted attachments after clearing a chat and reusing its sequence numbers', async () => {
    const attach = (text: string) =>
      event({
        type: 'user_prompt',
        text: '',
        attachments: [{ kind: 'file', name: 'report.txt', content: text }],
      });
    await append(attach('old'));
    const store = new ChatMediaStore({ sessionsDir, cacheDir });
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
    const store = new ChatMediaStore({ sessionsDir, cacheDir });
    await store.library(SESSION);
    const indexPath = path.join(cacheDir, SESSION, 'index.json');
    const index = JSON.parse(await readFile(indexPath, 'utf8'));
    index.state.entries = [['bad', {}]];
    await writeFile(indexPath, JSON.stringify(index));
    expect(await urls(new ChatMediaStore({ sessionsDir, cacheDir }))).toEqual([
      'https://safe.example/',
    ]);
  });
  it('reads a log once, then only what was appended since', async () => {
    await append(say('first https://one.example'));
    const store = new ChatMediaStore({ sessionsDir, cacheDir });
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
    await new ChatMediaStore({ sessionsDir, cacheDir }).library(SESSION);
    await append(say('https://two.example'));
    expect(await urls(new ChatMediaStore({ sessionsDir, cacheDir }))).toEqual([
      'https://two.example/',
      'https://one.example/',
    ]);
  });

  it('leaves a half-written last line for the next read', async () => {
    await append(say('https://one.example'));
    const half = JSON.stringify(say('https://two.example'));
    await appendFile(logPath(), half.slice(0, 20));
    const store = new ChatMediaStore({ sessionsDir, cacheDir });
    expect(await urls(store)).toEqual(['https://one.example/']);
    await appendFile(logPath(), `${half.slice(20)}\n`);
    expect(await urls(store)).toEqual(['https://two.example/', 'https://one.example/']);
  });

  it('skips a corrupt line and keeps the rest', async () => {
    await append(say('https://one.example'));
    await appendFile(logPath(), '{"not json\n');
    await append(say('https://two.example'));
    expect(await urls(new ChatMediaStore({ sessionsDir, cacheDir }))).toEqual([
      'https://two.example/',
      'https://one.example/',
    ]);
  });

  it('starts over when the chat was cleared, even once the new log outgrew the old one', async () => {
    await append(say('old https://old.example'));
    const store = new ChatMediaStore({ sessionsDir, cacheDir });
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

  it('serves an image inside the log, at an address of its own', async () => {
    await append(
      event({ type: 'tool_call_requested', callId: 'c1', name: 'browser_capture', input: {} }),
      event({
        type: 'tool_result',
        callId: 'c1',
        ok: true,
        output: { mediaType: 'image/png', base64: png('0123456789') },
      }),
    );
    const store = new ChatMediaStore({ sessionsDir, cacheDir });
    const item = await imageItem(store, 't:1:0');
    expect(readChatMediaLink(item?.src ?? '')).toEqual({ workspaceId: SESSION, part: 'whole', id: 't:1:0' });
    expect(await wholeOf(store, 't:1:0')).toEqual({ mediaType: 'image/png', base64: png('0123456789') });
  });

  it('keeps a tile and its picture together when the log was rewritten in place', async () => {
    const attach = (name: string, text: string) =>
      event({
        type: 'user_prompt',
        text: 'look',
        attachments: [{ kind: 'image', content: png(text), name, mediaType: 'image/gif' }],
      });
    await append(say('hello'), attach('alpha.gif', 'alpha'));
    const store = new ChatMediaStore({ sessionsDir, cacheDir });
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
    expect(await wholeOf(store, 'a:1:0')).toEqual({ mediaType: 'image/gif', base64: png('bravo') });
  });

  it('notices a log rewritten under the index once it grew past where the index stopped', async () => {
    const attach = (name: string, text: string) =>
      event({
        type: 'user_prompt',
        text: 'look',
        attachments: [{ kind: 'image', content: png(text), name, mediaType: 'image/gif' }],
      });
    await append(say('hello'), attach('alpha.gif', 'alpha'));
    const store = new ChatMediaStore({ sessionsDir, cacheDir });
    expect((await store.library(SESSION)).map((e) => e.item.kind === 'image' && e.item.name)).toEqual(['alpha.gif']);

    seq = 0;
    await writeFile(logPath(), '');
    await append(say('hello'), attach('bravo.gif', 'bravo'), attach('carol.gif', 'carol'));

    expect((await store.library(SESSION)).map((e) => e.item.kind === 'image' && e.item.name)).toEqual([
      'carol.gif',
      'bravo.gif',
    ]);
    expect(await wholeOf(store, 'a:1:0')).toEqual({ mediaType: 'image/gif', base64: png('bravo') });
  });

  describe('the small copy of an image', () => {
    const attach = (name: string, mediaType: string, bytes: Buffer) =>
      append(event({ type: 'user_prompt', text: '', attachments: [{ kind: 'image', content: bytes.toString('base64'), name, mediaType }] }));
    const screenshot = (text: string, extra: Record<string, unknown> = {}) =>
      append(event({ type: 'tool_result', callId: `c${seq}`, ok: true, output: { mediaType: 'image/png', base64: png(text), ...extra } }));
    const toDraw = async (store: ChatMediaStore) => (await store.toDraw(SESSION)).map((image) => image.id);
    const smallDir = (): string => path.join(cacheDir, SESSION, 'small');

    it('is asked for once: what the window drew is listed with the image, also after a restart', async () => {
      await attach('a.png', 'image/png', Buffer.from('a'));
      const store = new ChatMediaStore({ sessionsDir, cacheDir });
      expect((await imageItem(store, 'a:0:0'))?.thumbnail).toBeNull();
      expect(await toDraw(store)).toEqual(['a:0:0']);

      const kept = await store.saveThumbnail(SESSION, 'a:0:0', drawing());
      expect(kept).toMatchObject({ repeats: false, thumbnail: { whole: { width: 3840, height: 2160 } } });

      const restarted = new ChatMediaStore({ sessionsDir, cacheDir });
      expect(await toDraw(restarted)).toEqual([]);
      expect((await imageItem(restarted, 'a:0:0'))?.thumbnail).toEqual(kept?.thumbnail);
      expect(await small(restarted, 'a:0:0')).toEqual(drawing().bytes);
    });

    it('is the image itself for a small one that may move, and is drawn for a large one and for every PNG and JPEG', async () => {
      await attach('wave.gif', 'image/gif', Buffer.from('gif'));
      await attach('film.gif', 'image/gif', randomBytes(1536 * 1024 + 3));
      await attach('dot.png', 'image/png', Buffer.from('png'));
      await attach('dot.jpg', 'image/jpeg', Buffer.from('jpg'));
      const store = new ChatMediaStore({ sessionsDir, cacheDir });
      const wave = await imageItem(store, 'a:0:0');
      expect(wave?.thumbnail).toEqual({ src: wave?.src });
      expect(await toDraw(store)).toEqual(['a:3:0', 'a:2:0', 'a:1:0']);
    });

    it('is kept only as a PNG or a JPEG of a small size, of an image the chat holds', async () => {
      await attach('a.png', 'image/png', Buffer.from('a'));
      const store = new ChatMediaStore({ sessionsDir, cacheDir });
      expect(await store.saveThumbnail(SESSION, 'a:0:0', { ...drawing(), bytes: Buffer.from('<script>not a picture') })).toBeNull();
      expect(await store.saveThumbnail(SESSION, 'a:0:0', drawing('it says PNG', { mediaType: 'image/png' }))).toBeNull();
      expect(await store.saveThumbnail(SESSION, 'a:0:0', drawing('x', { mediaType: 'image/svg+xml' }))).toBeNull();
      expect(await store.saveThumbnail(SESSION, 'a:0:0', drawing('x'.repeat(2 * 1024 * 1024)))).toBeNull();
      expect(await store.saveThumbnail(SESSION, 'a:7:0', drawing())).toBeNull();
      expect(await store.saveThumbnail(SESSION, `p:${path.join(root, 'elsewhere.png')}`, drawing())).toBeNull();
      expect((await imageItem(store, 'a:0:0'))?.thumbnail).toBeNull();
    });

    it('is served only by the name of a thumbnail', async () => {
      await attach('a.png', 'image/png', Buffer.from('a'));
      const store = new ChatMediaStore({ sessionsDir, cacheDir });
      await store.saveThumbnail(SESSION, 'a:0:0', drawing());
      expect(await store.thumbnailFile(SESSION, '../index.json')).toBeNull();
      expect(await store.thumbnailFile('../..', (await readdir(smallDir()))[0] ?? '')).toBeNull();
      expect(await store.thumbnailFile(SESSION, `${'0'.repeat(20)}-1x1.jpg`)).toBeNull();
    });

    it('is kept for the version of a picture file it was drawn from', async () => {
      const picture = path.join(root, 'Scan.png');
      const id = `p:${picture}`;
      await writeFile(picture, 'first');
      await utimes(picture, 1_000, 1_000);
      await append(say(`![scan](${picture})`));
      const store = new ChatMediaStore({ sessionsDir, cacheDir });
      const versionOf = async () => (await imageItem(store, id))?.version;
      const drawnFrom = await versionOf();

      // The file changed while the window drew it.
      await writeFile(picture, 'second');
      await utimes(picture, 2_000, 2_000);
      expect(await store.saveThumbnail(SESSION, id, drawing('old', { version: drawnFrom }))).toBeNull();
      expect(await store.saveThumbnail(SESSION, id, drawing('old'))).toBeNull();

      expect(await store.saveThumbnail(SESSION, id, drawing('second', { version: await versionOf() }))).not.toBeNull();
      expect(await small(store, id)).toEqual(drawing('second').bytes);

      // Rewritten again: the kept drawing is of the old picture, so there is none.
      await writeFile(picture, 'third');
      await utimes(picture, 3_000, 3_000);
      expect((await imageItem(store, id))?.thumbnail).toBeNull();
      expect(await toDraw(store)).toEqual([id]);
    });

    it("leaves out an earlier screenshot of the same screen, but never one of the person's own photos", async () => {
      const look = 'a'.repeat(32);
      await screenshot('the page');
      await screenshot('the page, encoded again');
      await screenshot('another page');
      await attach('one.png', 'image/png', Buffer.from('one'));
      await attach('two.png', 'image/png', Buffer.from('two'));
      const store = new ChatMediaStore({ sessionsDir, cacheDir });
      const ids = async () => (await store.library(SESSION)).map((entry) => entry.item.id);

      expect(await store.saveThumbnail(SESSION, 't:1:0', drawing('1', { look }))).toMatchObject({ repeats: false });
      expect(await store.saveThumbnail(SESSION, 't:2:0', drawing('2', { look: 'b'.repeat(32) }))).toMatchObject({ repeats: false });
      expect(await store.saveThumbnail(SESSION, 'a:3:0', drawing('3', { look }))).toMatchObject({ repeats: false });
      expect(await store.saveThumbnail(SESSION, 'a:4:0', drawing('4', { look }))).toMatchObject({ repeats: false });
      expect(await ids()).toEqual(['a:4:0', 'a:3:0', 't:2:0', 't:1:0', 't:0:0']);

      expect(await store.saveThumbnail(SESSION, 't:0:0', drawing('0', { look }))).toMatchObject({ repeats: true });
      expect(await ids()).toEqual(['a:4:0', 'a:3:0', 't:2:0', 't:1:0']);
      expect(await toDraw(store)).toEqual([]);
    });

    it('waits for a running turn to say which of its working screenshots stays', async () => {
      await attach('a.png', 'image/png', Buffer.from('a'));
      await screenshot('first click', { retention: 'working' });
      await screenshot('second click', { retention: 'working' });
      const store = new ChatMediaStore({ sessionsDir, cacheDir });
      expect(await toDraw(store)).toEqual(['a:0:0']);
      await append(event({ type: 'plugin_event', pluginId: '@moxxy/working-screenshots', subtype: 'turn_settled', payload: {} }));
      expect(await toDraw(store)).toEqual(['t:2:0', 'a:0:0']);
    });

    it('leaves the disk when it was shown longest ago and all of them take more than their room', async () => {
      for (const name of ['a', 'b', 'c', 'd']) await attach(`${name}.png`, 'image/png', Buffer.from(name));
      const names = ['a:0:0', 'a:1:0', 'a:2:0', 'a:3:0'];
      const size = drawing('small').bytes.length;
      const store = new ChatMediaStore({ sessionsDir, cacheDir, thumbnailCacheBytes: 3 * size });
      for (const [at, id] of names.entries()) {
        const before = new Set(await readdir(smallDir()).catch(() => [] as string[]));
        await store.saveThumbnail(SESSION, id, drawing('small'));
        for (const file of await readdir(smallDir())) {
          if (!before.has(file)) await utimes(path.join(smallDir(), file), 1_000 * (at + 1), 1_000 * (at + 1));
        }
      }
      // a is shown again just now; b is now the one shown longest ago.
      expect(await small(store, 'a:0:0')).not.toBeNull();
      await store.sweep();
      expect(await toDraw(store)).toEqual(['a:1:0']);
    });

    it('has its room checked as thumbnails are kept, not only at start', async () => {
      const count = 40;
      for (let n = 0; n < count; n++) await attach(`${n}.png`, 'image/png', Buffer.from(`img-${n}`));
      const store = new ChatMediaStore({ sessionsDir, cacheDir, thumbnailCacheBytes: 10 * drawing().bytes.length });
      for (let n = 0; n < count; n++) await store.saveThumbnail(SESSION, `a:${n}:0`, drawing());
      expect((await readdir(smallDir())).length).toBeLessThan(count);
    });

    it('is asked for again once its file is gone', async () => {
      await attach('a.png', 'image/png', Buffer.from('a'));
      const store = new ChatMediaStore({ sessionsDir, cacheDir });
      await store.saveThumbnail(SESSION, 'a:0:0', drawing());
      await removeDir(smallDir());
      expect(await small(store, 'a:0:0')).toBeNull();
      expect(await toDraw(store)).toEqual(['a:0:0']);
    });

    it('takes the place of the thumbnails an earlier version kept', async () => {
      await attach('a.png', 'image/png', Buffer.from('a'));
      const old = path.join(cacheDir, SESSION, 'thumbs');
      await mkdir(old, { recursive: true });
      await writeFile(path.join(old, 'old.jpg'), 'old');
      await new ChatMediaStore({ sessionsDir, cacheDir }).sweep();
      expect(existsSync(old)).toBe(false);
    });
  });

  it('answers null for an id the chat does not hold', async () => {
    await append(say('nothing here'));
    const store = new ChatMediaStore({ sessionsDir, cacheDir });
    expect(await wholeOf(store, 't:0:0')).toBeNull();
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
    const store = new ChatMediaStore({ sessionsDir, cacheDir });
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
    const library = await new ChatMediaStore({ sessionsDir, cacheDir }).library(SESSION);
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
    const store = new ChatMediaStore({ sessionsDir, cacheDir });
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
    // The window draws a picture again when its address changes.
    expect((await imageItem(store, `p:${picture}`))?.src).toContain(encodeURIComponent(second ?? ''));
  });

  it('lists a picture a message shows from a file on the disk, and serves it for the chat to draw', async () => {
    const folder = path.join(root, 'Moxxy Film');
    await mkdir(folder);
    const picture = path.join(folder, 'Rozmowa.png');
    const bytes = Buffer.from('a picture of the conversation');
    await writeFile(picture, bytes);
    await append(say(`Here is the mockup:\n\n![Group chat](<${picture}>)`));
    const store = new ChatMediaStore({ sessionsDir, cacheDir });

    const library = await store.library(SESSION);
    expect(library.map((entry) => entry.item)).toEqual([
      expect.objectContaining({ kind: 'image', owner: 'agent', name: 'Rozmowa.png', mediaType: 'image/png', bytes: bytes.length }),
    ]);
    const id = library[0]!.item.id;
    expect(await wholeOf(store, id)).toEqual({ mediaType: 'image/png', base64: bytes.toString('base64') });
    // The chat names the picture by the address it was written with.
    const escaped = `p:${picture.replaceAll(' ', '%20')}`;
    expect(await wholeOf(store, escaped)).toEqual({ mediaType: 'image/png', base64: bytes.toString('base64') });
    expect(await wholeOf(store, `p:file://${picture.replaceAll(' ', '%20')}`)).toEqual({ mediaType: 'image/png', base64: bytes.toString('base64') });
  });

  it('serves only pictures the chat showed, and only image files', async () => {
    const shown = path.join(root, 'shown.png');
    const secret = path.join(root, 'secret.png');
    const notes = path.join(root, 'notes.txt');
    await writeFile(shown, 'shown');
    await writeFile(secret, 'never shown');
    await writeFile(notes, 'text');
    await append(say(`![a](${shown}) ![b](${notes}) [link only](${secret})`));
    const store = new ChatMediaStore({ sessionsDir, cacheDir });

    expect(await wholeOf(store, `p:${secret}`)).toBeNull();
    expect(await wholeOf(store, `p:${notes}`)).toBeNull();
    expect(await wholeOf(store, `p:${shown}`)).not.toBeNull();
    const kinds = (await store.library(SESSION)).map((entry) => [entry.item.kind, path.basename(entry.item.kind === 'link' ? entry.item.url : (entry.item.name ?? ''))]);
    expect(kinds).toContainEqual(['image', 'shown.png']);
    expect(kinds).not.toContainEqual(['image', 'notes.txt']);
  });

  it('serves a shown picture again after its file is rewritten', async () => {
    const picture = path.join(root, 'mockup.png');
    await writeFile(picture, 'first version');
    await append(say(`![mockup](${picture})`));
    const store = new ChatMediaStore({ sessionsDir, cacheDir });
    expect(await wholeOf(store, `p:${picture}`)).toEqual({ mediaType: 'image/png', base64: png('first version') });
    await writeFile(picture, 'other version');
    await utimes(picture, new Date(), new Date(Date.now() + 5_000));
    expect(await wholeOf(store, `p:${picture}`)).toEqual({ mediaType: 'image/png', base64: png('other version') });
  });

  it('answers null for a shown picture that is no longer on the disk', async () => {
    const picture = path.join(root, 'gone.png');
    await writeFile(picture, 'soon gone');
    await append(say(`![gone](${picture})`));
    const store = new ChatMediaStore({ sessionsDir, cacheDir });
    expect(await wholeOf(store, `p:${picture}`)).not.toBeNull();
    await rm(picture);
    expect(await wholeOf(store, `p:${picture}`)).toBeNull();
  });

  it("reads the startup chat, whose id is '__unbound__'", async () => {
    await appendFile(path.join(sessionsDir, '__unbound__.jsonl'), `${JSON.stringify(say('https://one.example'))}\n`);
    const store = new ChatMediaStore({ sessionsDir, cacheDir });
    expect((await store.library('__unbound__')).map((entry) => entry.item.id)).toEqual(['l:https://one.example/']);
  });

  it('refuses a session id that could leave the sessions folder', async () => {
    const store = new ChatMediaStore({ sessionsDir, cacheDir });
    await expect(store.library('../../etc')).rejects.toThrow();
  });

  it('forgets the index of a chat whose log is gone', async () => {
    await append(say('https://one.example'));
    const store = new ChatMediaStore({ sessionsDir, cacheDir });
    await store.library(SESSION);
    await rm(logPath());
    await store.sweep();
    expect(existsSync(path.join(cacheDir, SESSION))).toBe(false);
    expect(await readdir(cacheDir)).toEqual([]);
  });

  describe('a picture the conversation keeps in a file of its own', () => {
    const mediaDir = (): string => path.join(sessionsDir, `${SESSION}.media`);
    /** A tool result as its log line holds it: the picture's file is named, its bytes are not in the line. */
    async function shot(text: string, extra: Record<string, unknown> = {}): Promise<string> {
      const bytes = Buffer.from(text);
      const file = `${createHash('sha256').update(bytes).digest('hex')}.png`;
      await mkdir(mediaDir(), { recursive: true });
      await writeFile(path.join(mediaDir(), file), bytes);
      await append(event({
        type: 'tool_result', callId: `c${seq}`, ok: true,
        output: { mediaType: 'image/png', storedBase64: { file, chars: bytes.toString('base64').length }, ...extra },
      }));
      return path.join(mediaDir(), file);
    }
    const ids = async (store: ChatMediaStore): Promise<string[]> => (await store.library(SESSION)).map((entry) => entry.item.id);

    it('is listed by its name and size, without reading it', async () => {
      const file = await shot('a screenshot of the page');
      // The same length, other bytes: whoever reads it finds no picture of that name.
      await writeFile(file, 'x'.repeat('a screenshot of the page'.length));
      const [entry] = await new ChatMediaStore({ sessionsDir, cacheDir }).library(SESSION);
      expect(entry?.item).toMatchObject({ id: 't:0:0', mediaType: 'image/png', bytes: 24 });
    });

    it('is one item with the same picture kept inside the log', async () => {
      await shot('seen twice');
      await append(event({ type: 'tool_result', callId: 'c9', ok: true, output: { mediaType: 'image/png', base64: png('seen twice') } }));
      expect(await ids(new ChatMediaStore({ sessionsDir, cacheDir }))).toEqual(['t:1:0']);
    });

    it('is left out once its file is gone', async () => {
      await rm(await shot('gone'));
      await shot('here');
      expect(await ids(new ChatMediaStore({ sessionsDir, cacheDir }))).toEqual(['t:1:0']);
    });

    it('leaves the library when its finished turn did not keep it', async () => {
      const store = new ChatMediaStore({ sessionsDir, cacheDir });
      await shot('first click', { retention: 'working' });
      await shot('second click', { retention: 'working' });
      expect(await ids(store)).toEqual(['t:1:0', 't:0:0']);
      await append(event({ type: 'plugin_event', pluginId: '@moxxy/working-screenshots', subtype: 'turn_settled', payload: {} }));
      expect(await ids(store)).toEqual(['t:1:0']);
    });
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

    const store = new ChatMediaStore({ sessionsDir, cacheDir });
    const library = await store.library(SESSION);

    expect(library.map((entry) => entry.item.id)).toEqual(['a:2:0', 't:1:1', 't:1:0']);
    expect(await wholeOf(store, 't:1:0')).toEqual({ mediaType: 'image/png', base64: shot });
    expect(await wholeOf(store, 't:1:1')).toEqual({ mediaType: 'image/png', base64: more });
    expect(await wholeOf(store, 'a:2:0')).toEqual({ mediaType: 'image/png', base64: photo });
  });
});
