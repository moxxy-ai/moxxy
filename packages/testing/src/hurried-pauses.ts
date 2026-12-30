import { vi } from 'vitest';

/** How much faster pauses pass: long enough steps for a test, short enough that a time limit still holds for real work. */
const STEP_MS = 2;
const PASSES_MS = 100;

/**
 * Pauses (`setTimeout`) pass fifty times faster until the returned function is
 * called, for code that waits seconds between attempts. Work goes at its own
 * speed, so what waits for real work with a time limit still gets it.
 */
export function hurryPauses(): () => void {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const clock = setInterval(() => vi.advanceTimersByTime(PASSES_MS), STEP_MS);
  return () => {
    clearInterval(clock);
    vi.useRealTimers();
  };
}
