import { useEffect, useState } from 'react';
import type { CapturedError } from '@moxxy/desktop-ipc-contract';
import { hostCall } from './hostCall';

/** What the host accepts from the window (`errorReport.capture` in the IPC contract). */
const MAX_NAME = 200;
const MAX_CODE = 100;
const MAX_STACK = 20_000;

/**
 * Hands a render error to the main process, which turns it into a report
 * (never the message; only Moxxy's own code locations) and sends it by itself
 * when the person enabled error diagnostics. Once per error.
 */
export function useCapturedError(error: Error): CapturedError | null {
  const [captured, setCaptured] = useState<CapturedError | null>(null);

  useEffect(() => {
    let current = true;
    const code: unknown = (error as Error & { code?: unknown }).code;
    void hostCall((host) =>
      host.invoke('errorReport.capture', {
        process: 'renderer',
        error: {
          name: error.name.slice(0, MAX_NAME),
          ...(typeof code === 'string' ? { code: code.slice(0, MAX_CODE) } : {}),
          ...(error.stack ? { stack: error.stack.slice(0, MAX_STACK) } : {}),
        },
      }),
    ).then((result) => {
      if (current && result) setCaptured(result);
    });
    return () => {
      current = false;
    };
  }, [error]);

  return captured;
}
