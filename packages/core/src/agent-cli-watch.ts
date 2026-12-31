import type { AgentCliReport, ModelDescriptor, ProviderDef } from '@moxxy/sdk';
import type { Logger } from './logger.js';

const HOUR_MS = 60 * 60_000;

/**
 * Where each agent connection's CLI stands — missing, too old, behind the
 * vendor's latest — kept as one state per session and reported in its info,
 * so the desktop, the TUI and any attached client read the same answer.
 *
 * A long-lived host (the TUI, `moxxy serve`) calls `start()`: a check now and
 * one every hour. Checking only reads versions; updating is the person's
 * action and never happens here.
 */
export class AgentCliWatch {
  private readonly reports = new Map<string, AgentCliReport>();
  private readonly offered = new Map<string, ReadonlyArray<ModelDescriptor>>();
  private readonly listeners = new Set<() => void>();
  private timer: ReturnType<typeof setInterval> | null = null;
  /** The check of each agent that still runs. */
  private readonly running = new Map<string, Promise<void>>();
  private stopped = false;

  constructor(
    private readonly providers: () => ReadonlyArray<ProviderDef>,
    private readonly logger: Logger,
  ) {}

  report(name: string): AgentCliReport | undefined {
    return this.reports.get(name);
  }

  /** The models the agent last said it offers; undefined until it answered. */
  models(name: string): ReadonlyArray<ModelDescriptor> | undefined {
    return this.offered.get(name);
  }

  /** End the live sessions of one agent connection (before a sign-out); a name with no agent is a no-op. */
  async closeSessions(name: string): Promise<void> {
    const def = this.providers().find((p) => p.name === name);
    await def?.agentCli?.closeSessions?.();
  }

  /** Called when a CLI's state or version changed; returns the unsubscribe. */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Check every connection's CLI; `refresh` asks the vendors' registry again.
   * Each agent on its own: one that never answers holds up neither what the
   * others say nor their next check. Overlapping plain checks share one run.
   */
  async check(opts: { readonly refresh?: boolean } = {}): Promise<void> {
    const refresh = opts.refresh === true;
    await Promise.all(this.providers().map((def) => (refresh ? undefined : this.running.get(def.name)) ?? this.begin(def, refresh)));
  }

  private begin(def: ProviderDef, refresh: boolean): Promise<void> {
    const run = this.checkOne(def, refresh).finally(() => {
      if (this.running.get(def.name) === run) this.running.delete(def.name);
    });
    this.running.set(def.name, run);
    return run;
  }

  start(intervalMs = HOUR_MS): void {
    if (this.timer || this.stopped) return;
    void this.check();
    this.timer = setInterval(() => void this.check(), intervalMs);
    this.timer.unref?.();
  }

  /** The session is over; a start() that comes after it (a host still finishing its own checks) does nothing. */
  stop(): void {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private async checkOne(def: ProviderDef, refresh: boolean): Promise<void> {
    if (!def.agentCli) return;
    let changed = false;
    try {
      const next = await def.agentCli.check({ refresh });
      const before = this.reports.get(def.name);
      this.reports.set(def.name, next);
      changed = !before || differs(before, next);
      if (await this.listModels(def, next)) changed = true;
    } catch (err) {
      this.logger.warn('could not check an agent CLI', {
        provider: def.name,
        error: err instanceof Error ? err.message : String(err),
      });
    }
    if (!changed) return;
    for (const listener of this.listeners) listener();
  }

  /** Ask a usable agent for its models; true when the list changed. A failed or empty answer keeps the last list. */
  private async listModels(def: ProviderDef, report: AgentCliReport): Promise<boolean> {
    const list = def.agentCli?.models;
    if (report.signedIn === false || report.state === 'missing') return this.offered.delete(def.name);
    if (!list) return false;
    let models: ReadonlyArray<ModelDescriptor>;
    try {
      models = await list();
    } catch (err) {
      this.logger.warn('could not list an agent\'s models', {
        provider: def.name,
        error: err instanceof Error ? err.message : String(err),
      });
      return false;
    }
    if (models.length === 0) return false;
    const before = this.offered.get(def.name);
    this.offered.set(def.name, models);
    return !before || before.map((m) => m.id).join('\n') !== models.map((m) => m.id).join('\n');
  }
}

/** What a person would see change; `checkedAt` alone is not a change. */
function differs(a: AgentCliReport, b: AgentCliReport): boolean {
  return (
    a.state !== b.state ||
    a.installed !== b.installed ||
    a.path !== b.path ||
    a.origin !== b.origin ||
    a.manualUpdate !== b.manualUpdate ||
    a.repair !== b.repair ||
    a.latest !== b.latest ||
    a.signedIn !== b.signedIn ||
    a.account !== b.account ||
    a.knownIssue?.version !== b.knownIssue?.version ||
    a.knownIssue?.reason !== b.knownIssue?.reason
  );
}
