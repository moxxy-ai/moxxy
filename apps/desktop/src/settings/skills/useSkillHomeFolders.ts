import { useCallback, useEffect, useState } from 'react';
import { api } from '@moxxy/client-core';

export interface SkillHomeFoldersState {
  readonly loading: boolean;
  /** Whether Moxxy also loads `~/.claude/skills` and `~/.agents/skills`. */
  readonly enabled: boolean;
  readonly busy: boolean;
  readonly error: string | null;
  readonly setEnabled: (enabled: boolean) => Promise<void>;
}

/**
 * Owns IPC and async state for the Skills switch that adds the home Claude
 * Code and Codex skill folders. The choice lives in the config every surface
 * reads; saving it restarts the runners, then `onChanged` re-reads the list.
 */
export function useSkillHomeFolders(onChanged: () => Promise<void>): SkillHomeFoldersState {
  const [loading, setLoading] = useState(true);
  const [enabled, setStored] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    void api()
      .invoke('settings.skillHomeFolders')
      .then((value) => {
        if (current) setStored(value);
      })
      .catch((reason: unknown) => {
        if (current) setError(errorMessage(reason));
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, []);

  const setEnabled = useCallback(
    async (next: boolean) => {
      setBusy(true);
      setError(null);
      try {
        await api().invoke('settings.setSkillHomeFolders', { enabled: next });
        setStored(next);
        await onChanged();
      } catch (reason) {
        setError(errorMessage(reason));
      } finally {
        setBusy(false);
      }
    },
    [onChanged],
  );

  return { loading, enabled, busy, error, setEnabled };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
