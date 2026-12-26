import { useEffect, useState } from 'react';
import { api } from './transport.js';

/** How often an output on screen is read again. */
const READ_EVERY_MS = 1000;

/**
 * What a background command of the conversation's agent has printed, read from
 * the host at once and again each second while it is `running`; `null` until
 * the first answer, and when the agent does not say.
 */
export function useWorkOutput(workspaceId: string | null, workId: string, running: boolean): string | null {
  const [read, setRead] = useState<{ readonly workId: string; readonly output: string | null } | null>(null);

  useEffect(() => {
    if (!workspaceId || !running) return undefined;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = async (): Promise<void> => {
      const output = await api()
        .invoke('session.readBackgroundOutput', { workspaceId, workId })
        .catch(() => undefined);
      if (!live) return;
      if (output !== undefined) setRead({ workId, output });
      timer = setTimeout(() => void ask(), READ_EVERY_MS);
    };
    void ask();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [workspaceId, workId, running]);

  return read?.workId === workId ? read.output : null;
}
