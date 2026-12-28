import { useEffect, useState } from 'react';

/** How long the window says that an agent is being checked. Nobody waits longer for a sign-in check anywhere in Moxxy. */
export const CHECKING_SHOWN_FOR_MS = 30_000;

/** True once `waiting` has lasted `limitMs`, until it ends. */
export function useOverdue(waiting: boolean, limitMs = CHECKING_SHOWN_FOR_MS): boolean {
  const [overdue, setOverdue] = useState(false);
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setOverdue(true), limitMs);
    return () => {
      clearTimeout(timer);
      setOverdue(false);
    };
  }, [waiting, limitMs]);
  return overdue;
}
