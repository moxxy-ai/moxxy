import { afterEach, describe, expect, it, vi } from 'vitest';
import { __setApiOverride } from '@moxxy/client-core';
import type { ChatMediaImage, KeptChatMediaThumbnail, MoxxyApi } from '@moxxy/desktop-ipc-contract';
import type { DrawThumbnail } from './draw-in-worker';
import { Thumbnails } from './thumbnails';

const image = (id: string, extra: Partial<ChatMediaImage> = {}): ChatMediaImage => ({
  kind: 'image',
  id,
  owner: 'agent',
  seq: 1,
  ts: 1,
  caption: '',
  mediaType: 'image/png',
  name: null,
  bytes: 5,
  src: `moxxy-app://chat-media/w1/whole/${id}?v=1`,
  thumbnail: null,
  ...extra,
});
const whole = { width: 3840, height: 2160 };
const drawing = { whole, look: 'c'.repeat(32), mediaType: 'image/jpeg', base64: 'AAAA' } as const;
const kept: KeptChatMediaThumbnail = { thumbnail: { src: 'moxxy-app://chat-media/w1/small/a.jpg', whole }, repeats: false };

/** The host, keeping what it is handed the way the test says. */
function host(keep: () => KeptChatMediaThumbnail | null = () => kept) {
  const saved: unknown[] = [];
  const invoke = vi.fn(async (command: string, args: unknown) => {
    if (command !== 'chat.saveMediaThumbnail') throw new Error(`unexpected ${command}`);
    saved.push(args);
    return keep();
  });
  __setApiOverride({ invoke, subscribe: () => () => undefined } as unknown as MoxxyApi);
  return saved;
}

afterEach(() => __setApiOverride(null));

describe('Thumbnails', () => {
  it('draws an image once, and hands it to the host to keep', async () => {
    const saved = host();
    const draw = vi.fn<DrawThumbnail>(async () => drawing);
    const thumbnails = new Thumbnails(draw);
    const shot = image('t:1:0');
    expect(thumbnails.of(shot)).toBeNull();
    await thumbnails.prepare('w1', [shot]);
    await thumbnails.prepare('w1', [shot]);
    expect(thumbnails.of(shot)).toEqual(kept.thumbnail);
    expect(draw.mock.calls).toEqual([[{ src: shot.src, compare: true }]]);
    expect(saved).toEqual([{ workspaceId: 'w1', id: 't:1:0', version: undefined, ...drawing }]);
  });

  it('draws nothing the library already has a thumbnail of', async () => {
    host();
    const draw = vi.fn<DrawThumbnail>(async () => drawing);
    const thumbnails = new Thumbnails(draw);
    const listed = image('t:1:0', { thumbnail: { src: 'ready' } });
    await thumbnails.prepare('w1', [listed]);
    expect(draw).not.toHaveBeenCalled();
    expect(thumbnails.of(listed)).toEqual({ src: 'ready' });
  });

  it('draws a picture file again once it was rewritten', async () => {
    host();
    const draw = vi.fn<DrawThumbnail>(async () => drawing);
    const thumbnails = new Thumbnails(draw);
    await thumbnails.prepare('w1', [image('p:/a.png', { version: '1', src: 'a?v=1' })]);
    const rewritten = image('p:/a.png', { version: '2', src: 'a?v=2' });
    expect(thumbnails.of(rewritten)).toBeNull();
    await thumbnails.prepare('w1', [rewritten]);
    // Only the agent's screenshots are told apart by their pixels.
    expect(draw.mock.calls.map(([request]) => request)).toEqual([
      { src: 'a?v=1', compare: false },
      { src: 'a?v=2', compare: false },
    ]);
  });

  it('shows what it drew even when the host cannot keep it', async () => {
    host(() => null);
    const thumbnails = new Thumbnails(async () => drawing);
    await thumbnails.prepare('w1', [image('t:1:0')]);
    expect(thumbnails.of(image('t:1:0'))).toEqual({ src: 'data:image/jpeg;base64,AAAA', whole });

    host(() => {
      throw new Error('disk full');
    });
    await thumbnails.prepare('w1', [image('t:2:0')]);
    expect(thumbnails.of(image('t:2:0'))?.src).toBe('data:image/jpeg;base64,AAAA');
  });

  it('lets an image it cannot make smaller stand for itself', async () => {
    const saved = host();
    const thumbnails = new Thumbnails(async () => null);
    const drawn = image('t:1:0');
    await thumbnails.prepare('w1', [drawn]);
    expect(thumbnails.of(drawn)).toEqual({ src: drawn.src });
    expect(saved).toEqual([]);
  });

  it('says when an image is drawn, and when its screen is one the library already shows', async () => {
    host(() => ({ ...kept, repeats: true }));
    const thumbnails = new Thumbnails(async () => drawing);
    const heard: unknown[] = [];
    const stop = thumbnails.subscribe((change) => heard.push(change));
    await thumbnails.prepare('w1', [image('t:1:0')]);
    stop();
    await thumbnails.prepare('w1', [image('t:2:0')]);
    expect(heard).toEqual([{ workspaceId: 'w1', repeats: true }]);
  });

  it('draws the image a tile in view waits for before the rest of the chat', async () => {
    host();
    const drawn: string[] = [];
    const thumbnails = new Thumbnails(async ({ src }) => {
      drawn.push(src);
      await new Promise((resolve) => setTimeout(resolve));
      return drawing;
    });
    const images = ['1', '2', '3', '4'].map((id) => image(id, { src: id }));
    const all = thumbnails.prepare('w1', images);
    thumbnails.waitFor('w1', image('4', { src: '4' }));
    await all;
    expect(drawn).toEqual(['1', '4', '2', '3']);
  });
});
