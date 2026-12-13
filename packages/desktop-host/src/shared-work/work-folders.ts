import { realpath } from 'node:fs/promises';
import { waitFor } from '@moxxy/sdk';

/** Only the lifetime of a potentially writing step holds its working directory. */
export class WorkFolders {
  private readonly held = new Set<string>();
  private readonly listeners = new Set<() => void>();

  async acquire(cwd: string, signal: AbortSignal, queued: () => Promise<void>): Promise<() => void> {
    const path = await realpath(cwd);
    const key = process.platform === 'win32' ? path.toLowerCase() : path;
    if (this.held.has(key)) await queued();
    const result = await waitFor(() => {
      if (this.held.has(key)) return undefined;
      this.held.add(key);
      return true;
    }, {
      signal,
      wakeOn: [(wake) => {
        this.listeners.add(wake);
        return () => this.listeners.delete(wake);
      }],
    });
    if (result.status !== 'ready') throw new Error('Stopped while waiting for the folder.');
    return () => {
      this.held.delete(key);
      for (const listener of [...this.listeners]) listener();
    };
  }
}
