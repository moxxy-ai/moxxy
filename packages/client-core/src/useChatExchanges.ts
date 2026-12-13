import { useEffect, useState, useSyncExternalStore } from 'react';
import { api, getTransportRevision, subscribeTransport } from './transport.js';

interface Pending {
  readonly workspaceId: string;
  readonly messageIds: readonly string[];
}

/** One snapshot per transcript. An event received during the initial read wins. */
export function useChatExchanges(workspaceId: string | null): readonly string[] | undefined {
  const revision = useSyncExternalStore(subscribeTransport, getTransportRevision);
  const [snapshot, setSnapshot] = useState<Pending>();
  useEffect(() => {
    setSnapshot(undefined);
    if (!workspaceId) return;
    let ignoreInitial = false;
    let off: (() => void) | undefined;
    async function follow(id: string) {
      const host = api();
      off = host.subscribe('chat.pending.changed', (next) => {
        if (next.workspaceId !== id) return;
        ignoreInitial = true;
        setSnapshot(next);
      });
      const messageIds = await host.invoke('chat.pending', { workspaceId: id });
      if (!ignoreInitial) setSnapshot({ workspaceId: id, messageIds });
    }
    // On a disconnected surface, keep the log status until the host is back.
    void follow(workspaceId).catch(() => undefined);
    return () => {
      ignoreInitial = true;
      off?.();
    };
  }, [workspaceId, revision]);
  return snapshot?.workspaceId === workspaceId ? snapshot.messageIds : undefined;
}

export function endChatExchange(workspaceId: string, messageId: string): Promise<void> {
  return api().invoke('chat.endExchange', { workspaceId, messageId });
}
