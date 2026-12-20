import { elapsedMs, timing, reportFailure } from './telemetry/observe';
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
import { existsSync, mkdirSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { Socket } from 'node:net';

import { deleteSession } from '@moxxy/core';
import { sleepWithAbort } from '@moxxy/sdk';
import {
  connectRemoteSession,
  isNamedPipe,
  isProtocolMismatchError,
  runnerSocketPath,
  RUNNER_PROTOCOL_VERSION,
  type RemoteSession,
} from '@moxxy/runner';

import type {
  ConnectionPhase,
  ConnectionSnapshot,
} from '@moxxy/desktop-ipc-contract';
import { augmentedPaths, resolveMoxxyCli, spawnCli, type CliInvocation } from './cli-resolver';
import { redactSecrets } from './security';
import { runnerSignal } from '@moxxy/desktop-ipc-contract/error-report';
import { recordCrash, recordDiagnosticStep } from './telemetry/error-reports';
import { runnerExtraEnv } from './runner-env';

const PROBE_TIMEOUT_MS = 250;
const SOCKET_WAIT_MS = 45_000;
const SOCKET_POLL_MS = 200;
const SOCKET_POLL_MAX_MS = 500;
const RECONNECT_BACKOFF_MS = 2_000;
/** A connection that lasted this long counts as working; a shorter one as a failed attempt. */
const STABLE_CONNECTION_MS = 30_000;
/** Failed attempts in a row after which the loop stops and says so, instead of
 *  spinning "Reconnecting…" forever. Retry starts it again. */
const MAX_UNSTABLE_ATTEMPTS = 5;
const WAITING_FOR_EXTERNAL_RUNNER = 'waiting for the channel bot to start';
const LOG_RING_SIZE = 200;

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
     */
    private readonly options: { readonly attachOnly?: boolean; readonly transient?: boolean } = {},
  ) {
    super();
  }

  /**
   * Tell the supervisor which directory the runner should treat as
   * its cwd. If we're already attached, tear down and reconnect so
   * the new desk's config + session files take effect.
   */
  async setCwd(cwd: string | null): Promise<void> {
    if (this.cwd === cwd) return;
    this.cwd = cwd;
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
   * every launch, so "new" must (1) tear the runner down, (2) delete that
   * persisted log, and (3) respawn — the run loop comes back up and
   * sticky-resume finds no file, yielding an empty session under the same id.
   * Wiping the file (not just the in-memory log) is what makes the reset
   * durable across the next app restart. The renderer clears its own transcript
   * separately.
   */
  async resetSession(): Promise<void> {
    if (this.options.attachOnly) {
      // Someone else's runner: clear its conversation over the protocol (the
      // runner wipes its log + every attached mirror) and stay attached.
      await this.session?.reset();
      return;
    }
    const session = this.session;
    this.session = null;
    if (session) {
      try {
        await session.close();
      } catch {
        /* ignore */
      }
    }
    if (this.child) {
      // Wait for the child to release its socket before deleting + respawning,
      // mirroring setCwd — a bare kill races the respawn into EADDRINUSE.
      await terminateChild(this.child);
      this.child = null;
    }
    if (this.sessionId) {
      try {
        await deleteSession(this.sessionId);
      } catch {
        // Best-effort: a missing file just means there was nothing to clear.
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
      const info = this.session.getInfo();
      this.setPhase({
        phase: 'connected',
        socket: this.socketPath,
        sessionId: String(info.sessionId ?? '(unknown)'),
        activeProvider: info.activeProvider ?? null,
        activeMode: info.activeMode ?? null,
      });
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
  }

  // ------- internals -------

  private attachStart = performance.now();

  private async attempt(): Promise<void> {
    this.attachStart = performance.now();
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
      this.ensureSocketDir();
      this.cleanupStaleSocket();
      const child = this.spawnServe(cli);
      this.child = child;
      const pid = child.pid;
      this.setPhase({
        phase: 'spawning',
        cliPath: this.cliPath,
        socket: this.socketPath,
        ...(typeof pid === 'number' ? { pid } : {}),
      });
      const spawnedAt = performance.now();
      child.once('exit', (code, signal) => {
        // A restart, workspace switch or shutdown terminates the child on purpose,
        // and a polite stop signal from outside (a log-out, a person's `kill`) is a stop, not a crash.
        const askedToStop = signal === 'SIGTERM' || signal === 'SIGINT' || signal === 'SIGHUP';
        if (!this.stopped && !child.killed && !askedToStop && this.child === child && (signal || (code !== null && code !== 0))) {
          const state = this.currentPhase.phase;
          const phase = state === 'spawning' || state === 'attaching' || state === 'connected'
            || state === 'adopting' || state === 'reconnecting' ? state : 'other';
          const uptimeMs = Math.min(86_400_000, Math.round(performance.now() - spawnedAt));
          if (signal) {
            const known = runnerSignal.safeParse(signal);
            recordCrash({ errorType: 'RunnerGone', reason: signal }, 'runner', {
              source: 'runner', cause: 'signal', signal: known.success ? known.data : 'other', phase, uptimeMs,
            });
          } else if (code !== null) {
            recordCrash({ errorType: 'RunnerGone', reason: String(code) }, 'runner', {
              source: 'runner', cause: 'exit', exitCode: code, phase, uptimeMs,
            });
          }
        }
        this.pushLog('stderr', `child exited code=${code} signal=${signal}`);
      });
    } else {
      this.setPhase({
        phase: 'adopting',
        socket: this.socketPath,
      });
    }

    // Pass the spawned child (null when adopting) so a serve that dies
    // before binding fails fast instead of waiting out the 20 s poll.
    await this.waitForSocket(this.child);
    await this.attachAndHold({ recoverMismatch: true });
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

  /** Attach a RemoteSession and hold it until the runner link drops. */
  private async attachAndHold({ recoverMismatch }: { readonly recoverMismatch: boolean }): Promise<void> {
    this.setPhase({
      phase: 'attaching',
      socket: this.socketPath,
    });
    let session: RemoteSession;
    try {
      session = await connectRemoteSession({
        role: 'desktop',
        socketPath: this.socketPath,
        // Skip the full-history replay (protocol v6): the renderer pages its
        // transcript from the runner's authoritative log (chat.loadHistory),
        // never from this mirror, so replaying thousands of events (mostly
        // assistant_chunk) on every app start / desk switch / reconnect only
        // delayed the composer-ready gate. Live events still stream in. An
        // older bundled CLI ignores the option and replays in full — correct,
        // just slower.
        replay: 'none',
      });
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
        if (this.child && isRunning(this.child)) await this.stopOwnRunner();
        else await this.killForeignRunner();
        throw new Error(`stale runner replaced (${msg})`);
      }
      throw err;
    }
    if (this.stopped) {
      await session.close();
      return;
    }
    this.session = session;
    // A clean attach clears the recovery counter so a later, unrelated stale
    // daemon still gets its one recovery attempt.
    this.mismatchRecoveries = 0;

    timing('runner', elapsedMs(this.attachStart));
    recordDiagnosticStep('runner_connected');
    const info = session.getInfo();
    this.setPhase({
      phase: 'connected',
      socket: this.socketPath,
      sessionId: String(info.sessionId ?? '(unknown)'),
      activeProvider: info.activeProvider ?? null,
      activeMode: info.activeMode ?? null,
    });
    const connectedAt = Date.now();

    // Block here until the session drops. `onClose` fires exactly once
    // (per RemoteSession's docs) when the runner link tears down.
    await new Promise<void>((resolve) => {
      session.onClose(() => resolve());
    });

    if (!this.stopped) {
      recordDiagnosticStep('runner_disconnected', 'failure');
      reportFailure('runner_disconnected', 'failure', { process: 'runner' });
    }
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

  private spawnServe(cli: CliInvocation): ChildProcess {
    const proc = spawnCli(cli, ['serve'], {
      env: {
        MOXXY_RUNNER_SOCKET: this.socketPath,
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
        // Resume this workspace's conversation across restarts (see ctor).
        ...(this.sessionId ? { MOXXY_SESSION_ID: this.sessionId } : {}),
        ...(this.options.transient ? { MOXXY_TRANSIENT_RUNNER: '1' } : {}),
      },
      ...(this.cwd ? { cwd: this.cwd } : {}),
    });
    proc.stdout?.on('data', (chunk) => this.consumeLog('stdout', chunk));
    proc.stderr?.on('data', (chunk) => this.consumeLog('stderr', chunk));
    // A start that fails (no `node`, a missing folder) is reported as an
    // 'error' event, and one nobody listens to crashes the whole app. The wait
    // for the socket listens only while it waits, which can end first.
    proc.on('error', (err) => this.pushLog('stderr', `child spawn error: ${err.message}`));
    return proc;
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

  private async waitForSocket(child: ChildProcess | null = null): Promise<void> {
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
      const deadline = Date.now() + SOCKET_WAIT_MS;
      // Back off the poll interval (200ms → 500ms) so a reachable-but-slow-to-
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
        pollMs = Math.min(pollMs + 100, SOCKET_POLL_MAX_MS);
      }
      throw new Error(
        `moxxy serve did not bind ${this.socketPath} within ${SOCKET_WAIT_MS} ms`,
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

const SIGKILL_GRACE_MS = 2_000;

function isRunning(child: ChildProcess): boolean {
  return child.exitCode === null && child.signalCode === null;
}

/**
 * SIGTERM the child, then SIGKILL if it hasn't exited within the grace
 * window — so a wedged `moxxy serve` can't survive as a zombie holding
 * the socket after the desktop quits. Resolves once the child is gone or
 * the grace elapses.
 */
function terminateChild(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  // A child whose start failed has no pid and no process to stop. Signalling it
  // anyway reached kill(0, SIGTERM) on Node 22: the app's whole process group.
  if (child.pid === undefined) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      try {
        if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      } catch {
        /* already dead */
      }
      resolve();
    }, SIGKILL_GRACE_MS);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
    try {
      child.kill('SIGTERM');
    } catch {
      clearTimeout(timer);
      resolve();
    }
  });
}
