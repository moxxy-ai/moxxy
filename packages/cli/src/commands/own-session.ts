import type { RunnerServer } from '@moxxy/runner';
import { probeSession, setupSessionWithConfig, type SetupOptions, type SetupResult } from '../setup.js';
import { checkAgents, openRunner } from './open-runner.js';

type Boot = (opts: SetupOptions) => Promise<SetupResult>;

export interface OwnSession {
  readonly result: SetupResult;
  /** Null when nobody can attach: a standalone session, or a socket another process holds. */
  readonly runnerServer: RunnerServer | null;
}

/**
 * Start a session inside this process, for a terminal that attaches to none.
 * It is ready once the provider it runs on is; the others are asked whether
 * they are signed in afterwards, as each agent's answer starts its CLI.
 */
export async function startOwnSession(
  opts: SetupOptions,
  { standalone }: { readonly standalone: boolean },
  boot: Boot = setupSessionWithConfig,
): Promise<OwnSession> {
  const result = await boot({ ...opts, deferProviderReadiness: true });
  // A lost race for the socket means we run without sharing, not an error.
  const runnerServer = standalone
    ? null
    : await openRunner(result.session, { channelsInProcess: false }).catch(() => null);
  if (!runnerServer) void checkAgents(result.session);
  return { result, runnerServer };
}

/** Would a session started with these options have a provider to run on? Asks the configured ones only. */
export function hasWorkingProvider(opts: SetupOptions, boot?: Boot): Promise<boolean> {
  return probeSession(
    { ...opts, tolerateNoProvider: true, skipKeyPrompt: true, deferProviderReadiness: true },
    ({ session }) => Boolean(session.providers.getActiveName()),
    boot,
  );
}
