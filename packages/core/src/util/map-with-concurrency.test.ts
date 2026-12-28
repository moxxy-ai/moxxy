import { describe, expect, it } from 'vitest';
import { mapWithConcurrency } from './map-with-concurrency.js';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('mapWithConcurrency', () => {
  it('keeps the order of the input, whichever item finishes first', async () => {
    expect(await mapWithConcurrency([30, 1, 15], 3, async (ms, index) => { await wait(ms); return `${index}:${ms}`; }))
      .toEqual(['0:30', '1:1', '2:15']);
  });

  it('has at most the given number in flight', async () => {
    let open = 0;
    let most = 0;
    await mapWithConcurrency(Array.from({ length: 20 }), 4, async () => {
      most = Math.max(most, ++open);
      await wait(1);
      open -= 1;
    });
    expect(most).toBe(4);
  });

  it('gives an empty list back for one, and passes a failure on', async () => {
    expect(await mapWithConcurrency([], 4, async () => 1)).toEqual([]);
    await expect(mapWithConcurrency([1], 4, async () => { throw new Error('no'); })).rejects.toThrow('no');
  });
});
