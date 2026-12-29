import type { Drawing, DrawRequest } from './drawing';

/** Draws a small copy of an image; null when it cannot be made. */
export type DrawThumbnail = (request: DrawRequest) => Promise<Drawing | null>;

/** Longer than between two pictures of one turn; after it the worker's memory goes back. */
const UNUSED_FOR_MS = 20_000;

interface Answer {
  readonly id: number;
  readonly drawing: Drawing | null;
}

/** Draws in a worker of its own, started with the first image and ended once there was nothing to draw for a while. */
export function workerDrawer(): DrawThumbnail {
  const waiting = new Map<number, (drawing: Drawing | null) => void>();
  let worker: Worker | null = null;
  let unused: ReturnType<typeof setTimeout> | undefined;
  let lastId = 0;

  const end = (): void => {
    worker?.terminate();
    worker = null;
    const left = [...waiting.values()];
    waiting.clear();
    for (const answer of left) answer(null);
  };
  const start = (): Worker => {
    const made = new Worker(new URL('./thumbnail.worker.ts', import.meta.url), { type: 'module' });
    made.onmessage = ({ data }: MessageEvent<Answer>) => {
      waiting.get(data.id)?.(data.drawing);
      waiting.delete(data.id);
      if (waiting.size === 0) unused = setTimeout(end, UNUSED_FOR_MS);
    };
    // It did not load, or ran out of memory: no answer will come.
    made.onerror = (event) => {
      event.preventDefault();
      end();
    };
    return made;
  };

  return (request) =>
    new Promise((resolve) => {
      clearTimeout(unused);
      lastId += 1;
      waiting.set(lastId, resolve);
      try {
        worker ??= start();
        worker.postMessage({ id: lastId, ...request });
      } catch {
        end();
      }
    });
}
