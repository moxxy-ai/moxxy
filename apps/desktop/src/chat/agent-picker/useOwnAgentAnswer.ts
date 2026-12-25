import { useEffect, useState } from 'react';
import type { SessionInfo } from './types';
import { CHECKING_SHOWN_FOR_MS } from './useOverdue';

/** `checking`: the agent has not said yet whether it is signed in. `silent`: the same, for longer than anyone waits. */
export type AwaitedAnswer = 'checking' | 'silent';

/** Since when each run waits for its agent. Outside the components, as a chat can be left and opened again meanwhile. */
const waitingSince = new Map<string, number>();

/**
 * Whether the chat still waits for the agent it runs on, or null. The chat
 * works meanwhile: a message waits for the agent, and another model can be picked.
 * `info` is null while the chat is being read, which says nothing about the agent.
 */
export function useOwnAgentAnswer(workspaceId: string, info: SessionInfo | null): AwaitedAnswer | null {
  const [overdue, setOverdue] = useState(false);
  const waiting = info && waitsForOwnAgent(info);
  // A new runner asks the agent anew.
  const run = `${workspaceId}:${info?.sessionId ?? ''}`;

  useEffect(() => {
    if (waiting === null) return;
    if (!waiting) {
      waitingSince.delete(run);
      return;
    }
    const since = waitingSince.get(run) ?? Date.now();
    waitingSince.set(run, since);
    const left = since + CHECKING_SHOWN_FOR_MS - Date.now();
    setOverdue(left <= 0);
    if (left <= 0) return;
    const timer = setTimeout(() => setOverdue(true), left);
    return () => clearTimeout(timer);
  }, [run, waiting]);

  if (!waiting) return null;
  return overdue ? 'silent' : 'checking';
}

function waitsForOwnAgent({ activeProvider, providers, readyProviders }: SessionInfo): boolean {
  if (!activeProvider || !readyProviders || readyProviders.includes(activeProvider)) return false;
  const own = providers.find((p) => p.name === activeProvider);
  // A signed-out agent has answered; the chat says so in its own place.
  return own?.agentName !== undefined && own.agentCli?.signedIn !== false;
}
