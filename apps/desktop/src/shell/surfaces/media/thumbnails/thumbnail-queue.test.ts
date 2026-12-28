import { describe, expect, it } from 'vitest';
import { ThumbnailQueue } from './thumbnail-queue';

/** A queue whose jobs end when the test says so. */
function setup() {
  const queue = new ThumbnailQueue();
  const started: string[] = [];
  const ends = new Map<string, (ok: boolean) => void>();
  const add = (key: string) =>
    queue.add(key, () => {
      started.push(key);
      return new Promise((resolve, reject) => ends.set(key, (ok) => (ok ? resolve() : reject(new Error('no')))));
    });
  const end = async (key: string, ok = true) => {
    ends.get(key)?.(ok);
    await new Promise((resolve) => setTimeout(resolve));
  };
  return { queue, started, add, end };
}

describe('ThumbnailQueue', () => {
  it('draws one image at a time while nobody waits for them, in the order they came', async () => {
    const { started, add, end } = setup();
    void add('a');
    void add('b');
    void add('c');
    expect(started).toEqual(['a']);
    await end('a');
    expect(started).toEqual(['a', 'b']);
    await end('b', false);
    expect(started).toEqual(['a', 'b', 'c']);
  });

  it('draws those a tile in view waits for first, two at a time', async () => {
    const { queue, started, add, end } = setup();
    for (const key of ['a', 'b', 'c', 'd', 'e']) void add(key);
    queue.prefer('d');
    queue.prefer('e');
    expect(started).toEqual(['a', 'd']);
    await end('a');
    expect(started).toEqual(['a', 'd', 'e']);
    await end('d');
    expect(started).toEqual(['a', 'd', 'e']);
    await end('e');
    expect(started).toEqual(['a', 'd', 'e', 'b']);
  });

  it('puts an image back in the order it came once its last tile left the view', async () => {
    const { queue, started, add, end } = setup();
    for (const key of ['a', 'b', 'c']) void add(key);
    void add('d');
    const [first, second] = [queue.prefer('c'), queue.prefer('d')];
    const again = queue.prefer('d');
    expect(started).toEqual(['a', 'c']);
    second();
    second();
    await end('a');
    expect(started).toEqual(['a', 'c', 'd']);
    again();
    first();
    await end('c');
    await end('d');
    expect(started).toEqual(['a', 'c', 'd', 'b']);
  });

  it('draws an image asked for twice once, and tells both when it is done', async () => {
    const { started, add, end } = setup();
    const done: string[] = [];
    void add('a').then(() => done.push('first'));
    void add('a').then(() => done.push('second'));
    await end('a', false);
    expect(started).toEqual(['a']);
    expect(done).toEqual(['first', 'second']);
    void add('a');
    expect(started).toEqual(['a', 'a']);
  });
});
