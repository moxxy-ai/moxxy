/**
 * Session-info state + the provider/model/mode mutations the composer needs,
 * extracted from the old `AgentPicker` container so two presentations can
 * share one fetch: the Mode submenu in the composer's "+" overflow and the
 * model/context control on the right of the toolbar.
 *
 * Owns the `session.info` fetch (with the fresh-runner retry), the shared
 * per-session model override (`chatStore` mirror), and the optimistic mode
 * flip. Switching a provider hits `session.setProvider`; picking a model
 * commits `session.setModel`; switching a mode commits `session.setMode` then
 * dispatches the canonical refresh event so every info-derived surface re-reads.
 */

import { useEffect, useState, useSyncExternalStore } from 'react';
import { api, chatStore, toErrorMessage, useConnection } from '@moxxy/client-core';
import { startingModel } from '@moxxy/sdk/starting-model';
import { SESSION_INFO_REFRESH_EVENT, type SessionInfo } from './types';
import { useOwnAgentAnswer, type AwaitedAnswer } from './useOwnAgentAnswer';
import { useWorkspaceModelCatalog } from './useWorkspaceModelCatalog';
import { isSessionInfoReady } from '../../app-session-readiness';
import { applyModelPreference, setModelPreference } from './modelPreferences';
import { isSwitchingProvider, switchProvider, useAwaitedProvider } from './providerSwitch';
import { pushToast } from '../../notices/toast-store';

const SESSION_INFO_RETRY_MS = 250;

export interface AgentSession {
  readonly catalogWorkspaceId?: string;
  /** Latest ready session.info, or null until the runner exposes providers. */
  readonly info: SessionInfo | null;
  /** Shared per-session model override (null = runner's default). */
  readonly selectedModel: string | null;
  /** The provider a switch waits for: Moxxy asks it whether it is signed in. Null when none does. */
  readonly awaitedProvider?: string | null;
  /** Set while the agent the chat runs on has not said whether it is signed in. */
  readonly ownAgentAnswer?: AwaitedAnswer | null;
  /** Selectable modes. */
  readonly modes: ReadonlyArray<string>;
  /** Optimistically switch the active mode (fire-and-forget RPC + refresh). */
  readonly onMode: (next: string) => void;
  /** Commit a provider (if changed) + model selection; a refusal is shown as a toast. */
  readonly onPickProviderModel: (
    provider: string,
    model: string | null,
    contextWindow?: number,
  ) => Promise<void>;
}

/**
 * Who keeps the chat's model when it is not the app's own pick — a bot's chat
 * runs the bot's model, which the host pushes here (`session.model.changed`).
 */
export interface ModelOwner {
  readonly catalogWorkspaceId?: string | null;
  /** Save `model` of `provider` as the owner's model. */
  readonly pick: (provider: string, model: string) => Promise<void>;
}

export function useAgentSession(
  workspaceId: string,
  disabled: boolean,
  modelOwner?: ModelOwner,
): AgentSession {
  const [sessionInfo, setInfo] = useState<SessionInfo | null>(null);
  const { snapshot } = useConnection(workspaceId);
  const connectedRefreshKey =
    snapshot?.phase.phase === 'connected'
      ? `${snapshot.phase.sessionId}:${snapshot.phase.activeProvider ?? ''}:${snapshot.phase.activeMode ?? ''}`
      : snapshot?.phase.phase ?? 'missing';
  const runnerConnected = snapshot?.phase.phase === 'connected';
  const ownsModel = modelOwner !== undefined;
  const catalogWorkspaceId = modelOwner?.catalogWorkspaceId ?? null;
  const { catalog } = useWorkspaceModelCatalog(catalogWorkspaceId);
  const info = sessionInfo && catalog ? { ...sessionInfo, providers: catalog.providers } : sessionInfo;
  const selectedModel = useSyncExternalStore(chatStore.subscribe, () =>
    chatStore.getModel(workspaceId),
  );
  const awaitedProvider = useAwaitedProvider(workspaceId);
  const ownAgentAnswer = useOwnAgentAnswer(workspaceId, sessionInfo);

  const refresh = (): void => {
    void api()
      .invoke('session.info', { workspaceId })
      .then((raw) => setInfo(raw))
      .catch(() => {});
  };

  useEffect(() => {
    let cancelled = false;
    let retryTimer: number | undefined;
    const scheduleRetry = (fetchInfo: () => void): void => {
      if (cancelled) return;
      window.clearTimeout(retryTimer);
      retryTimer = window.setTimeout(fetchInfo, SESSION_INFO_RETRY_MS);
    };
    setInfo(null);
    const fetchInfo = (): void => {
      window.clearTimeout(retryTimer);
      void api()
        .invoke('session.info', { workspaceId })
        .then((raw) => {
          if (cancelled) return;
          if (!isSessionInfoReady(raw)) {
            setInfo(null);
            scheduleRetry(fetchInfo);
            return;
          }
          setInfo(raw);
        })
        .catch(() => scheduleRetry(fetchInfo));
    };
    fetchInfo();
    // Re-fetch when something switched the mode out-of-band (e.g. the Goal
    // button) so the picker doesn't show a stale value.
    window.addEventListener(SESSION_INFO_REFRESH_EVENT, fetchInfo);
    return () => {
      cancelled = true;
      window.clearTimeout(retryTimer);
      window.removeEventListener(SESSION_INFO_REFRESH_EVENT, fetchInfo);
    };
  }, [workspaceId, disabled, connectedRefreshKey, runnerConnected]);

  useEffect(() => {
    const provider = info?.activeProvider;
    // The owner's model arrives from the host; the app's saved pick must not
    // overwrite it.
    if (!provider || ownsModel) return;
    void applyModelPreference(workspaceId, provider);
  }, [info?.activeProvider, workspaceId, ownsModel]);

  const onMode = (next: string): void => {
    // Optimistic flip so the picker updates instantly — the IPC fires a
    // fire-and-forget RPC, then the refresh below confirms. Without this the
    // value visibly snaps back to the old one for a beat.
    setInfo((cur) => (cur ? { ...cur, activeMode: next } : cur));
    void (async () => {
      try {
        await api().invoke('session.setMode', { workspaceId, mode: next });
      } catch {
        /* fall through — the refresh below restores the true value */
      }
      // Canonical "mode changed" signal: this hook's own listener re-reads
      // (confirming the flip + the new badge) and the composer's goal banner
      // lights up / clears — so a picker-driven switch behaves like the Goal
      // button, which already dispatches this event.
      window.dispatchEvent(new CustomEvent(SESSION_INFO_REFRESH_EVENT));
    })();
  };

  const onPickProviderModel = async (
    provider: string,
    model: string | null,
    contextWindow?: number,
  ): Promise<void> => {
    if (modelOwner) {
      // An owner's model always names one: a provider alone means the one a new conversation starts on.
      const offered = info?.providers.find((p) => p.name === provider);
      const modelId = model ?? (offered ? startingModel(offered) : undefined);
      if (modelId) await modelOwner.pick(provider, modelId);
      return;
    }
    try {
      // A switch that still waits would count after this pick, so the runner has to hear of it, also of one back to
      // the provider the chat runs on.
      const switches = info !== null && (provider !== info.activeProvider || isSwitchingProvider(workspaceId));
      if (switches && !(await switchProvider(workspaceId, provider))) return;
      await api().invoke('session.setModel', {
        workspaceId,
        model,
        contextWindow: contextWindow ?? null,
      });
    } catch (error) {
      pushToast({
        id: `model-pick:${workspaceId}`,
        tone: 'error',
        title: 'The model was not changed',
        body: toErrorMessage(error),
      });
      return;
    }
    chatStore.setModel(workspaceId, model, contextWindow ?? null);
    setModelPreference(workspaceId, provider, model, contextWindow ?? null);
    refresh();
  };

  const modes = info?.modes ?? [];

  return {
    info,
    catalogWorkspaceId: catalogWorkspaceId ?? workspaceId,
    selectedModel,
    awaitedProvider,
    ownAgentAnswer,
    modes,
    onMode,
    onPickProviderModel,
  };
}
