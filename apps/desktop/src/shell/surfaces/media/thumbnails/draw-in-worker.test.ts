import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { workerDrawer } from './draw-in-worker';

/** Stands in for the browser's worker: answers when the test says so. */
class FakeWorker {
  static made: FakeWorker[] = [];
  asked: Array<{ id: number; src: string }> = [];
  ended = false;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: { preventDefault: () => void }) => void) | null = null;
  constructor() {
    FakeWorker.made.push(this);
  }
  postMessage(request: { id: number; src: string }): void {
    this.asked.push(request);
  }
  terminate(): void {
    this.ended = true;
  }
  answer(at: number, drawing: unknown): void {
    this.onmessage?.({ data: { id: this.asked[at]?.id, drawing } });
  }
}
const only = (): FakeWorker => {
  const [worker, ...more] = FakeWorker.made;
  if (!worker || more.length > 0) throw new Error(`${FakeWorker.made.length} workers were made`);
  return worker;
};
const drawing = { whole: { width: 1, height: 1 }, mediaType: 'image/jpeg', base64: 'AAAA' };

beforeEach(() => {
  FakeWorker.made = [];
  vi.useFakeTimers();
  vi.stubGlobal('Worker', FakeWorker);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('workerDrawer', () => {
  it('gives each image the drawing made of it, from one worker', async () => {
    const draw = workerDrawer();
    const [first, second] = [draw({ src: 'a', compare: true }), draw({ src: 'b', compare: false })];
    expect(only().asked).toEqual([
      expect.objectContaining({ src: 'a', compare: true }),
      expect.objectContaining({ src: 'b', compare: false }),
    ]);
    only().answer(1, null);
    only().answer(0, drawing);
    expect(await second).toBeNull();
    expect(await first).toEqual(drawing);
  });

  it('gives the worker back once it had nothing to draw for a while, and makes a new one when needed', async () => {
    const draw = workerDrawer();
    const first = draw({ src: 'a', compare: false });
    vi.advanceTimersByTime(60_000);
    expect(only().ended).toBe(false);
    only().answer(0, drawing);
    await first;
    vi.advanceTimersByTime(1_000);
    void draw({ src: 'b', compare: false });
    vi.advanceTimersByTime(60_000);
    expect(only().ended).toBe(false);
    only().answer(1, drawing);
    vi.advanceTimersByTime(60_000);
    expect(only().ended).toBe(true);
    void draw({ src: 'c', compare: false });
    expect(FakeWorker.made).toHaveLength(2);
  });

  it('draws nothing where no worker runs, and tries again with the next image', async () => {
    const draw = workerDrawer();
    const waiting = [draw({ src: 'a', compare: false }), draw({ src: 'b', compare: false })];
    only().onerror?.({ preventDefault: () => undefined });
    expect(await Promise.all(waiting)).toEqual([null, null]);
    void draw({ src: 'c', compare: false });
    expect(FakeWorker.made).toHaveLength(2);

    vi.stubGlobal('Worker', class {
      constructor() {
        throw new Error('blocked');
      }
    });
    expect(await workerDrawer()({ src: 'a', compare: false })).toBeNull();
  });
});
