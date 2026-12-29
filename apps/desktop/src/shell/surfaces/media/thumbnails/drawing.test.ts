import { describe, expect, it } from 'vitest';
import { hasTransparency, lookOf, thumbnailSize, toBase64 } from './drawing';

// Decoding and drawing need a real browser (the test DOM has no image decoder
// or canvas); they are checked in the running app. The sums are checked here.
describe('thumbnailSize', () => {
  it('shrinks the shorter side to a tile at twice the pixel density', () => {
    expect(thumbnailSize({ width: 4000, height: 3000 })).toEqual({ width: 427, height: 320 });
  });

  it('keeps the longer side within 640 for a long strip', () => {
    expect(thumbnailSize({ width: 10_000, height: 100 })).toEqual({ width: 640, height: 6 });
  });

  it('never makes a small image larger', () => {
    expect(thumbnailSize({ width: 100, height: 50 })).toEqual({ width: 100, height: 50 });
  });
});

describe('hasTransparency', () => {
  it('finds a pixel that is not fully opaque, so the copy keeps it as PNG', () => {
    expect(hasTransparency(Uint8ClampedArray.from([9, 9, 9, 255, 9, 9, 9, 255]))).toBe(false);
    expect(hasTransparency(Uint8ClampedArray.from([9, 9, 9, 255, 9, 9, 9, 254]))).toBe(true);
  });
});

describe('lookOf', () => {
  const pixels = (...values: number[]) => Uint8ClampedArray.from(values);

  it('is the same for the same pixels only, one step of one colour apart included', async () => {
    const size = { width: 2, height: 1 };
    const look = await lookOf(size, pixels(9, 9, 9, 255, 9, 9, 9, 255));
    expect(look).toMatch(/^[0-9a-f]{32}$/);
    expect(await lookOf(size, pixels(9, 9, 9, 255, 9, 9, 9, 255))).toBe(look);
    expect(await lookOf(size, pixels(9, 9, 9, 255, 9, 9, 8, 255))).not.toBe(look);
    expect(await lookOf({ width: 1, height: 2 }, pixels(9, 9, 9, 255, 9, 9, 9, 255))).not.toBe(look);
  });
});

describe('toBase64', () => {
  it('writes every byte', () => {
    expect(toBase64(Uint8Array.from([0, 1, 2, 3, 4, 250]))).toBe('AAECAwT6');
  });
});
