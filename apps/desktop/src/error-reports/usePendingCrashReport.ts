import { useCallback, useEffect, useState } from 'react';
import type { ErrorReport } from '@moxxy/desktop-ipc-contract';
import { hostCall } from './hostCall';

export interface PendingCrashReport {
  /** The crash the last run left for the person to review; null when none. */
  readonly report: ErrorReport | null;
  /** Forgets the crash for good, without sending it. */
  readonly dismiss: () => void;
  /** Hides the summary after the host sent (and so removed) the crash. */
  readonly clear: () => void;
}

export function usePendingCrashReport(): PendingCrashReport {
  const [report, setReport] = useState<ErrorReport | null>(null);

  useEffect(() => {
    let current = true;
    void hostCall((host) => host.invoke('errorReport.pendingCrash')).then((pending) => {
      if (current && pending) setReport(pending);
    });
    return () => {
      current = false;
    };
  }, []);

  const clear = useCallback(() => setReport(null), []);
  const dismiss = useCallback(() => {
    setReport(null);
    void hostCall((host) => host.invoke('errorReport.dismissCrash'));
  }, []);

  return { report, dismiss, clear };
}
