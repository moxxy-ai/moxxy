import { useCallback, useState } from 'react';
import { api, toErrorMessage } from '@moxxy/client-core';

export interface ChatFolder {
  /** The folder the chat works in when it has its own; null in the workspace folder. */
  readonly folder: string | null;
  /** Whether the runner can give a chat its own folder (older runners cannot). */
  readonly available: boolean;
  /** Let the person pick the chat's folder in the system dialog. */
  readonly pick: () => Promise<void>;
  /** Take the chat back to the workspace folder. */
  readonly clear: () => Promise<void>;
  /** Why the last change failed, until dismissed. */
  readonly error: string | null;
  readonly dismissError: () => void;
}

/**
 * The folder of a chat, read from the runner's session info (every surface of
 * the conversation sees the same one) and changed through the main process,
 * which shows the system dialog: the renderer never names a path.
 */
export function useChatFolder(
  workspaceId: string,
  info: { readonly workingDirectory?: string | null } | null | undefined,
): ChatFolder {
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async (change: () => Promise<unknown>) => {
    setError(null);
    try {
      await change();
    } catch (e) {
      setError(toErrorMessage(e));
    }
  }, []);
  const pick = useCallback(
    () => run(() => api().invoke('session.pickWorkingDirectory', { workspaceId })),
    [run, workspaceId],
  );
  const clear = useCallback(
    () => run(() => api().invoke('session.clearWorkingDirectory', { workspaceId })),
    [run, workspaceId],
  );
  const dismissError = useCallback(() => setError(null), []);
  return {
    folder: info?.workingDirectory ?? null,
    available: info?.workingDirectory !== undefined,
    pick,
    clear,
    error,
    dismissError,
  };
}
