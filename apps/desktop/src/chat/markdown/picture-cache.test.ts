import { describe, expect, it } from 'vitest';
import { PictureCache } from './picture-cache';

const picture = (chars: number) => ({ mediaType: 'image/png', base64: 'A'.repeat(chars) });
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('the pictures a window keeps', () => {
  it('keeps pictures up to its budget and lets the least recently shown go first', async () => {
    const cache = new PictureCache(100);
    cache.set('a', Promise.resolve(picture(40)));
    cache.set('b', Promise.resolve(picture(40)));
    await settle();
    expect(cache.get('a')).toBeDefined(); // shown again: now the newest
    cache.set('c', Promise.resolve(picture(40)));
    await settle();
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('a')).toBeDefined();
    expect(cache.get('c')).toBeDefined();
    expect(cache.size).toBe(80);
  });

  it('does not keep a picture larger than the whole budget', async () => {
    const cache = new PictureCache(100);
    cache.set('small', Promise.resolve(picture(10)));
    cache.set('huge', Promise.resolve(picture(101)));
    await settle();
    expect(cache.get('huge')).toBeUndefined();
    expect(cache.get('small')).toBeDefined();
  });

  it('does not keep a picture that could not be read, so it is asked for again', async () => {
    const cache = new PictureCache(100);
    cache.set('missing', Promise.resolve(null));
    cache.set('failed', Promise.reject(new Error('gone')));
    await settle();
    expect(cache.get('missing')).toBeUndefined();
    expect(cache.get('failed')).toBeUndefined();
  });

  it('shares a read still in flight', () => {
    const cache = new PictureCache(100);
    const read = new Promise<null>(() => undefined);
    cache.set('a', read);
    expect(cache.get('a')).toBe(read);
  });
});
