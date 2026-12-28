import type { Session } from '@moxxy/core';
import { refreshProviderReadiness, startRunnerServer, type RunnerServer } from '@moxxy/runner';

export interface OpenRunnerOptions {
  /** Channels start inside this runner next: they read the sign-ins straight from the session, so it waits for them. */
  readonly channelsInProcess: boolean;
}

/**
 * Open the runner's socket, then look at what a chat does not need to begin
 * (see {@link checkAgents}). Attached clients get each result pushed.
 *
 * Rejects when the socket is taken by another runner.
 */
export async function openRunner(session: Session, opts: OpenRunnerOptions): Promise<RunnerServer> {
  const server = await startRunnerServer(session);
  const signInsKnown = checkAgents(session, () => server.checkProviders());
  if (opts.channelsInProcess) await signInsKnown;
  return server;
}

/**
 * Which other providers are signed in, and after that where the agent
 * connections' CLIs stand (now and every hour). In that order, not together:
 * both start every agent's CLI. Settles, never rejecting, once the sign-ins
 * are known or nobody waits for them any longer.
 */
export async function checkAgents(
  session: Session,
  checkSignIns: () => Promise<void> = () => refreshProviderReadiness(session),
): Promise<void> {
  try {
    await checkSignIns();
  } catch (err) {
    session.logger.warn('could not check which providers are signed in', {
      error: err instanceof Error ? err.message : String(err),
    });
  }
  session.agentClis.start();
}
