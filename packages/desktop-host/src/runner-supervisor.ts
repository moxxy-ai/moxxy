/**
 * Owns the lifecycle of the connection to a moxxy runner.
 *
 *   1. Resolve the moxxy CLI. If absent → `cli-missing` phase with a
 *      clear hint; never silently waits forever.
 *   2. Probe the canonical runner socket. If a `moxxy serve` is
 *      already alive (e.g. user has `moxxy tui` open), adopt it.
 *      Otherwise spawn one ourselves and supervise it.
 *   3. Connect a {@link RemoteSession} client via `@moxxy/runner`
 *      and surface it. No custom JSON-RPC plumbing — the moxxy
 *      runner package owns the wire format.
 *   4. Self-heal: if the connection drops or the spawned child dies,
 *      we transition to `reconnecting` and loop back to resolution.
 *
 * Every state transition emits a `change` event so the IPC layer can
 * forward it to the renderer without polling. A `snapshot()` accessor
 * still exists for late mounts.
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, realpathSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { Socket } from 'node:net';

import { clearSession } from '@moxxy/core';
import { createSessionGrants, sleepWithAbort, type SessionGrants, type SessionInfo } from '@moxxy/sdk';
import {
  askToEnd,
  connectRemoteSession,
  isNamedPipe,
  isProtocolMismatchError,
  runnerSocketPath,
  RUNNER_PROTOCOL_VERSION,
  STANDBY_OUTDATED_EXIT_CODE,
  type ReleaseAnswer,
  type RemoteSession,
} from '@moxxy/runner';

import type {
  ConnectionPhase,
  ConnectionSnapshot,
} from '@moxxy/desktop-ipc-contract';
import { isRunning, terminateChild } from './child-process';
import { augmentedPaths, resolveMoxxyCli, type CliInvocation } from './cli-resolver';
import { spawnRunner, type RunnerIdentity } from './runner-process';
import { redactSecrets } from './security';
import { waitForSessionState } from './session-state';
import type { SpareRunner } from './spare-runner';

const PROBE_TIMEOUT_MS = 250;
const SOCKET_WAIT_MS = 45_000;
const SOCKET_POLL_MS = 50;
const SOCKET_POLL_MAX_MS = 500;
const RECONNECT_BACKOFF_MS = 2_000;
/** What a prepared process gets from its hand-over to the first attach. Long, as
 *  a slow computer must not lose one that is fine. */
const SPARE_HANDOVER_MS = 60_000;
/** A connection that lasted this long counts as working; a shorter one as a failed attempt. */
const STABLE_CONNECTION_MS = 30_000;
/** Failed attempts in a row after which the loop stops and says so, instead of
 *  spinning "Reconnecting…" forever. Retry starts it again. */
const MAX_UNSTABLE_ATTEMPTS = 5;
/** What a process that agreed to end gets for it. More than `moxxy serve` gives itself. */
const RELEASED_GRACE_MS = 6_000;
const WAITING_FOR_EXTERNAL_RUNNER = 'waiting for the channel bot to start';
const LOG_RING_SIZE = 200;

/** What a chat that gave its process back starts its next one with. */
export interface ReleasedChat {
  readonly cwd: string | null;
  /** The mode it worked in, as a new process starts in the default one. */
  readonly mode: string | null;
  /** The connection picked for it; its file knows only one that was used. */
  readonly provider: string | null;
  readonly grants: SessionGrants;
  /** Settles once the old process is gone: one chat never has two. */
  readonly gone: Promise<void>;
}

export class RunnerSupervisor extends EventEmitter {
  private currentPhase: ConnectionPhase = { phase: 'idle' };
  private cliPath: string | null = null;
  private attempts = 0;
  private logRing: Array<{ stream: 'stdout' | 'stderr'; line: string }> = [];
  private session: RemoteSession | null = null;
  private child: ChildProcess | null = null;
  private retryNotify: () => void = () => {};
  private stopped = false;
  private looping = false;
  /** Attempts in a row that ended without a stable connection. */
  private unstableAttempts = 0;
  /** Whether the current attempt held its connection for STABLE_CONNECTION_MS. */
  private attemptWasStable = false;
  /**
   * How many times we've hard-killed a "stale" runner on a protocol mismatch
   * and respawned. A respawn from our PINNED bundled CLI yields the SAME
   * version, so a mismatch that survives one recovery is unrecoverable here —
   * we then surface the terminal `protocol-incompatible` phase rather than
   * loop "Reconnecting…" forever (the desktop hot-update skew bug). Reset on
   * any successful connect.
   */
  private mismatchRecoveries = 0;
  /** The mode the chat works in, as its runner said last; null in a new conversation. */
  private mode: string | null;
  /** What the person allowed for the rest of the conversation. */
  readonly grants: SessionGrants;
  /** The mode a process started for this chat has yet to be put in. */
  private modeToRestore: string | null = null;
  /** The connection the first process of a returning chat has yet to be put on. */
  private providerToRestore: string | null;
  /**
   * Currently active desk's cwd. The supervisor passes this as the
   * spawned moxxy serve's cwd so moxxy's config loader picks up the
   * desk's project-local `moxxy.config.yaml` + scopes its session
   * log there. Switching desks calls [`setCwd`] which restarts.
   */
  private cwd: string | null = null;

  constructor(
    // The pool passes socketFor() explicitly; the runner-owned helper keeps a
    // bare supervisor aligned with MOXXY_HOME and the Windows named-pipe rule.
    private readonly socketPath: string = runnerSocketPath(),
    /**
     * Sticky session id for the spawned runner (resume-if-present). The pool
     * passes the workspace's desk id so the runner resumes that workspace's
     * conversation + model context across app restarts. Forwarded to `serve`
     * as `MOXXY_SESSION_ID`. Undefined → the runner mints a fresh id (the old
     * behavior, and what a bare supervisor uses).
     */
    private readonly sessionId?: string,
    /**
     * `attachOnly`: the runner belongs to someone else — a channel bot's own
     * runner (`channelRunnerSocket`). Never spawn one, never kill it, never
     * delete its log: attach while it is up, wait while it is down.
     * `spare`: where a process prepared ahead may be waiting for this chat;
     * `spareHandoverMs`: how long that one has to take the chat over.
     * `returning`: what the chat left behind when it gave its process back.
     */
    private readonly options: {
      readonly attachOnly?: boolean;
      readonly transient?: boolean;
      readonly spare?: Pick<SpareRunner, 'take'>;
      readonly spareHandoverMs?: number;
      readonly returning?: ReleasedChat;
    } = {},
  ) {
    super();
    this.mode = options.returning?.mode ?? null;
    this.providerToRestore = options.returning?.provider ?? null;
    this.grants = options.returning?.grants ?? createSessionGrants();
  }

  /**
   * Tell the supervisor which directory the runner should treat as
   * its cwd. If we're already attached, tear down and reconnect so
   * the new desk's config + session files take effect.
   */
  async setCwd(cwd: string | null): Promise<void> {
    if (this.cwd === cwd) return;
    const moves = !isSameFolder(this.cwd, cwd);
    this.cwd = cwd;
    if (!moves) return;
    // A runner left alive between attempts would otherwise be re-attached in
    // the OLD directory, so stop it even when no link is up.
    if (this.session || this.child) {
      // Close the session — the run loop will then attempt to spawn
      // a fresh runner in the new directory.
      const session = this.session;
      this.session = null;
      try {
        await session?.close();
      } catch {
        /* ignore */
      }
      if (this.child) {
        // Graceful SIGTERM→SIGKILL: a bare kill() returns before the child has
        // released its socket, so the run loop's immediate respawn would race
        // it and hit EADDRINUSE. terminateChild waits for the child to go.
        await terminateChild(this.child);
        this.child = null;
      }
      this.forceRetry();
    }
  }

  /**
   * Start a fresh conversation for this workspace (the `/new` command). With
   * sticky sessions the runner resumes `~/.moxxy/sessions/<sessionId>.jsonl`
   * every launch, so "new" must (1) tear the runner down, (2) empty that
   * persisted log, and (3) respawn — the run loop comes back up and
   * sticky-resume finds an empty session under the same id. Wiping the file
   * (not just the in-memory log) is what makes the reset durable across the
   * next app restart. The chat itself is there all along, with its name and in
   * its workspace. The renderer clears its own transcript separately.
   */
  async resetSession(): Promise<void> {
    if (this.options.attachOnly) {
      // Someone else's runner: clear its conversation over the protocol (the
      // runner wipes its log + every attached mirror) and stay attached.
      await this.session?.reset();
      return;
    }
    const session = this.session;
    // The connection the chat is on. A switch nobody used yet is not in its file.
    const provider = session?.getInfo().activeProvider;
    this.session = null;
    if (session) {
      try {
        await session.close();
      } catch {
        /* ignore */
      }
    }
    this.mode = null;
    this.grants.forget();
    if (this.child) {
      // Wait for the child to release its socket before clearing + respawning,
      // mirroring setCwd — a bare kill races the respawn into EADDRINUSE.
      await terminateChild(this.child);
      this.child = null;
    }
    if (this.sessionId) {
      try {
        await clearSession(this.sessionId, provider ? { provider } : {});
      } catch {
        // Best-effort: the chat comes back either way.
      }
    }
    this.forceRetry();
  }

  /** The directory the runner treats as its cwd (null when unbound). Used to
   *  authorize attachment paths against the workspace root. */
  getCwd(): string | null {
    return this.cwd;
  }

  /**
   * TEST SEAM ONLY. Inject a child handle so the teardown paths
   * (`restart`/`setCwd`/`resetSession`/`stop`) can be exercised against a fake
   * `ChildProcess` without spawning a real `moxxy serve`. Production code never
   * calls this — the supervisor only ever assigns `child` from its own spawn
   * path. Exists so tests don't poke the private field via
   * `(sup as unknown as { child }).child =` (invariant #10).
   */
  __setChildForTest(proc: ChildProcess | null): void {
    this.child = proc;
  }

  /** TEST SEAM ONLY — read back the child handle set/cleared by the teardown
   *  paths, without reaching into the private field. */
  __childForTest(): ChildProcess | null {
    return this.child;
  }

  snapshot(): ConnectionSnapshot {
    return {
      phase: this.currentPhase,
      cliPath: this.cliPath,
      attempts: this.attempts,
      log: this.logRing.slice(),
    };
  }

  /** The connected `RemoteSession`, or null. Used by IPC handlers to
   *  forward turns / setProvider / setMode calls. */
  remote(): RemoteSession | null {
    return this.session;
  }

  /**
   * Re-read the runner's session info and re-emit the `connected` phase, so
   * the renderer sees state that changed mid-session — notably `activeProvider`
   * after a `setProvider` (the runner boots with no provider during onboarding;
   * without this re-emit the app's `connectedWithoutProvider` gate never clears
   * and onboarding loops). No-op unless currently connected.
   */
  refreshConnectedInfo(): void {
    if (!this.session || this.currentPhase.phase !== 'connected') return;
    try {
      this.setPhase(this.connectedPhase(this.session));
    } catch {
      /* session torn down mid-refresh — the run loop re-derives the phase */
    }
  }

  /** Kick the loop out of a backoff wait so the user's Retry button
   *  is responsive, or start it again when it stopped on a failure. */
  forceRetry(): void {
    if (!this.looping && !this.stopped) {
      this.unstableAttempts = 0;
      void this.run();
      return;
    }
    this.retryNotify();
  }

  /** Tear down the current runner (if any) and loop back to re-resolve
   *  the CLI + respawn — used after the CLI is updated so the new
   *  binary is picked up immediately, without a relaunch. */
  async restart(): Promise<void> {
    if (this.session) {
      const s = this.session;
      this.session = null;
      try {
        await s.close();
      } catch {
        /* ignore */
      }
    }
    if (this.child) {
      // Same graceful SIGTERM→SIGKILL wait as setCwd/resetSession/stop: a bare
      // kill() returns before the child has released its socket, so the run
      // loop's immediate respawn would race the dying process and hit
      // EADDRINUSE — the exact race every other teardown path guards against.
      await terminateChild(this.child);
      this.child = null;
    }
    this.forceRetry();
  }

  /** Run the supervision loop. Returns immediately; the loop runs
   *  in the background for the lifetime of the process. */
  async run(): Promise<void> {
    if (this.looping) return;
    this.looping = true;
    try {
      while (!this.stopped) {
        this.attemptWasStable = false;
        try {
          await this.attempt();
        } catch (err) {
          // attempt() sets the phase itself for known TERMINAL failures
          // (cli-missing, protocol-incompatible) and the recoverable mismatch
          // path. This catch is the safety net for unexpected throws.
          if (!isTerminalPhase(this.currentPhase.phase)) {
            const msg = err instanceof Error ? err.message : String(err);
            this.attempts += 1;
            this.setPhase({
              phase: 'reconnecting',
              reason: msg,
              attempt: this.attempts,
            });
          }
        }
        // A terminal phase means there is nothing a retry can fix — stop the loop
        // instead of spinning forever (the desktop hot-update reconnect loop).
        if (isTerminalPhase(this.currentPhase.phase)) break;
        if (this.stopped) break;
        if (this.giveUpAfterRepeatedFailures()) {
          await this.stopOwnRunner();
          break;
        }
        await this.waitForRetry();
      }
    } finally {
      this.looping = false;
    }
  }

  /**
   * True (after reporting `failed`) once MAX_UNSTABLE_ATTEMPTS attempts in a
   * row ended without a stable connection: a runner that keeps dropping the
   * link, or keeps dying on start, will not be fixed by attempt six. Someone
   * else's runner (attachOnly) is waited for indefinitely, as before.
   */
  private giveUpAfterRepeatedFailures(): boolean {
    if (this.options.attachOnly) return false;
    this.unstableAttempts = this.attemptWasStable ? 0 : this.unstableAttempts + 1;
    if (this.unstableAttempts < MAX_UNSTABLE_ATTEMPTS) return false;
    const phase = this.currentPhase;
    const last = phase.phase === 'reconnecting' ? phase.reason : phase.phase;
    this.setPhase({
      phase: 'failed',
      error: `The agent runtime failed ${this.unstableAttempts} times in a row (last: ${last}).`,
      hint: 'Try again to restart it. Technical details show the runtime log.',
    });
    return true;
  }

  private async stopOwnRunner(): Promise<void> {
    if (!this.child) return;
    await terminateChild(this.child);
    this.child = null;
  }

  async stop(): Promise<void> {
    this.stopped = true;
    this.retryNotify();
    if (this.session) {
      try {
        await this.session.close();
      } catch {
        /* ignore */
      }
      this.session = null;
    }
    if (this.child) {
      await terminateChild(this.child);
      this.child = null;
    }
    await this.options.returning?.gone;
  }

  /**
   * Ask the process of a chat nobody uses to end itself. Only it knows what still
   * runs in it, so a no, or no answer, changes nothing. After a yes this supervisor
   * is done, and says nothing more about the connection: it was not lost.
   */
  async release(): Promise<
    { readonly kind: 'ending'; readonly chat: ReleasedChat } | Extract<ReleaseAnswer, { kind: 'stays' }>
  > {
    const { session, child } = this;
    if (!session || !child) return { kind: 'stays', why: 'it has no process of its own' };
    const answer = await askToEnd(session);
    if (answer.kind === 'stays') return answer;
    // A restart, a reset or the end of the app was faster, and takes care of the process.
    if (this.stopped || this.session !== session) return { kind: 'stays', why: 'its process was ended meanwhile' };
    const { cwd, mode, grants } = this;
    const provider = session.getInfo().activeProvider;
    this.stopped = true;
    this.session = null;
    void session.close().catch(() => undefined);
    return { kind: 'ending', chat: { cwd, mode, provider, grants, gone: this.endedByItself(child) } };
  }

  private async endedByItself(child: ChildProcess): Promise<void> {
    if (isRunning(child)) {
      await new Promise<void>((resolve) => {
        const tooLong = setTimeout(resolve, RELEASED_GRACE_MS);
        child.once('exit', () => {
          clearTimeout(tooLong);
          resolve();
        });
      });
    }
    await terminateChild(child);
    this.child = null;
  }

  // ------- internals -------

  private async attempt(): Promise<void> {
    if (this.options.attachOnly) return this.attemptAttachOnly();
    this.setPhase({ phase: 'resolving-cli' });
    const cli = resolveMoxxyCli({ extraPaths: augmentedPaths() });
    if (!cli) {
      this.cliPath = null;
      this.setPhase({
        phase: 'cli-missing',
        hint:
          'moxxy CLI not found on PATH. Run `npm install -g @moxxy/cli` or set MOXXY_CLI_ENTRY.',
      });
      throw new Error('cli missing');
    }
    this.cliPath = displayPath(cli);
    await this.options.returning?.gone;
    if (this.stopped) return;

    // If a workspace is bound, we MUST own the runner so its cwd is
    // the workspace directory — adopting whatever serve is already on
    // the socket would inherit the wrong cwd and silently leak file
    // writes outside the workspace.
    // The runner we spawned is still alive — only the link to it dropped (for
    // instance it dropped a client it judged too slow). Attach to it again
    // rather than killing it: its turns, state and warm caches survive.
    const own = this.child;
    if (own && isRunning(own)) {
      try {
        this.setPhase({ phase: 'adopting', socket: this.socketPath });
        await this.waitForSocket(own);
        await this.attachAndHold({ recoverMismatch: true });
        return;
      } catch (err) {
        await terminateChild(own);
        if (this.child === own) this.child = null;
        throw err;
      }
    }

    const adopt = this.cwd === null ? await this.probeSocket() : false;

    if (!adopt) {
      // Kill the foreign serve if one is on the socket so we can take
      // over. Without this the bind below would race with the
      // existing listener.
      if (this.cwd !== null && (await this.probeSocket())) {
        this.pushLog(
          'stderr',
          'workspace bound — refusing to adopt foreign serve; replacing it',
        );
      }
      if (this.stopped) return;
      const onSpare = await this.attachToSpare(cli);
      if (onSpare) return this.hold(onSpare);
      await this.startOwnRunner(cli);
    } else {
      this.setPhase({
        phase: 'adopting',
        socket: this.socketPath,
      });
      await this.waitForSocket(this.child);
    }
    await this.attachAndHold({ recoverMismatch: true });
  }

  /**
   * Start this chat in the prepared process, when there is one. One that does not
   * have the chat by its first attach has failed, whatever the reason: it is
   * ended, and null tells the caller to start the normal way at once.
   */
  private async attachToSpare(cli: CliInvocation): Promise<RemoteSession | null> {
    this.ensureSocketDir();
    this.cleanupStaleSocket();
    const spare = this.takeSpare(cli);
    if (!spare) return null;
    this.superviseChild(spare, cli);
    const limitMs = this.options.spareHandoverMs ?? SPARE_HANDOVER_MS;
    // Both waits below end with the process, so ending it is all this has to do.
    const limit = setTimeout(() => {
      this.pushLog('stderr', `the prepared process does not have the chat after ${limitMs} ms; ending it`);
      void terminateChild(spare);
    }, limitMs);
    try {
      await this.waitForSocket(spare, limitMs);
      // It has just answered: a connection refused now means that it is gone.
      const session = await this.attach({ connectRetries: 0 });
      // The answer may have crossed with the signal that ends it.
      if (spare.killed) throw new Error('ended before it had the chat');
      return session;
    } catch (err) {
      await terminateChild(spare);
      // A restart, a reset or a new folder may be ending it too, and lets go of it
      // (`this.child`) once it is gone. That one wins, so it gets its turn first.
      await sleepWithAbort(0);
      if (this.stopped || this.child !== spare) throw err;
      const why = spare.exitCode === STANDBY_OUTDATED_EXIT_CODE ? 'had loaded older code' : `failed (${String(err)})`;
      this.pushLog('stderr', `the prepared process ${why}; starting a new one`);
      return null;
    } finally {
      clearTimeout(limit);
    }
  }

  /** Start this chat's process and wait until its socket answers. */
  private async startOwnRunner(cli: CliInvocation): Promise<void> {
    this.ensureSocketDir();
    this.cleanupStaleSocket();
    const child = spawnRunner(cli, this.identity(), { transient: this.options.transient });
    this.superviseChild(child, cli);
    // Pass the spawned child so a serve that dies before binding fails fast
    // instead of waiting out the whole poll.
    await this.waitForSocket(child);
  }

  /** Only a first start takes the spare: after a failure or a restart a process
   *  that carries nothing over is the safer choice. */
  private takeSpare(cli: CliInvocation): ChildProcess | null {
    return this.attempts === 0 ? (this.options.spare?.take(cli, this.identity()) ?? null) : null;
  }

  private identity(): RunnerIdentity {
    return {
      cwd: this.cwd,
      env: {
        MOXXY_RUNNER_SOCKET: this.socketPath,
        // Resume this workspace's conversation across restarts (see ctor).
        ...(this.sessionId ? { MOXXY_SESSION_ID: this.sessionId } : {}),
      },
    };
  }

  /** Attach to an external runner if it is up; otherwise report the wait and
   *  let the run loop poll again after its backoff. */
  private async attemptAttachOnly(): Promise<void> {
    if (!(await this.probeSocket())) {
      const phase = this.currentPhase;
      if (phase.phase !== 'reconnecting' || phase.reason !== WAITING_FOR_EXTERNAL_RUNNER) {
        this.setPhase({ phase: 'reconnecting', reason: WAITING_FOR_EXTERNAL_RUNNER, attempt: this.attempts });
      }
      return;
    }
    this.setPhase({ phase: 'adopting', socket: this.socketPath });
    await this.attachAndHold({ recoverMismatch: false });
  }

  private attach(options: { readonly connectRetries?: number } = {}): Promise<RemoteSession> {
    this.setPhase({
      phase: 'attaching',
      socket: this.socketPath,
    });
    return connectRemoteSession({
      role: 'desktop',
      socketPath: this.socketPath,
      // Skip the full-history replay (protocol v6): the renderer pages its
      // transcript from the runner's authoritative log (chat.loadHistory),
      // never from this mirror, so replaying thousands of events (mostly
      // assistant_chunk) on every app start / desk switch / reconnect only
      // delayed the composer-ready gate. Live events still stream in. An
      // older bundled CLI ignores the option and replays in full: correct,
      // just slower.
      replay: 'none',
      ...options,
    });
  }

  /** Attach a RemoteSession and hold it until the runner link drops. */
  private async attachAndHold({ recoverMismatch }: { readonly recoverMismatch: boolean }): Promise<void> {
    let session: RemoteSession;
    try {
      session = await this.attach();
    } catch (err) {
      // Only a GENUINELY-INCOMPATIBLE client (below the server's compatibility
      // floor) throws a protocol mismatch now — additive skew is tolerated by
      // the server and attaches cleanly. The classic recoverable case is an
      // older `moxxy serve` daemon left bound to the socket: kill it, sweep the
      // socket, respawn our own bundled serve. But our bundled CLI is PINNED,
      // so if a SECOND attach still mismatches, respawning can't help — surface
      // a terminal error instead of looping "Reconnecting…" forever (the
      // hot-update skew bug: a JS bundle whose client outran the CLI's runner).
      if (recoverMismatch && isProtocolMismatchError(err)) {
        const msg = err instanceof Error ? err.message : String(err);
        if (this.mismatchRecoveries >= 1) {
          this.setPhase(protocolIncompatiblePhase(msg));
          // Returning (not throwing) leaves the phase terminal; the run loop
          // sees it and stops retrying.
          return;
        }
        this.mismatchRecoveries += 1;
        this.pushLog(
          'stderr',
          `protocol mismatch on attach (${msg}); killing stale runner and respawning (recovery ${this.mismatchRecoveries})`,
        );
        await this.killForeignRunner();
        throw new Error(`stale runner replaced (${msg})`);
      }
      throw err;
    }
    await this.hold(session);
  }

  /** Report the attached session and wait until the runner link drops. */
  private async hold(session: RemoteSession): Promise<void> {
    if (this.stopped) {
      await session.close();
      return;
    }
    this.session = session;
    // A clean attach clears the recovery counter so a later, unrelated stale
    // daemon still gets its one recovery attempt.
    this.mismatchRecoveries = 0;

    await this.keepProvider(session);
    await this.keepMode(session);
    // A restart or a reset took the session back meanwhile, and closed it.
    if (this.session === session) this.setPhase(this.connectedPhase(session));
    const connectedAt = Date.now();

    // Block here until the session drops. `onClose` fires exactly once
    // (per RemoteSession's docs) when the runner link tears down.
    await new Promise<void>((resolve) => {
      session.onClose(() => resolve());
    });
    if (this.stopped) return;

    this.attemptWasStable = Date.now() - connectedAt >= STABLE_CONNECTION_MS;
    this.attempts += 1;
    this.setPhase({
      phase: 'reconnecting',
      reason: 'runner disconnected',
      attempt: this.attempts,
    });
    this.session = null;
    // The child is deliberately left running: if it is still alive, the next
    // attempt re-attaches to it; if it died, the next attempt respawns.
  }

  private connectedPhase(session: RemoteSession): ConnectionPhase {
    const info = session.getInfo();
    return {
      phase: 'connected',
      socket: this.socketPath,
      sessionId: String(info.sessionId ?? '(unknown)'),
      activeProvider: info.activeProvider ?? null,
      activeMode: info.activeMode ?? null,
    };
  }

  /**
   * A new process starts in the default mode, so it is put in the one the chat
   * worked in before anyone hears that the chat is there: a message that waited
   * for it must not run in another mode, such as one that edits files instead of
   * planning. The runner takes requests in order, so that holds also when it is
   * slow to confirm.
   */
  private async keepMode(session: RemoteSession): Promise<void> {
    const mode = this.modeToRestore;
    this.modeToRestore = null;
    if (mode !== null && session.getInfo().activeMode !== mode && session.getInfo().modes.includes(mode)) {
      session.modes.setActive(mode);
      await waitForSessionState(session, (info) => info.activeMode === mode);
    }
    const note = (info: SessionInfo): void => {
      // A mode like a goal runs without asking until it is done, and it ends with its process.
      if (info.activeMode && info.activeModeBadge?.tone !== 'attention') this.mode = info.activeMode;
    };
    note(session.getInfo());
    session.onInfoChanged(note);
  }

  private async keepProvider(session: RemoteSession): Promise<void> {
    const provider = this.providerToRestore;
    this.providerToRestore = null;
    const { activeProvider, providers } = session.getInfo();
    if (provider === null || provider === activeProvider || !providers.some(({ name }) => name === provider)) return;
    try {
      await session.setActiveProvider(provider);
      await waitForSessionState(session, (info) => info.activeProvider === provider);
    } catch {
      // It cannot be used any more; the chat shows the one it is on.
    }
  }

  private probeSocket(): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      const socket = new Socket();
      const done = (alive: boolean): void => {
        socket.destroy();
        resolve(alive);
      };
      socket.setTimeout(PROBE_TIMEOUT_MS);
      socket.once('connect', () => done(true));
      socket.once('error', () => done(false));
      socket.once('timeout', () => done(false));
      socket.connect(this.socketPath);
    });
  }

  private ensureSocketDir(): void {
    // Named pipes (Windows) have no parent directory — `mkdirSync('\\.\pipe')`
    // would throw. Nothing to create.
    if (isNamedPipe(this.socketPath)) return;
    const dir = path.dirname(this.socketPath);
    if (!existsSync(dir)) {
      try {
        mkdirSync(dir, { recursive: true });
      } catch (e) {
        this.pushLog('stderr', `could not create socket dir ${dir}: ${(e as Error).message}`);
      }
    }
  }

  private cleanupStaleSocket(): void {
    // Named pipes (Windows) aren't filesystem entries and self-clean when the
    // owning process exits — there's nothing to unlink.
    if (isNamedPipe(this.socketPath)) return;
    if (existsSync(this.socketPath)) {
      try {
        unlinkSync(this.socketPath);
        this.pushLog('stderr', `removed stale socket ${this.socketPath}`);
      } catch (e) {
        this.pushLog(
          'stderr',
          `could not remove stale socket: ${(e as Error).message}`,
        );
      }
    }
  }

  private superviseChild(child: ChildProcess, cli: CliInvocation): void {
    this.child = child;
    this.modeToRestore = this.mode;
    child.stdout?.on('data', (chunk) => this.consumeLog('stdout', chunk));
    child.stderr?.on('data', (chunk) => this.consumeLog('stderr', chunk));
    // A start that fails (no `node`, a missing folder) is reported as an
    // 'error' event, and one nobody listens to crashes the whole app. The wait
    // for the socket listens only while it waits, which can end first.
    child.on('error', (err) => this.pushLog('stderr', `child spawn error: ${err.message}`));
    child.on('exit', (code, signal) => {
      this.pushLog('stderr', `child exited code=${code} signal=${signal}`);
    });
    this.setPhase({
      phase: 'spawning',
      cliPath: displayPath(cli),
      socket: this.socketPath,
      ...(typeof child.pid === 'number' ? { pid: child.pid } : {}),
    });
  }

  /** Find and SIGTERM whatever process is bound to our socket, then
   *  unlink the file so the next spawn binds cleanly. macOS / Linux. */
  private async killForeignRunner(): Promise<void> {
    if (process.platform === 'win32') return;
    const pid = await new Promise<number | null>((resolve) => {
      let out = '';
      try {
        const child = spawn('lsof', ['-t', this.socketPath], {
          stdio: ['ignore', 'pipe', 'ignore'],
        });
        child.stdout.on('data', (b) => {
          out += b.toString();
        });
        child.on('error', () => resolve(null));
        child.on('close', () => {
          const parsed = parseInt(out.trim().split('\n')[0] ?? '', 10);
          resolve(Number.isFinite(parsed) && parsed > 0 ? parsed : null);
        });
      } catch {
        resolve(null);
      }
    });
    if (pid && pid !== process.pid) {
      try {
        process.kill(pid, 'SIGTERM');
      } catch {
        /* ignore */
      }
      await sleepWithAbort(400);
      try {
        process.kill(pid, 0);
        process.kill(pid, 'SIGKILL');
      } catch {
        /* already dead */
      }
    }
    try {
      const fs = await import('node:fs');
      fs.unlinkSync(this.socketPath);
    } catch {
      /* fine */
    }
  }

  private async waitForSocket(child: ChildProcess | null = null, waitMs = SOCKET_WAIT_MS): Promise<void> {
    // Detect a child that dies before binding via its 'exit' EVENT rather than
    // by polling child.exitCode: the event fires the moment Node observes the
    // exit, closing the race where the process is already gone but exitCode
    // hasn't been set yet at the instant we happen to poll.
    let exited: { code: number | null; signal: NodeJS.Signals | null } | null =
      child && (child.exitCode !== null || child.signalCode !== null)
        ? { code: child.exitCode, signal: child.signalCode }
        : null;
    let spawnError: Error | null = null;
    const onExit = (code: number | null, signal: NodeJS.Signals | null): void => {
      exited = { code, signal };
    };
    // spawnServe's own listener logs it; this one only ends the wait early.
    const onError = (err: Error): void => {
      spawnError = err;
    };
    child?.once('exit', onExit);
    child?.once('error', onError);
    try {
      const deadline = Date.now() + waitMs;
      // Back off the poll interval (50ms → 500ms) so a reachable-but-slow-to-
      // bind serve — especially the adopt path, where there's no child 'exit'
      // fast-fail — doesn't churn through ~100 connect/destroy cycles.
      let pollMs = SOCKET_POLL_MS;
      while (Date.now() < deadline) {
        if (spawnError) throw spawnError;
        if (await this.probeSocket()) return;
        // The serve we spawned died before binding — no point polling for
        // 20 s; surface it now so the run loop retries / reports.
        if (exited) {
          throw new Error(
            `moxxy serve exited before binding ${this.socketPath} ` +
              `(code=${exited.code} signal=${exited.signal})`,
          );
        }
        await sleepWithAbort(pollMs);
        pollMs = Math.min(pollMs + SOCKET_POLL_MS, SOCKET_POLL_MAX_MS);
      }
      throw new Error(
        `moxxy serve did not bind ${this.socketPath} within ${waitMs} ms`,
      );
    } finally {
      child?.removeListener('exit', onExit);
      child?.removeListener('error', onError);
    }
  }

  /**
   * The restart wait between supervision-loop attempts: a CONSTANT
   * {@link RECONNECT_BACKOFF_MS} (deliberately not the sdk's exponential
   * `nextBackoffMs` — a growing delay would slow the desktop's self-heal, and
   * `forceRetry()`/`stop()` already provide the pressure valve), expressed as
   * the sdk's leak-safe `sleepWithAbort` with the notify hook wired to abort.
   */
  private async waitForRetry(): Promise<void> {
    if (this.stopped) return;
    const wake = new AbortController();
    this.retryNotify = () => wake.abort();
    try {
      await sleepWithAbort(RECONNECT_BACKOFF_MS, wake.signal);
    } catch {
      /* forceRetry()/stop() cut the wait short — proceed to the next attempt */
    } finally {
      this.retryNotify = () => {};
    }
  }

  private setPhase(phase: ConnectionPhase): void {
    this.currentPhase = phase;
    this.emit('change', this.snapshot());
  }

  private consumeLog(stream: 'stdout' | 'stderr', chunk: Buffer): void {
    const lines = chunk.toString().split(/\r?\n/);
    for (const line of lines) {
      if (line) this.pushLog(stream, line);
    }
  }

  private pushLog(stream: 'stdout' | 'stderr', line: string): void {
    // Redact before buffering: this ring is shipped to the renderer in
    // every snapshot() and shown in the connection diagnostics, so a
    // secret a plugin echoed to stdout must never make it across.
    this.logRing.push({ stream, line: redactSecrets(line) });
    if (this.logRing.length > LOG_RING_SIZE) {
      this.logRing.splice(0, this.logRing.length - LOG_RING_SIZE);
    }
  }
}

function displayPath(cli: CliInvocation): string {
  return cli.kind === 'direct' ? cli.bin : cli.entry;
}

/** Phases the run loop must NOT retry past — there is nothing a respin can
 *  fix. `protocol-incompatible` joins the existing terminal phases so a
 *  persistent runner-protocol mismatch stops the loop instead of looping. */
function isTerminalPhase(phase: ConnectionPhase['phase']): boolean {
  return phase === 'failed' || phase === 'cli-missing' || phase === 'protocol-incompatible';
}

/** Extract the two protocol versions from the runner's mismatch message
 *  (`runner protocol mismatch: server vX, client vY`). Returns null per field
 *  when unparseable so the renderer still shows the raw message. */
function parseMismatchVersions(msg: string): { server: number | null; client: number | null } {
  const m = /server v(\d+),\s*client v(\d+)/i.exec(msg);
  if (!m) return { server: null, client: null };
  return { server: Number.parseInt(m[1] ?? '', 10), client: Number.parseInt(m[2] ?? '', 10) };
}

/** Build the terminal `protocol-incompatible` phase from a mismatch error. The
 *  CLIENT version is what this app's bundled @moxxy/runner speaks; the SERVER
 *  version is what the reachable (pinned, bundled) CLI's runner speaks. */
function protocolIncompatiblePhase(msg: string): ConnectionPhase {
  const { server, client } = parseMismatchVersions(msg);
  return {
    phase: 'protocol-incompatible',
    serverVersion: server,
    clientVersion: client ?? RUNNER_PROTOCOL_VERSION,
    detail: msg,
    hint: 'This app version needs a newer moxxy CLI. Update the CLI (or reinstall the app) to continue.',
  };
}

/** Whether two paths lead to one folder: a chat records the real path of a project that was opened through a link. */
function isSameFolder(one: string | null, other: string | null): boolean {
  if (one === null || other === null) return false;
  try {
    return realpathSync.native(one) === realpathSync.native(other);
  } catch {
    return false;
  }
}
