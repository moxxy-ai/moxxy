import { useEffect, useState } from 'react';
import { api, toErrorMessage } from '@moxxy/client-core';
import type { ProviderInfo } from './types';
import { watchModelCatalog } from './watchModelCatalog';

interface Catalog {
  readonly providers: ReadonlyArray<ProviderInfo>;
  readonly activeProvider: string | null;
}

/** The app runner discovers signed-in agents and their live models. A bot's
 * dedicated runner owns its conversation, but only has the fallback lists. */
export function useWorkspaceModelCatalog(workspaceId: string | null) {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setCatalog(null);
    setError(null);
    if (!workspaceId) return;
    return watchModelCatalog(
      () => api().invoke('session.info', { workspaceId }),
      (info) => {
        if (!info) return;
        setCatalog({ providers: info.providers, activeProvider: info.activeProvider });
        setError(null);
      },
      (e) => setError(toErrorMessage(e)),
    );
  }, [workspaceId]);

  return { catalog, error };
}
