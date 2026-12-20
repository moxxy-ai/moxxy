import { api } from '@moxxy/client-core';
import type { MoxxyApi } from '@moxxy/desktop-ipc-contract';

/**
 * One call to the main process that never throws. Error reporting runs on the
 * error screen itself, so a host that cannot be reached (or a transport not
 * set up yet) must leave that screen working: the answer is just `undefined`.
 */
export function hostCall<T>(run: (host: MoxxyApi) => Promise<T>): Promise<T | undefined> {
  try {
    return run(api()).catch(() => undefined);
  } catch {
    return Promise.resolve(undefined);
  }
}
