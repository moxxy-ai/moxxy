import type { ChildProcess } from 'node:child_process';

const SIGKILL_GRACE_MS = 2_000;
/** A killed process is gone within milliseconds; one the system cannot end is
 *  not waited for longer than this. */
const KILLED_GRACE_MS = 1_000;

export function isRunning(child: ChildProcess): boolean {
  return child.exitCode === null && child.signalCode === null;
}

/**
 * SIGTERM the child, then SIGKILL if it hasn't exited within the grace
 * window — so a wedged `moxxy serve` can't survive as a zombie holding
 * the socket after the desktop quits. One that already `endsItself` gets the
 * same window without the signal, which on Windows would end it at once.
 * Resolves once the child is gone or the grace elapses.
 */
export function terminateChild(child: ChildProcess, { endsItself = false }: { readonly endsItself?: boolean } = {}): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  // A child whose start failed has no pid and no process to stop. Signalling it
  // anyway reached kill(0, SIGTERM) on Node 22: the app's whole process group.
  if (child.pid === undefined) return Promise.resolve();
  return new Promise<void>((resolve) => {
    let timer = setTimeout(() => {
      try {
        if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      } catch {
        /* already dead */
      }
      timer = setTimeout(resolve, KILLED_GRACE_MS);
    }, SIGKILL_GRACE_MS);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
    if (endsItself) return;
    try {
      child.kill('SIGTERM');
    } catch {
      clearTimeout(timer);
      resolve();
    }
  });
}
