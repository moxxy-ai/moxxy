/** How many images are drawn at once while a tile in view waits for one. */
const AT_ONCE_IN_VIEW = 2;

interface Job {
  readonly run: () => Promise<void>;
  readonly done: Promise<void>;
  readonly finish: () => void;
  started: boolean;
}

/**
 * The order images are drawn in. Those a tile in view waits for go first, two
 * at a time; the rest follow one by one, in the order they came, so drawing
 * a whole chat ahead leaves the computer free for everything else.
 */
export class ThumbnailQueue {
  /** Waiting and running, by image, in the order they came. */
  private readonly jobs = new Map<string, Job>();
  /** How many tiles in view wait for each image. */
  private readonly wanted = new Map<string, number>();
  private running = 0;

  /** Runs `run` in its turn, once however often `key` is asked for meanwhile; resolves when it ended, well or not. */
  add(key: string, run: () => Promise<void>): Promise<void> {
    const known = this.jobs.get(key);
    if (known) return known.done;
    let finish: () => void = () => undefined;
    const done = new Promise<void>((resolve) => {
      finish = resolve;
    });
    this.jobs.set(key, { run, done, finish, started: false });
    this.next();
    return done;
  }

  /** A tile in view waits for `key`, until the returned function is called. */
  prefer(key: string): () => void {
    this.wanted.set(key, (this.wanted.get(key) ?? 0) + 1);
    this.next();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const left = (this.wanted.get(key) ?? 1) - 1;
      if (left > 0) this.wanted.set(key, left);
      else this.wanted.delete(key);
    };
  }

  private next(): void {
    const due = this.due();
    if (!due) return;
    const [key, job] = due;
    job.started = true;
    this.running += 1;
    void job
      .run()
      .catch(() => undefined)
      .finally(() => {
        this.running -= 1;
        this.jobs.delete(key);
        job.finish();
        this.next();
      });
    this.next();
  }

  private due(): [string, Job] | undefined {
    if (this.running >= AT_ONCE_IN_VIEW) return undefined;
    const waiting = [...this.jobs].filter(([, job]) => !job.started);
    return waiting.find(([key]) => this.wanted.has(key)) ?? (this.running === 0 ? waiting[0] : undefined);
  }
}
