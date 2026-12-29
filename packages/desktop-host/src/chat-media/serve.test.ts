import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { smallPictureLink, wholePictureLink } from '@moxxy/desktop-ipc-contract';
import { removeDir } from '@moxxy/vitest-preset/fs';
import { serveChatMedia } from './serve';
import { ChatMediaStore } from './store';

const CHAT = '01JCHATMEDIA0000000000000A';
const STRANGER = '01JSTRANGER000000000000000';
const APP = 'https://desktop.moxxy.ai:53123';

let root: string;
let store: ChatMediaStore;
let picture: string;
const bytes = randomBytes(3 * 1024 * 1024 + 7);
const inLog = randomBytes(1000);

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'moxxy-serve-pictures-'));
  const sessionsDir = path.join(root, 'sessions');
  await mkdir(sessionsDir);
  picture = path.join(root, 'A mockup.png');
  await writeFile(picture, bytes);
  const line = (seq: number, body: Record<string, unknown>): string =>
    `${JSON.stringify({ id: `e${seq}`, seq, ts: 100 + seq, sessionId: CHAT, turnId: 't', source: 'model', ...body })}\n`;
  const log = [
    line(0, { type: 'assistant_message', content: `![mockup](<${picture}>)`, stopReason: 'end_turn' }),
    line(1, { type: 'tool_result', callId: 'c', ok: true, output: { mediaType: 'image/png', base64: inLog.toString('base64') } }),
    line(2, { type: 'tool_result', callId: 'd', ok: true, output: { mediaType: 'text/html', base64: inLog.subarray(1).toString('base64') } }),
  ].join('');
  await writeFile(path.join(sessionsDir, `${CHAT}.jsonl`), log);
  await writeFile(path.join(sessionsDir, `${STRANGER}.jsonl`), log);
  store = new ChatMediaStore({ sessionsDir, cacheDir: path.join(root, 'cache') });
});

afterEach(async () => {
  await removeDir(root);
});

const ask = (url: string, over: { method?: string; referrer?: string; appOrigin?: string | null } = {}): Promise<Response> =>
  serveChatMedia(
    { url, method: over.method ?? 'GET', referrer: over.referrer ?? `${APP}/` },
    { store, canRead: async (id) => id === CHAT, appOrigin: over.appOrigin === undefined ? APP : over.appOrigin },
  );
const body = async (response: Response): Promise<Buffer> => Buffer.from(await response.arrayBuffer());

describe('serveChatMedia', () => {
  it('streams a picture a message showed from its file', async () => {
    const response = await ask(wholePictureLink(CHAT, `p:${picture}`));
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/png');
    expect(response.headers.get('content-length')).toBe(String(bytes.length));
    expect((await body(response)).equals(bytes)).toBe(true);
  });

  it('serves a picture that lies inside the log', async () => {
    expect((await body(await ask(wholePictureLink(CHAT, 't:1:0', 'any version')))).equals(inLog)).toBe(true);
  });

  it('serves the thumbnail the window drew', async () => {
    const small = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.from('small')]);
    const kept = await store.saveThumbnail(CHAT, 't:1:0', { whole: { width: 10, height: 10 }, mediaType: 'image/jpeg', bytes: small });
    const response = await ask(kept?.thumbnail.src ?? '');
    expect(response.headers.get('content-type')).toBe('image/jpeg');
    expect(await body(response)).toEqual(small);
  });

  it('answers a look at the headers without the bytes, and changes nothing', async () => {
    const head = await ask(wholePictureLink(CHAT, `p:${picture}`), { method: 'HEAD' });
    expect([head.status, head.headers.get('content-length'), (await body(head)).length]).toEqual([200, String(bytes.length), 0]);
    expect((await ask(wholePictureLink(CHAT, `p:${picture}`), { method: 'POST' })).status).toBe(405);
  });

  it.each([
    ['a chat that is not one of this desktop', () => wholePictureLink(STRANGER, `p:${picture}`)],
    ['a file the chat never showed', () => wholePictureLink(CHAT, `p:${path.join(root, 'secret.png')}`)],
    ['a thumbnail named with a path', () => smallPictureLink(CHAT, '../index.json')],
    ['an address that is not a picture', () => 'moxxy-app://chat-media/'],
  ])('finds nothing at %s', async (_what, url) => {
    await writeFile(path.join(root, 'secret.png'), 'secret');
    expect((await ask(url())).status).toBe(404);
  });

  it('finds nothing once the file is gone', async () => {
    await rm(picture);
    expect((await ask(wholePictureLink(CHAT, `p:${picture}`))).status).toBe(404);
  });

  it("serves the app's own pages only", async () => {
    const url = wholePictureLink(CHAT, `p:${picture}`);
    for (const referrer of ['https://challenges.cloudflare.com/', '', 'about:client', `${APP}0/`]) {
      expect((await ask(url, { referrer })).status).toBe(404);
    }
    expect((await ask(url, { referrer: `${APP}/index.html?mini` })).status).toBe(200);
    // The window opened from a file sends no address of its own.
    expect((await ask(url, { referrer: '', appOrigin: null })).status).toBe(200);
    expect((await ask(url, { referrer: 'https://challenges.cloudflare.com/', appOrigin: null })).status).toBe(404);
  });

  it('never lets what it serves act as a page', async () => {
    const response = await ask(wholePictureLink(CHAT, 't:2:0'));
    expect(response.headers.get('content-type')).toBe('application/octet-stream');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('content-security-policy')).toContain("default-src 'none'");
  });
});
