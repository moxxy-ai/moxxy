import type { BigIntStats } from 'node:fs';

/** Clocks of some file systems tick this rarely: two changes within one tick carry the same time. */
const SETTLED_AFTER_MS = 2000;

/**
 * What files hashed to, for as long as they stay the same files. A file is
 * known by its place on the disk, its size and its times, the change time
 * among them, which the system moves on with every change, also when a program
 * sets the other time back; a rename keeps all of them. One changed a moment
 * ago is not remembered, since a second change could carry the same time.
 */
export class FileDigests {
  private readonly known = new Map<string, string>();

  get(stat: BigIntStats): string | undefined {
    return this.known.get(identity(stat));
  }

  /** `stat` was taken before the file was read, so a change since then has another identity. */
  set(stat: BigIntStats, digest: string): void {
    if (Date.now() - Number(stat.ctimeMs) < SETTLED_AFTER_MS) return;
    this.known.set(identity(stat), digest);
  }

  clear(): void {
    this.known.clear();
  }
}

const identity = (stat: BigIntStats): string => [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':');
