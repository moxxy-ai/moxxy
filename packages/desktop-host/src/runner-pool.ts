/**
 * RunnerPool — one supervised `moxxy serve` per workspace.
 *
 * Each workspace gets its own unix socket so cwds don't collide and
 * runs concurrently: a long turn in workspace A keeps streaming while
 * the user types in workspace B. Switching workspaces in the sidebar
 * never tears down the other runner — it just changes which one the
 * UI is foregrounding.
 *
 * One pool instance lives in the main process for the lifetime of the
 * app. Closing the app calls {@link stopAll}, which fans out to every
 * supervisor.
 */

import { EventEmitter } from 'node:events';

import { platformSocket, type ReleaseAnswer } from '@moxxy/runner';
import { moxxyPath } from '@moxxy/sdk/server';

import { RunnerSupervisor, type ReleasedChat } from './runner-supervisor';
import { SpareRunner } from './spare-runner';

/** Workspace id used for the "no workspace bound" runner. Stable across
 *  runs so the same socket is reused. */
export const UNBOUND_ID = '__unbound__';

interface Entry {
  readonly id: string;
  readonly supervisor: RunnerSupervisor;
}

export interface RunnerPoolOptions {
  /** One-time host preparation that must finish before any runner starts (the
   *  desktop uses it for plugin seeding + stale-socket cleanup). */
  readonly beforeStart?: () => Promise<void>;
  /** How long after a chat opened the process for the next one is prepared. */
  readonly spareDelayMs?: number;
}

export class RunnerPool extends EventEmitter {
  private entries = new Map<string, Entry>();
  private transient = new Set<RunnerSupervisor>();
  /** In-flight creations, keyed by id, so two concurrent getOrCreate(id) calls
   *  share ONE creation instead of both seeding + spawning (which would orphan
   *  a supervisor and race two writes of the session log). */
  private pending = new Map<string, Promise<RunnerSupervisor>>();
  /** Chats whose process is just being asked whether it can end. */
  private asking = new Map<string, Promise<unknown>>();
  /** Chats that gave their process back and were not opened since. */
  private released = new Map<string, ReleasedChat>();
  private activeId: string | null = null;
  private preparation: Promise<void> | null = null;
  private stopped = false;
  private readonly spare: SpareRunner;

  constructor(private readonly options: RunnerPoolOptions = {}) {
    super();
    this.spare = new SpareRunner({ delayMs: options.spareDelayMs });
  }

  /**
   * Return (creating if needed) the supervisor bound to the given
   * workspace. `cwd === null` is reserved for the unbound runner.
   * Calling this on a workspace whose cwd has changed updates the
   * supervisor in place — its run loop will tear down and respawn.
   */
  async getOrCreate(id: string, cwd: string | null): Promise<RunnerSupervisor> {
    if (this.stopped) throw new Error('RunnerPool is stopped');
    await this.prepare();
    await this.asked(id);
    if (this.stopped) throw new Error('RunnerPool stopped before runner startup completed');
    const existing = this.entries.get(id);
    if (existing) {
      await existing.supervisor.setCwd(cwd);
      return existing.supervisor;
    }
    // Serialize creation per id: Electron IPC dispatches concurrent invokes, and
    // several handlers call getOrCreate for the same active session — without
    // this, two calls both pass the `existing` check and both seed + spawn.
    const inflight = this.pending.get(id);
    if (inflight) {
      const supervisor = await inflight;
      await supervisor.setCwd(cwd);
      return supervisor;
    }
    const created = this.createSupervisor(id, cwd);
    this.pending.set(id, created);
    try {
      return await created;
    } finally {
      this.pending.delete(id);
    }
  }

  /**
   * Attach (creating if needed) an entry for a runner someone ELSE owns — a
   * channel bot's own runner on `socketPath`. The supervisor is attach-only
   * (never spawns, kills or wipes it), and the entry never takes the
   * foreground: it is reached by id, like the chat view of that channel.
   */
  async attach(id: string, socketPath: string): Promise<RunnerSupervisor> {
    if (this.stopped) throw new Error('RunnerPool is stopped');
    const existing = this.entries.get(id);
    if (existing) return existing.supervisor;
    const supervisor = new RunnerSupervisor(socketPath, id, { attachOnly: true });
    this.track(id, supervisor);
    return supervisor;
  }

  /** A supervised session that is never listed or selected as a chat. */
  async startTransient(id: string, cwd: string | null): Promise<RunnerSupervisor> {
    await this.prepare();
    if (this.stopped) throw new Error('RunnerPool is stopped');
    const supervisor = new RunnerSupervisor(socketFor(id), undefined, { transient: true });
    await supervisor.setCwd(cwd);
    if (this.stopped) throw new Error('RunnerPool is stopped');
    this.transient.add(supervisor);
    void supervisor.run();
    return supervisor;
  }

  async stopTransient(supervisor: RunnerSupervisor): Promise<void> {
    try {
      await supervisor.stop();
    } finally {
      this.transient.delete(supervisor);
    }
  }

  private async createSupervisor(id: string, cwd: string | null): Promise<RunnerSupervisor> {
    const socketPath = socketFor(id);
    // Pass the workspace id as the runner's sticky session id so each
    // workspace resumes its own conversation + model context across app
    // restarts (the runner persists to ~/.moxxy/sessions/<id>.jsonl and
    // resumes it next launch) instead of booting an empty session every time.
    const returning = this.released.get(id);
    this.released.delete(id);
    const supervisor = new RunnerSupervisor(socketPath, id, { spare: this.spare, returning });
    // Only once a chat is open: before that it would slow that chat down.
    supervisor.on('change', () => {
      if (supervisor.remote()) this.spare.prepare();
    });
    if (cwd) await supervisor.setCwd(cwd);
    if (this.stopped) {
      await supervisor.stop();
      throw new Error('RunnerPool stopped before supervisor creation completed');
    }
    this.track(id, supervisor);
    if (this.activeId === null) this.activeId = id;
    return supervisor;
  }

  /**
   * Take the process back from a chat nobody uses. The process has the last word;
   * when nothing needs it, it ends with everything it started, and the chat is then
   * like one not opened since the app started: {@link getOrCreate} brings it back.
   * Settles once the process is gone.
   */
  async release(id: string): Promise<ReleaseAnswer> {
    const entry = this.entries.get(id);
    if (!entry || this.asking.has(id)) return { kind: 'stays', why: 'it has no process' };
    if (id === this.activeId) return { kind: 'stays', why: 'it is the open chat' };
    // Terminals find this one by its address, and may come at any time.
    if (id === UNBOUND_ID) return { kind: 'stays', why: 'terminals attach to it' };
    const asked = this.ask(entry);
    this.asking.set(id, asked);
    const answer = await asked;
    if (answer.kind === 'stays') return answer;
    await answer.chat.gone;
    return { kind: 'ending' };
  }

  private async ask({ id, supervisor }: Entry): ReturnType<RunnerSupervisor['release']> {
    try {
      const answer = await supervisor.release();
      if (answer.kind === 'ending') this.letGo(id, supervisor, answer.chat);
      return answer;
    } finally {
      this.asking.delete(id);
    }
  }

  private letGo(id: string, supervisor: RunnerSupervisor, chat: ReleasedChat): void {
    supervisor.removeAllListeners();
    this.entries.delete(id);
    this.released.set(id, chat);
    this.emit('change', id);
    // It became the open chat while its process was asked.
    if (this.activeId === id) void this.bringBack(id).catch(() => undefined);
  }

  /** Start the process of a chat that gave its own back again. Any other chat is left as it is. */
  async bringBack(id: string): Promise<void> {
    await this.asked(id);
    const chat = this.released.get(id);
    if (chat) await this.getOrCreate(id, chat.cwd);
  }

  /** Settles once it is known whether the chat keeps its process. Whoever wants to
   *  use a chat waits for this: a process that agreed to end takes no more work. */
  async asked(id: string): Promise<void> {
    while (this.asking.has(id)) await this.asking.get(id);
  }

  private track(id: string, supervisor: RunnerSupervisor): void {
    this.entries.set(id, { id, supervisor });
    // Forward every supervisor's change event upward, tagged with the
    // workspace id, so the IPC layer can fan out to the renderer with
    // a per-workspace routing key.
    supervisor.on('change', () => this.emit('change', id));
    void supervisor.run();
  }

  /**
   * Finish the desktop's one-time runtime preparation without creating a
   * runner. Non-runner subprocesses such as provider login use the same gate so
   * they cannot race plugin seeding on a fresh profile.
   */
  async prepare(): Promise<void> {
    const beforeStart = this.options.beforeStart;
    if (!beforeStart) return;
    if (!this.preparation) this.preparation = beforeStart();
    await this.preparation;
  }

  /** Mark a workspace as foregrounded — the chat view follows it. */
  setActive(id: string): void {
    if (!this.entries.has(id)) {
      throw new Error(`RunnerPool.setActive: unknown workspace ${id}`);
    }
    if (this.activeId === id) return;
    this.activeId = id;
    this.emit('active', id);
  }

  /** Currently-foregrounded workspace, or null. */
  active(): RunnerSupervisor | null {
    if (!this.activeId) return null;
    return this.entries.get(this.activeId)?.supervisor ?? null;
  }

  activeWorkspaceId(): string | null {
    return this.activeId;
  }

  /** Lookup by id without auto-creation. */
  get(id: string): RunnerSupervisor | null {
    return this.entries.get(id)?.supervisor ?? null;
  }

  list(): ReadonlyArray<{ id: string; supervisor: RunnerSupervisor }> {
    return Array.from(this.entries.values()).map((e) => ({
      id: e.id,
      supervisor: e.supervisor,
    }));
  }

  /** Stop & forget one workspace's runner. Safe to call during
   *  workspace deletion. */
  async remove(id: string): Promise<void> {
    const entry = this.entries.get(id);
    if (!entry) {
      const released = this.released.get(id);
      this.released.delete(id);
      return released?.gone;
    }
    this.entries.delete(id);
    if (this.activeId === id) {
      const next = this.entries.keys().next();
      this.activeId = next.done ? null : next.value;
      if (this.activeId) this.emit('active', this.activeId);
    }
    await entry.supervisor.stop().catch(() => undefined);
    entry.supervisor.removeAllListeners();
  }

  /** Tear down every supervised runner. Awaited from `before-quit`. */
  async stopAll(): Promise<void> {
    this.stopped = true;
    const all = Array.from(this.entries.values());
    const pending = Array.from(this.pending.values());
    const preparation = this.preparation;
    this.entries.clear();
    this.activeId = null;
    await Promise.all(
      [
        ...all.map((e) =>
          e.supervisor
            .stop()
            .catch(() => undefined)
            .finally(() => e.supervisor.removeAllListeners()),
        ),
        ...[...this.transient].map((supervisor) => this.stopTransient(supervisor)),
        ...[...this.released.values()].map(({ gone }) => gone),
        this.spare.stop(),
        ...pending.map((creation) => creation.then(() => undefined).catch(() => undefined)),
        ...(preparation
          ? [preparation.then(() => undefined).catch(() => undefined)]
          : []),
      ],
    );
  }
}

/**
 * Per-workspace socket path. Unbound runner keeps the legacy
 * `~/.moxxy/serve.sock` path so external tools (TUI, `moxxy attach`)
 * keep working when the user hasn't bound a workspace yet.
 */
export function socketFor(id: string, platform: NodeJS.Platform = process.platform): string {
  // platformSocket() owns the unix-path-vs-Windows-named-pipe split (a raw
  // .sock path can't be bound on Windows). The unbound runner derives the same
  // address as the runner's own default (runnerSocketPath) so an external
  // `moxxy tui` / attach still finds it; bound workspaces get a distinct one.
  if (id === UNBOUND_ID) {
    return (
      process.env.MOXXY_RUNNER_SOCKET ??
      platformSocket('serve', moxxyPath('serve.sock'), platform)
    );
  }
  // Defense-in-depth: on unix the id is interpolated into a real filesystem
  // path (`serve-${id}.sock`), so a future caller passing a renderer-supplied id
  // (the renderer is untrusted per security.ts) with `/`, `\`, or `..` could
  // escape the sockets dir. Windows pipe names are already sanitized inside
  // platformSocket(), so this only gates the path-segment branch. Reject any id
  // that isn't a single safe path segment before it reaches the filesystem.
  if (platform !== 'win32' && !isSafeSocketSegment(id)) {
    throw new Error(`Refusing to build a socket path for an unsafe workspace id: ${JSON.stringify(id)}`);
  }
  // Workspace-bound sockets sit under $MOXXY_HOME/desktop/sockets/ on unix so
  // isolated profiles never inspect or stop one another's runners; on Windows
  // they become `\\.\pipe\moxxy-serve-<id>`.
  return platformSocket(
    `serve-${id}`,
    moxxyPath('desktop', 'sockets', `serve-${id}.sock`),
    platform,
  );
}

/** A workspace id that is safe to interpolate into a filesystem socket path:
 *  one non-empty segment of word chars / dash / dot, never `.`/`..`, no path
 *  separators or NUL. UUIDs (the only ids DeskStore mints) satisfy this. */
function isSafeSocketSegment(id: string): boolean {
  return /^[A-Za-z0-9_.-]+$/.test(id) && id !== '.' && id !== '..';
}
