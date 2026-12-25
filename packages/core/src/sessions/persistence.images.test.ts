import { createHash, randomBytes } from 'node:crypto';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  projectMessagesFromLog,
  toolImagesOf,
  toolResultBytes,
  toolOutputForModel,
  type MoxxyEvent,
} from '@moxxy/sdk';
import { removeDir } from '@moxxy/vitest-preset/fs';
import { EventLog } from '../events/log.js';
import type { Logger } from '../logger.js';
import { isMoxxyEventShape } from './event-shape.js';
import { SessionPersistence, clearSession, deleteSession, readEventPage, restoreEvents } from './persistence.js';

// Screenshots and pictures are most of a long conversation's log. Old logs keep
// them inline as base64 and are read without holding them in memory; new ones
// keep each picture as a file of its own beside the log. Either way every
// reader gets the same event it always got.

const SESSION = '01IMAGESTORE00000000000000';
const tempDirs: string[] = [];
const opened: SessionPersistence[] = [];

afterEach(async () => {
  for (const persistence of opened.splice(0)) {
    await persistence.settleWrites();
    await persistence.flush();
  }
  await Promise.all(tempDirs.splice(0).map((dir) => removeDir(dir)));
});

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'moxxy-images-'));
  tempDirs.push(dir);
  return dir;
}

const quiet: Logger = { debug() {}, info() {}, warn() {}, error() {}, child: () => quiet };

/** Base64 of random bytes: big enough to be kept apart, unique per call. */
const picture = (bytes = 48 * 1024): string => randomBytes(bytes).toString('base64');

let seq = 0;
function event(body: Record<string, unknown>): MoxxyEvent {
  const n = seq++;
  return {
    id: `01EVT${String(n).padStart(21, '0')}`,
    seq: n,
    ts: 1_700_000_000_000 + n,
    sessionId: SESSION,
    turnId: 't1',
    source: 'tool',
    ...body,
  } as unknown as MoxxyEvent;
}

const screenshot = (base64: string, more: string[] = []): MoxxyEvent =>
  event({
    type: 'tool_result',
    callId: `call-${seq}`,
    ok: true,
    output: {
      mediaType: 'image/png',
      base64,
      forModel: 'Screenshot of the page',
      ...(more.length > 0 ? { moreImages: more.map((b) => ({ mediaType: 'image/png', base64: b })) } : {}),
    },
  });

const nativeImage = (data: string): MoxxyEvent =>
  event({ type: 'tool_result', callId: `call-${seq}`, ok: true, output: { type: 'image', mediaType: 'image/jpeg', data } });

const attached = (content: string, name = 'photo.png'): MoxxyEvent =>
  event({
    type: 'user_prompt',
    source: 'user',
    text: 'what is on this picture?',
    attachments: [{ kind: 'image', content, name, mediaType: 'image/png' }],
  });

const say = (content: string): MoxxyEvent =>
  event({ type: 'assistant_message', source: 'model', content, stopReason: 'end_turn' });

async function writeLog(dir: string, events: MoxxyEvent[]): Promise<string> {
  const file = path.join(dir, `${SESSION}.jsonl`);
  await fs.writeFile(file, events.map((e) => `${JSON.stringify(e)}\n`).join(''));
  return file;
}

const json = (events: ReadonlyArray<MoxxyEvent>): string[] => events.map((e) => JSON.stringify(e));

/** An event as a vendor-neutral reader sees it: its JSON, read back. */
const plain = (e: MoxxyEvent): unknown => JSON.parse(JSON.stringify(e));

function outputOf(e: MoxxyEvent | undefined): Record<string, unknown> {
  if (!e || e.type !== 'tool_result') throw new Error('not a tool result');
  return e.output as Record<string, unknown>;
}

/** Whether what the model is sent for these events holds a picture. */
const modelSeesPicture = (events: MoxxyEvent[]): boolean =>
  JSON.stringify(projectMessagesFromLog({ log: new EventLog(events) } as never)).includes('"type":"image"');

const isAccessor = (holder: object, key: string): boolean =>
  typeof Object.getOwnPropertyDescriptor(holder, key)?.get === 'function';

async function persisted(dir: string, opts: { storeImages?: boolean } = {}) {
  const log = new EventLog();
  const persistence = new SessionPersistence({ sessionId: SESSION as never, cwd: '/tmp/p', dir, logger: quiet, ...opts });
  opened.push(persistence);
  const detach = persistence.attach(log);
  return {
    log,
    persistence,
    detach,
    append: async (e: MoxxyEvent): Promise<MoxxyEvent> => {
      const { id: _id, seq: _seq, ts: _ts, ...body } = e as unknown as Record<string, unknown>;
      return log.append(body as never);
    },
  };
}

const mediaDir = (dir: string): string => path.join(dir, `${SESSION}.media`);
const logLines = async (dir: string): Promise<string[]> =>
  (await fs.readFile(path.join(dir, `${SESSION}.jsonl`), 'utf8')).split('\n').filter(Boolean);
const sha256 = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex');

describe('old logs: pictures inline in the log', () => {
  it('restores the same events, byte for byte, and leaves the file as it was', async () => {
    const dir = await makeTempDir();
    seq = 0;
    const events = [
      say('hello'),
      screenshot(picture(), [picture(), picture()]),
      nativeImage(picture()),
      screenshot(picture(64)),
      attached(picture()),
      say('done'),
    ];
    const file = await writeLog(dir, events);
    const before = await fs.readFile(file);

    const restored = await restoreEvents(SESSION, dir, quiet);

    expect(json(restored)).toEqual(json(events));
    expect((await fs.readFile(file)).equals(before)).toBe(true);
  });

  it('reads a screenshot from the log when it is asked for, instead of holding it', async () => {
    const dir = await makeTempDir();
    seq = 0;
    const [main, more] = [picture(), picture()];
    const small = picture(64);
    const native = picture();
    await writeLog(dir, [screenshot(main, [more]), nativeImage(native), screenshot(small)]);

    const [shot, raw, tiny] = await restoreEvents(SESSION, dir, quiet);

    const output = outputOf(shot);
    expect(isAccessor(output, 'base64')).toBe(true);
    expect(output['base64']).toBe(main);
    const [extra] = output['moreImages'] as Array<Record<string, unknown>>;
    expect(extra && isAccessor(extra, 'base64')).toBe(true);
    expect(extra?.['base64']).toBe(more);
    expect(isAccessor(outputOf(raw), 'data')).toBe(true);
    expect(outputOf(raw)['data']).toBe(native);
    // A small picture costs less to keep than to look up.
    expect(isAccessor(outputOf(tiny), 'base64')).toBe(false);
    expect(toolOutputForModel(output).images.map((i) => i.data)).toEqual([main, more]);
  });

  it('sizes a screenshot for elision without reading it from the disk', async () => {
    const dir = await makeTempDir();
    seq = 0;
    const events = [screenshot(picture(), [picture()]), nativeImage(picture())];
    const file = await writeLog(dir, events);
    const restored = await restoreEvents(SESSION, dir, quiet);
    await fs.writeFile(file, '');

    expect(restored.map((e) => toolResultBytes(outputOf(e)))).toEqual(
      events.map((e) => JSON.stringify(outputOf(e)).length),
    );
  });

  it('pages the same history from the log as before', async () => {
    const dir = await makeTempDir();
    seq = 0;
    const events = [say('a'), screenshot(picture(), [picture()]), attached(picture()), say('b')];
    await writeLog(dir, events);

    const page = await readEventPage(SESSION, { before: null, limit: 3 }, dir);

    expect(json(page.events)).toEqual(json(events.slice(1)));
    expect(isAccessor(outputOf(page.events[0]), 'base64')).toBe(true);
  });

  it('every page, at any size, holds the same events as the whole history, also past a broken line', async () => {
    const dir = await makeTempDir();
    seq = 0;
    const events = [say('a'), screenshot(picture(), [picture()]), attached(picture()), say('b'), nativeImage(picture())];
    const lines = json(events);
    lines.splice(2, 0, '{"broken json');
    await fs.writeFile(path.join(dir, `${SESSION}.jsonl`), `${lines.join('\n')}\n`);

    for (let limit = 1; limit <= events.length + 1; limit += 1) {
      const paged: MoxxyEvent[] = [];
      let before: number | null = null;
      for (;;) {
        const page = await readEventPage(SESSION, { before, limit }, dir);
        paged.unshift(...page.events);
        if (page.prevCursor === null) break;
        before = page.prevCursor;
      }
      expect(paged.map(plain)).toEqual(events.map(plain));
    }
    // Paging only reads: the broken line is still there for the next resume to repair.
    expect(await logLines(dir)).toContain('{"broken json');
  });

  it('a repaired log still gives every screenshot exactly', async () => {
    const dir = await makeTempDir();
    seq = 0;
    const first = screenshot(picture());
    const second = screenshot(picture(), [picture()]);
    const file = path.join(dir, `${SESSION}.jsonl`);
    await fs.writeFile(file, `${JSON.stringify(first)}\n{"broken json\n${JSON.stringify(second)}\n`);

    const restored = await restoreEvents(SESSION, dir, quiet);

    expect(restored.map((e) => outputOf(e)['base64'])).toEqual([outputOf(first)['base64'], outputOf(second)['base64']]);
    expect((outputOf(restored[1])['moreImages'] as unknown[]).map((m) => (m as { base64: string }).base64)).toEqual(
      (outputOf(second)['moreImages'] as unknown[]).map((m) => (m as { base64: string }).base64),
    );
    // The repair wrote the log anew; the pictures are still inline there, not moved.
    expect(await fs.readFile(file, 'utf8')).toContain(String(outputOf(first)['base64']));
    await expect(fs.stat(mediaDir(dir))).rejects.toThrow();
  });

  it('a screenshot whose place in the log changed reads as no picture, never another one', async () => {
    const dir = await makeTempDir();
    seq = 0;
    const events = [say('hi'), screenshot(picture())];
    await writeLog(dir, events);
    const [, shot] = await restoreEvents(SESSION, dir, quiet);

    // Another writer put a different picture of the same size on the same line.
    seq = 0;
    await writeLog(dir, [say('hi'), screenshot(picture())]);

    expect(outputOf(shot)['base64']).toBe('');
    expect(toolImagesOf(outputOf(shot))).toBeNull();
  });
});

describe('new pictures: a file of their own beside the log', () => {
  it('keeps a new screenshot as its own file and the log holds where it is', async () => {
    const dir = await makeTempDir();
    seq = 0;
    const { append, persistence, log } = await persisted(dir);
    const [main, more] = [picture(), picture()];
    const written = await append(screenshot(main, [more]));
    await persistence.settleWrites();

    const [line] = await logLines(dir);
    expect(line).not.toContain(main);
    expect(line).not.toContain(more);
    const files = (await fs.readdir(mediaDir(dir))).sort();
    const expected = [main, more].map((b) => `${sha256(Buffer.from(b, 'base64'))}.png`).sort();
    expect(files).toEqual(expected);
    for (const b of [main, more]) {
      const bytes = Buffer.from(b, 'base64');
      expect((await fs.readFile(path.join(mediaDir(dir), `${sha256(bytes)}.png`))).equals(bytes)).toBe(true);
    }
    // The conversation in memory is untouched: the live turn still has its pixels.
    expect(log.slice()[0]).toBe(written);
    expect(isAccessor(outputOf(written), 'base64')).toBe(false);
  });

  it('gives the new picture back exactly after a restart', async () => {
    const dir = await makeTempDir();
    seq = 0;
    const { append, persistence } = await persisted(dir);
    const written = [
      await append(say('look')),
      await append(screenshot(picture(), [picture()])),
      await append(nativeImage(picture())),
      await append(attached(picture())),
    ];
    await persistence.settleWrites();

    const restored = await restoreEvents(SESSION, dir, quiet);

    expect(json(restored)).toEqual(json(written));
    expect(isAccessor(outputOf(restored[1]), 'base64')).toBe(true);
  });

  it('an old chat goes on: its inline pictures stay as they were, a new one gets its file', async () => {
    const dir = await makeTempDir();
    seq = 0;
    const old = [say('from last year'), screenshot(picture(), [picture()]), attached(picture())];
    const file = await writeLog(dir, old);
    const oldBytes = await fs.readFile(file);

    const log = new EventLog(await restoreEvents(SESSION, dir, quiet));
    const persistence = new SessionPersistence({ sessionId: SESSION as never, cwd: '/tmp/p', dir, logger: quiet });
    opened.push(persistence);
    persistence.attach(log);
    const fresh = picture();
    const { id: _id, seq: _seq, ts: _ts, ...body } = screenshot(fresh) as unknown as Record<string, unknown>;
    const added = await log.append(body as never);
    await persistence.settleWrites();

    const now = await fs.readFile(file);
    expect(now.subarray(0, oldBytes.length).equals(oldBytes)).toBe(true);
    expect(now.subarray(oldBytes.length).toString('utf8')).not.toContain(fresh);
    expect(await fs.readdir(mediaDir(dir))).toHaveLength(1);
    expect(json(await restoreEvents(SESSION, dir, quiet))).toEqual(json([...old, added]));
  });

  it('a user picture has its own copy, so the conversation keeps it after the original is gone', async () => {
    const dir = await makeTempDir();
    seq = 0;
    const { append, persistence } = await persisted(dir);
    const content = picture();
    await append(attached(content, 'desktop.png'));
    await persistence.settleWrites();

    const [line] = await logLines(dir);
    expect(line).not.toContain(content);
    const [restored] = await restoreEvents(SESSION, dir, quiet);
    expect(restored?.type === 'user_prompt' && restored.attachments?.[0]?.content).toBe(content);
  });

  it('stores the same picture once', async () => {
    const dir = await makeTempDir();
    seq = 0;
    const { append, persistence } = await persisted(dir);
    const same = picture();
    await append(screenshot(same));
    await append(screenshot(same, [same]));
    await persistence.settleWrites();

    expect(await fs.readdir(mediaDir(dir))).toHaveLength(1);
    const restored = await restoreEvents(SESSION, dir, quiet);
    expect(restored.map((e) => outputOf(e)['base64'])).toEqual([same, same]);
  });

  it('an older Moxxy reading the new log keeps every line and shows the model text, never a broken picture', async () => {
    const dir = await makeTempDir();
    seq = 0;
    const { append, persistence } = await persisted(dir);
    await append(screenshot(picture(), [picture()]));
    await append(nativeImage(picture()));
    await append(attached(picture()));
    await persistence.settleWrites();

    const onDisk = (await logLines(dir)).map((line) => JSON.parse(line) as MoxxyEvent);
    // An older version's repair keeps a line only when it reads as an event.
    expect(onDisk.every((e) => isMoxxyEventShape(e))).toBe(true);
    // Its model reading finds no picture, so it sends text, not an empty image.
    for (const e of onDisk.slice(0, 2)) {
      const read = toolOutputForModel(outputOf(e));
      expect(read.images).toEqual([]);
      expect(read.text.length).toBeGreaterThan(0);
    }
    expect(modelSeesPicture(onDisk)).toBe(false);
  });

  it('keeps a picture in the log as before when its file cannot be written', async () => {
    const dir = await makeTempDir();
    seq = 0;
    await fs.writeFile(mediaDir(dir), 'a file where the folder should be');
    const { append, persistence } = await persisted(dir);
    const main = picture();
    const written = await append(screenshot(main));
    await persistence.settleWrites();

    const [line] = await logLines(dir);
    expect(line).toContain(main);
    expect(persistence.degraded).toBe(false);
    expect(json(await restoreEvents(SESSION, dir, quiet))).toEqual(json([written]));
  });

  it('keeps pictures in the log when storing them apart is switched off', async () => {
    const dir = await makeTempDir();
    seq = 0;
    const { append, persistence } = await persisted(dir, { storeImages: false });
    const main = picture();
    await append(screenshot(main));
    await persistence.settleWrites();

    expect((await logLines(dir))[0]).toContain(main);
    await expect(fs.stat(mediaDir(dir))).rejects.toThrow();
  });

  it('a picture file that went missing reads as no picture', async () => {
    const dir = await makeTempDir();
    seq = 0;
    const { append, persistence } = await persisted(dir);
    await append(screenshot(picture()));
    await append(attached(picture()));
    await persistence.settleWrites();
    await removeDir(mediaDir(dir));

    const [shot, prompt] = await restoreEvents(SESSION, dir, quiet);

    expect(toolImagesOf(outputOf(shot))).toBeNull();
    expect(modelSeesPicture([shot, prompt].filter((e): e is MoxxyEvent => e !== undefined))).toBe(false);
  });

  it('never reads outside the picture folder for a log that names another path', async () => {
    const dir = await makeTempDir();
    seq = 0;
    const secret = Buffer.from('not a picture of this chat');
    await fs.writeFile(path.join(dir, 'secret.png'), secret);
    const shot = event({
      type: 'tool_result',
      callId: 'c',
      ok: true,
      output: { mediaType: 'image/png', storedBase64: { file: '../secret.png', chars: secret.toString('base64').length } },
    });
    await writeLog(dir, [shot]);

    const [restored] = await restoreEvents(SESSION, dir, quiet);

    expect(toolImagesOf(outputOf(restored))).toBeNull();
    expect(JSON.stringify(restored)).not.toContain(secret.toString('base64'));
  });

  it('a repair keeps new pictures in their files', async () => {
    const dir = await makeTempDir();
    seq = 0;
    const { append, persistence, detach } = await persisted(dir);
    const main = picture();
    await append(screenshot(main));
    await persistence.settleWrites();
    detach();
    await fs.appendFile(path.join(dir, `${SESSION}.jsonl`), '{"broken json\n');

    const [restored] = await restoreEvents(SESSION, dir, quiet);

    expect(outputOf(restored)['base64']).toBe(main);
    const lines = await logLines(dir);
    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toContain(main);
  });

  it('removes the pictures with the conversation, and with a cleared chat', async () => {
    const dir = await makeTempDir();
    seq = 0;
    const { append, persistence, log } = await persisted(dir);
    await append(screenshot(picture()));
    await persistence.settleWrites();
    expect(await fs.readdir(mediaDir(dir))).toHaveLength(1);

    log.clear();
    await persistence.settleWrites();
    await expect(fs.stat(mediaDir(dir))).rejects.toThrow();

    await append(screenshot(picture()));
    await persistence.settleWrites();
    expect(await fs.readdir(mediaDir(dir))).toHaveLength(1);
    await persistence.flush();
    await clearSession(SESSION, {}, dir);
    await expect(fs.stat(mediaDir(dir))).rejects.toThrow();

    await append(screenshot(picture()));
    await persistence.settleWrites();
    expect(await fs.readdir(mediaDir(dir))).toHaveLength(1);
    await persistence.flush();
    await deleteSession(SESSION, dir);
    await expect(fs.stat(mediaDir(dir))).rejects.toThrow();
  });

  it('a page read straight from the log resolves stored pictures too', async () => {
    const dir = await makeTempDir();
    seq = 0;
    const { append, persistence } = await persisted(dir);
    const written = [await append(say('look')), await append(screenshot(picture()))];
    await persistence.settleWrites();

    const page = await readEventPage(SESSION, { before: null, limit: 10 }, dir);

    expect(page.events.map(plain)).toEqual(written.map(plain));
  });
});
