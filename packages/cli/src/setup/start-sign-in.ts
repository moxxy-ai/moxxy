import type { Session } from '@moxxy/core';
import { providerSignIns } from '@moxxy/runner';
import { waitUpTo } from '@moxxy/sdk';

/**
 * The longest a start waits for an agent to say whether it is signed in. It can
 * wait twice, for the default provider and for the one the conversation ran on,
 * and the desktop gives a runner 45 s in all, a cold start of the PC included.
 */
export const START_SIGN_IN_LIMIT_MS = 10_000;

export interface StartSignIn {
  /** False for an agent that has not answered by the limit. */
  readonly answered: boolean;
  /** Make the provider the active one. */
  readonly activate: () => void;
}

/**
 * Wait for what `name` needs to run a session. With `openSoon`, for a session
 * people use at once, an agent that takes too long does not hold up the start:
 * the session runs on it all the same and waits for it in the background.
 * Rejects when the provider says that it cannot be used.
 */
export async function signInAtStart(
  session: Session,
  name: string,
  credentials: Promise<Record<string, unknown>>,
  openSoon: boolean,
): Promise<StartSignIn> {
  const isAgent = session.providers.list().some((p) => p.name === name && p.agentName !== undefined);
  if (openSoon && isAgent && (await waitUpTo(START_SIGN_IN_LIMIT_MS, credentials, session.signal)) !== 'ready') {
    return { answered: false, activate: () => providerSignIns(session).startOn(name, credentials) };
  }
  const config = await credentials;
  return { answered: true, activate: () => void session.providers.setActive(name, config) };
}
