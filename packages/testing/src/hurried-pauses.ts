import { vi } from 'vitest';

const TIMES_FASTER = 50;
/** How often the clock moves; a system may wake it more rarely (Windows: every 16 ms). */
const STEP_MS = 2;
/** The most that passes at once, so a time limit still holds for real work after the computer was busy elsewhere. */
const LONGEST_STEP_MS = 2_000;

/**
 * Pauses (`setTimeout`) pass fifty times faster until the returned function is
 * called, for code that waits seconds between attempts. Work goes at its own
 * speed, so what waits for real work with a time limit still gets it.
 */
export function hurryPauses(): () => void {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  let moved = performance.now();
  const clock = setInterval(() => {
    const now = performance.now();
    vi.advanceTimersByTime(Math.min(Math.round((now - moved) * TIMES_FASTER), LONGEST_STEP_MS));
    moved = now;
  }, STEP_MS);
  return () => {
    clearInterval(clock);
    vi.useRealTimers();
  };
}
