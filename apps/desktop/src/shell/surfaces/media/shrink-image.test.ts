import { describe, expect, it } from 'vitest';
import { bytesOfSlice, hasTransparency, thumbnailSize } from './shrink-image';

// Decoding and drawing need a real browser (the test DOM has no image decoder
// or canvas); they are checked in the running app. The sums are checked here.
describe('thumbnailSize', () => {
  it('shrinks the shorter side to a tile at twice the pixel density', () => {
    expect(thumbnailSize(4000, 3000)).toEqual({ width: 427, height: 320 });
  });

  it('keeps the longer side within 640 for a long strip', () => {
    expect(thumbnailSize(10_000, 100)).toEqual({ width: 640, height: 6 });
  });

  it('never makes a small image larger', () => {
    expect(thumbnailSize(100, 50)).toEqual({ width: 100, height: 50 });
  });
});

describe('bytesOfSlice', () => {
  it('decodes each slice alone, so the slices join into the whole image', () => {
    const whole = Uint8Array.from([0, 1, 2, 3, 4, 250]);
    const slices = ['AAEC', 'AwT6'];
    expect(Uint8Array.from(slices.flatMap((slice) => [...bytesOfSlice(slice)]))).toEqual(whole);
  });
});

describe('hasTransparency', () => {
  it('finds a pixel that is not fully opaque, so the copy keeps it as PNG', () => {
    expect(hasTransparency(Uint8ClampedArray.from([9, 9, 9, 255, 9, 9, 9, 255]))).toBe(false);
    expect(hasTransparency(Uint8ClampedArray.from([9, 9, 9, 255, 9, 9, 9, 254]))).toBe(true);
  });
});
