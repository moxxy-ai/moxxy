import { useEffect, useMemo, useState } from 'react';
import { api, isProviderChecking, isProviderConnected } from '@moxxy/client-core';
import type { ProviderEntry } from '@moxxy/desktop-ipc-contract';
import type { ProviderInfo } from './types';
import { useOverdue } from './useOverdue';
import { watchModelCatalog } from './watchModelCatalog';

export interface ProviderRow {
  readonly name: string;
  /** `checking`: not known yet whether it is signed in, so not to be picked. `silent`: the same, for longer than anyone waits. */
  readonly state: 'connected' | 'checking' | 'silent';
}

export interface ProviderGroups {
  /** SDK · OAuth login: the agent app installed on this computer does the work. */
  readonly agents: ReadonlyArray<ProviderRow>;
  /** API · API key login: Moxxy does the work and calls the model through its API. */
  readonly models: ReadonlyArray<ProviderRow>;
  /** Settings has not said yet which providers are connected. */
  readonly loading: boolean;
}

/**
 * The providers the picker offers: the ones Settings → Providers shows as
 * connected, read from the same `settings.providers` answer, so a provider with
 * no key, a signed-out agent or a local server that does not answer is not
 * offered here either. An agent that has yet to say whether it is signed in
 * keeps its place without being offered. The running provider always stays.
 * Until Settings answers only the running provider shows; when it cannot
 * answer, all do.
 */
export function useConnectedProviders(
  workspaceId: string | null | undefined,
  providers: ReadonlyArray<ProviderInfo>,
  activeProvider: string | null,
): ProviderGroups {
  const [answer, setAnswer] = useState<SignIns | 'loading' | 'unknown'>(workspaceId ? 'loading' : 'unknown');

  useEffect(() => {
    if (!workspaceId) {
      setAnswer('unknown');
      return;
    }
    setAnswer('loading');
    return watchModelCatalog(
      () => api().invoke('settings.providers', { workspaceId }),
      (entries) => setAnswer(signInsOf(entries)),
      () => setAnswer('unknown'),
    );
  }, [workspaceId]);

  const checking = typeof answer !== 'string' && [...answer].some(([name, state]) => name !== activeProvider && state === 'checking');
  const overdue = useOverdue(checking);

  return useMemo(() => {
    const stateOf = (name: string): ProviderRow['state'] | null => {
      if (name === activeProvider || answer === 'unknown') return 'connected';
      if (answer === 'loading') return null;
      const state = answer.get(name) ?? null;
      return state === 'checking' && overdue ? 'silent' : state;
    };
    const rows = (group: ReadonlyArray<ProviderInfo>): ProviderRow[] =>
      group.flatMap(({ name }) => {
        const state = stateOf(name);
        return state ? [{ name, state }] : [];
      });
    return {
      agents: rows(providers.filter((p) => p.agentName !== undefined)),
      models: rows(providers.filter((p) => p.agentName === undefined)),
      loading: answer === 'loading',
    };
  }, [providers, activeProvider, answer, overdue]);
}

/** The providers that are connected or still being checked; the others are not in it. */
type SignIns = ReadonlyMap<string, 'connected' | 'checking'>;

function signInsOf(entries: ReadonlyArray<ProviderEntry>): SignIns {
  const states = new Map<string, 'connected' | 'checking'>();
  for (const entry of entries) {
    if (isProviderConnected(entry)) states.set(entry.name, 'connected');
    else if (isProviderChecking(entry)) states.set(entry.name, 'checking');
  }
  return states;
}
