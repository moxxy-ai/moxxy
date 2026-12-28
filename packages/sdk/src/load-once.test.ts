import { describe, expect, it } from 'vitest';
import { loadOnce } from './load-once.js';

describe('loadOnce', () => {
  it('loads nothing until it is asked, then once for everyone', async () => {
    let loads = 0;
    const get = loadOnce(async () => ({ load: (loads += 1) }));
    expect(loads).toBe(0);

    const [first, second] = await Promise.all([get(), get()]);

    expect(second).toBe(first);
    expect(await get()).toBe(first);
    expect(loads).toBe(1);
  });

  it('gives a failure to everyone waiting for it, and tries again on the next call', async () => {
    let loads = 0;
    const get = loadOnce(async () => {
      loads += 1;
      if (loads === 1) throw new Error('locked');
      return 'ready';
    });

    expect(await Promise.allSettled([get(), get()])).toMatchObject([
      { status: 'rejected', reason: { message: 'locked' } },
      { status: 'rejected', reason: { message: 'locked' } },
    ]);
    expect(await get()).toBe('ready');
    expect(loads).toBe(2);
  });
});
