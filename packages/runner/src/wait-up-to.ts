import { waitFor, type WaitOutcome } from '@moxxy/sdk';

/**
 * Wait for `work` to settle, up to the limit and no longer than `signal` lets
 * it. The work goes on either way, and how it ended is not looked at here.
 */
export async function waitUpTo(
  limitMs: number,
  work: Promise<unknown>,
  signal: AbortSignal,
): Promise<WaitOutcome<true>['status']> {
  let done = false;
  const { status } = await waitFor(() => done || undefined, {
    wakeOn: [
      (wake) => {
        const settle = (): void => {
          done = true;
          wake();
        };
        work.then(settle, settle);
        return () => undefined;
      },
    ],
    timeoutMs: limitMs,
    signal,
  });
  return status;
}
