/** How the desktop starts the process of a chat, in one place for the chat that
 *  starts now ({@link spawnRunner}) and the one prepared ahead ({@link standbyLaunch}). */
import type { ChildProcess } from 'node:child_process';

import { STANDBY_COMMAND, type StandbyAssignment } from '@moxxy/runner';

import { cliLaunch, spawnCli, type CliInvocation, type CliLaunch } from './cli-resolver';
import { runnerExtraEnv } from './runner-env';

/** Which chat a runner is: its folder, socket and session. */
export type RunnerIdentity = StandbyAssignment;

/** What every chat process of this app gets, whichever chat it is. */
function commonEnv(): NodeJS.ProcessEnv {
  return {
    // Anything the host wants every runner to inherit — today the browser
    // bridge address, so the agent's browser tools drive the page the user
    // is watching instead of launching a second one. Spread first so a
    // named var below always wins.
    ...runnerExtraEnv(),
    // Desktop owns the UI; we don't need the co-attached web
    // surface, and binding its fixed port (4040) breaks the moment
    // a second workspace runner spawns.
    MOXXY_NO_WEB_SURFACE: '1',
    // Hide the Tier-2 self_update_core_* tools: patching @moxxy/core
    // (git clone + build + dist overlay + restart) can't work inside a
    // read-only packaged .app. Tier-1 (author/swap plugins + skills under
    // ~/.moxxy) stays fully available — that's how the desktop "patches"
    // itself.
    MOXXY_NO_CORE_UPDATE: '1',
    // Stamp the session's single metadata file with its originating channel
    // so the workspace list (derived from those files on every surface) keeps
    // showing this desktop session even before it has a first prompt.
    MOXXY_SESSION_SOURCE: 'desktop',
  };
}

export function spawnRunner(
  cli: CliInvocation,
  { cwd, env }: RunnerIdentity,
  options: { readonly transient?: boolean } = {},
): ChildProcess {
  return spawnCli(cli, ['serve'], {
    env: { ...commonEnv(), ...env, ...(options.transient ? { MOXXY_TRANSIENT_RUNNER: '1' } : {}) },
    ...(cwd ? { cwd } : {}),
  });
}

/** The start of a process that waits to be told its {@link RunnerIdentity} on stdin. */
export function standbyLaunch(cli: CliInvocation): CliLaunch {
  return cliLaunch(cli, [STANDBY_COMMAND], { env: commonEnv(), stdio: ['pipe', 'pipe', 'pipe'] });
}
