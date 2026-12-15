/**
 * The order a chat's thumbnails are asked for. The host serves one chat's
 * media one request at a time, so every thumbnail asked for at once would stand
 * in front of the picture the user clicks. Here a chat has at most one
 * thumbnail on its way; a tile that leaves the view before its turn is never
 * asked for; and while a whole image is read (a preview), no new thumbnail
 * starts, so the image waits for one thumbnail at most.
 */
export class ThumbnailQueue {
  private readonly waiting: Array<() => Promise<unknown>> = [];
  private running = false;
  private holds = 0;

  /** Runs `job` in its turn. The returned function drops it if it has not started yet. */
  request(job: () => Promise<unknown>): () => void {
    this.waiting.push(job);
    this.next();
    return () => {
      const at = this.waiting.indexOf(job);
      if (at >= 0) this.waiting.splice(at, 1);
    };
  }

  /** Whether a whole image is being read; a long job stops at its next step and asks again. */
  get held(): boolean {
    return this.holds > 0;
  }

  /** Starts no new job until the returned function is called. */
  hold(): () => void {
    this.holds += 1;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.holds -= 1;
      this.next();
    };
  }

  private next(): void {
    if (this.running || this.holds > 0) return;
    const job = this.waiting.shift();
    if (!job) return;
    this.running = true;
    void job()
      .catch(() => undefined)
      .finally(() => {
        this.running = false;
        this.next();
      });
  }
}

const queues = new Map<string, ThumbnailQueue>();

/** The queue of one chat's thumbnails. */
export function thumbnailQueueOf(workspaceId: string): ThumbnailQueue {
  let queue = queues.get(workspaceId);
  if (!queue) {
    queue = new ThumbnailQueue();
    queues.set(workspaceId, queue);
  }
  return queue;
}

/** Test seam: forget every chat's queue. */
export function __clearThumbnailQueues(): void {
  queues.clear();
}
