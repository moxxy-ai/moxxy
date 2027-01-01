import { afterEach, describe, expect, it, vi } from 'vitest';
import { hurryPauses } from './hurried-pauses.js';

let stop = (): void => undefined;
afterEach(() => stop());

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('hurried pauses', () => {
  it('lets a pause of seconds pass in a moment, in order, and real pauses return after it', async () => {
    const real = globalThis.setTimeout;
    stop = hurryPauses();
    const passed: string[] = [];
    const began = performance.now();

    await Promise.all([pause(5_000).then(() => passed.push('long')), pause(500).then(() => passed.push('short'))]);

    expect(passed).toEqual(['short', 'long']);
    expect(performance.now() - began).toBeLessThan(2_500);
    stop();
    expect(globalThis.setTimeout).toBe(real);
  });

  it('are as short on a system that wakes a timer only every 16 ms, as Windows does', async () => {
    const every = globalThis.setInterval;
    const coarse = vi.spyOn(globalThis, 'setInterval').mockImplementation(((work: () => void, ms = 0) => every(work, Math.max(ms, 16))) as typeof setInterval);
    stop = hurryPauses();
    coarse.mockRestore();
    const began = performance.now();

    await pause(20_000);

    expect(performance.now() - began).toBeLessThan(1_500);
  });
});
