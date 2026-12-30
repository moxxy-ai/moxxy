import { waitFor, waitUpTo, type AgentActivity, type AgentTurnStart } from '@moxxy/sdk';

/** A running vendor agent session (a process, a thread on an app-server). */
export interface LiveSession {
  close(): void | Promise<void>;
  /**
   * What the agent still does, or set itself to do, with no Moxxy turn running; `undefined` when it rests.
   * An agent that does not say counts as in use: its chat keeps its process.
   */
  inUse?(): string | undefined;
}

/** Starts a conversation's agent. `signal` ends the start: the person stopped the turn, or nobody needs the agent any more. */
export type StartAgentSession<T extends LiveSession> = (conversation: string, signal: AbortSignal) => Promise<T>;

export interface AgentSessionPoolOptions<T extends LiveSession> {
  /** How many agents may run at once across conversations. */
  readonly limit: number;
  /** How to start an agent, unless `acquire` is given its own way. */
  readonly create?: StartAgentSession<T>;
}

export interface AcquireOptions<T extends LiveSession> {
  readonly signal?: AbortSignal;
  /** Start the agent with this turn's settings (model, resume id, …). */
  readonly create?: StartAgentSession<T>;
}

/** One turn's hold on a conversation's agent. */
export interface AgentSessionLease<T extends LiveSession> {
  readonly session: T;
  /** The turn is over; the agent stays running for the next one. */
  release(): void;
  /** The agent is broken or out of date: close it; the next turn starts a new one. */
  discard(): Promise<void>;
  /** The agent will not do for this turn: close it and start another in its place, before the turns that wait. */
  replace(create: StartAgentSession<T>, signal?: AbortSignal): Promise<AgentSessionLease<T>>;
}

interface Entry<T> {
  session: T | undefined;
  busy: boolean;
  lastUsed: number;
  /** Aborted once the conversation has no use for the agent, so one still starting ends too. */
  readonly dropped: AbortController;
  /** Settles once a start cut short left nothing running. */
  cutShort?: Promise<unknown>;
}

/** How long clearing a conversation, a sign-out or a shutdown waits for an agent cut short in its start to be gone. */
const CUT_SHORT_WITHIN_MS = 5_000;

type Take<T> = { readonly kind: 'ready'; readonly entry: Entry<T> } | { readonly kind: 'start'; readonly entry: Entry<T> };

/**
 * One live agent per conversation, up to a limit. When the limit is reached
 * the agent used longest ago is closed; when every agent is in a turn, the
 * next conversation waits until a turn ends (woken by it, never by a timer).
 */
export class AgentSessionPool<T extends LiveSession> {
  private readonly entries = new Map<string, Entry<T>>();
  private readonly listeners = new Set<() => void>();
  private readonly agentTurnListeners = new Set<(start: AgentTurnStart) => void>();
  private readonly activityListeners = new Set<(activity: AgentActivity) => void>();
  private clock = 0;
  private closed = false;

  constructor(private readonly opts: AgentSessionPoolOptions<T>) {}

  get size(): number {
    return this.entries.size;
  }

  async acquire(conversation: string, opts: AcquireOptions<T> = {}): Promise<AgentSessionLease<T>> {
    const create = opts.create ?? this.opts.create;
    if (!create) throw new Error('No way to start an agent session was given.');
    const outcome = await waitFor(() => this.take(conversation), {
      wakeOn: [(wake) => this.subscribe(wake)],
      ...(opts.signal ? { signal: opts.signal } : {}),
    });
    if (outcome.status !== 'ready') throw abortError();
    const taken = outcome.value;
    if (taken.kind === 'start') await this.start(conversation, taken.entry, create, opts.signal);
    return this.lease(conversation, taken.entry);
  }

  /** Start the entry's agent. Stop, or the conversation ending, does not wait for it: an agent that still arrives is closed. */
  private async start(conversation: string, entry: Entry<T>, create: StartAgentSession<T>, stop: AbortSignal | undefined): Promise<void> {
    const signal = stop ? AbortSignal.any([entry.dropped.signal, stop]) : entry.dropped.signal;
    // An agent gets its place in the step that sees it is still wanted, so at every moment it is either there or closed.
    const starting = create(conversation, signal).then(async (session) => {
      if (signal.aborted) await session.close();
      else entry.session = session;
    });
    entry.cutShort = starting.catch(() => undefined);
    try {
      await untilAborted(starting, signal);
    } catch (err) {
      this.drop(conversation, entry);
      throw err;
    }
    if (!signal.aborted) return;
    // Stopped as the agent arrived: it waits here for the next turn.
    if (entry.session !== undefined && !entry.dropped.signal.aborted) this.free(entry);
    else this.drop(conversation, entry);
    throw entry.dropped.signal.aborted ? new Error('The agent was stopped while it started.') : abortError();
  }

  /** The entry's agent can take the next turn. */
  private free(entry: Entry<T>): void {
    entry.busy = false;
    entry.lastUsed = ++this.clock;
    this.changed();
  }

  /** Give up the conversation's place; its agent, or one still starting, is the caller's to close or wait for. */
  private drop(conversation: string, entry: Entry<T>): void {
    if (this.entries.get(conversation) === entry) this.entries.delete(conversation);
    this.changed();
  }

  /**
   * Hear the turns an agent of this pool takes up by itself. The pool, not the
   * provider client that started an agent, carries them: a conversation that
   * went to another connection and came back has a new client, while its agent
   * keeps running here.
   */
  onAgentTurn(listener: (start: AgentTurnStart) => void): () => void {
    this.agentTurnListeners.add(listener);
    return () => this.agentTurnListeners.delete(listener);
  }

  /** An agent of this pool took up a turn by itself. */
  agentTurn(start: AgentTurnStart): void {
    for (const listener of [...this.agentTurnListeners]) listener(start);
  }

  /** Hear what an agent of this pool did in the background between turns; carried by the pool for the reason `onAgentTurn` is. */
  onActivity(listener: (activity: AgentActivity) => void): () => void {
    this.activityListeners.add(listener);
    return () => this.activityListeners.delete(listener);
  }

  /** An agent of this pool did something in the background. */
  activity(activity: AgentActivity): void {
    for (const listener of [...this.activityListeners]) listener(activity);
  }

  /** The conversation's running agent, without taking it: Stop of a background work reaches it mid-turn too. */
  running(conversation: string): T | undefined {
    return this.entries.get(conversation)?.session;
  }

  /** What the conversation needs its running agent for now; `undefined` when the agent rests or none runs. */
  inUse(conversation: string): string | undefined {
    const entry = this.entries.get(conversation);
    if (!entry) return undefined;
    if (entry.busy) return 'its agent is in a turn';
    const { session } = entry;
    return session?.inUse ? session.inUse() : 'its agent does not say whether it works';
  }

  /** The conversation ended: close its agent, even mid-turn. */
  async close(conversation: string): Promise<void> {
    const entry = this.entries.get(conversation);
    if (!entry) return;
    this.entries.delete(conversation);
    const ended = endEntry(entry);
    this.changed();
    await ended;
  }

  /**
   * End every live agent and keep the pool open: the next turn starts a fresh
   * one. Used before a sign-out, so no running agent keeps (and saves back)
   * the account the person is signing out of.
   */
  async endAll(): Promise<void> {
    const entries = [...this.entries.values()];
    this.entries.clear();
    const ended = Promise.all(entries.map(endEntry));
    this.changed();
    await ended;
  }

  async closeAll(): Promise<void> {
    this.closed = true;
    await this.endAll();
  }

  /** Take the conversation's agent, or a place to start one; `undefined` means wait. */
  private take(conversation: string): Take<T> | undefined {
    if (this.closed) throw new Error('The agent sessions are closed.');
    const existing = this.entries.get(conversation);
    if (existing) {
      if (existing.busy) return undefined;
      existing.busy = true;
      existing.lastUsed = ++this.clock;
      return { kind: 'ready', entry: existing };
    }
    if (this.entries.size >= this.opts.limit && !this.evictIdlest()) return undefined;
    const entry: Entry<T> = { session: undefined, busy: true, lastUsed: ++this.clock, dropped: new AbortController() };
    this.entries.set(conversation, entry);
    return { kind: 'start', entry };
  }

  private evictIdlest(): boolean {
    let idlest: [string, Entry<T>] | undefined;
    for (const pair of this.entries) {
      if (pair[1].busy) continue;
      if (!idlest || pair[1].lastUsed < idlest[1].lastUsed) idlest = pair;
    }
    if (!idlest) return false;
    this.entries.delete(idlest[0]);
    void idlest[1].session?.close();
    return true;
  }

  private lease(conversation: string, entry: Entry<T>): AgentSessionLease<T> {
    const { session } = entry;
    if (session === undefined) throw new Error('An agent session was leased before it started.');
    let done = false;
    return {
      session,
      release: () => {
        if (done) return;
        done = true;
        this.free(entry);
      },
      discard: async () => {
        if (done) return;
        done = true;
        this.drop(conversation, entry);
        await session.close();
      },
      replace: async (create, stop) => {
        done = true;
        entry.session = undefined;
        const startAnother: StartAgentSession<T> = async (name, signal) => {
          await session.close();
          return create(name, signal);
        };
        await this.start(conversation, entry, startAnother, stop);
        return this.lease(conversation, entry);
      },
    };
  }

  private subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private changed(): void {
    for (const listener of [...this.listeners]) listener();
  }
}

/** Close the entry's agent; one still starting is told to end and waited for. */
async function endEntry(entry: Entry<LiveSession>): Promise<void> {
  entry.dropped.abort();
  if (entry.session) await entry.session.close();
  else if (entry.cutShort) await waitUpTo(CUT_SHORT_WITHIN_MS, entry.cutShort);
}

/** Waits for the work, or until the signal aborts, whatever the work came to at that moment. */
async function untilAborted(work: Promise<void>, signal: AbortSignal): Promise<void> {
  let stop = (): void => undefined;
  const aborted = new Promise<void>((resolve) => (stop = resolve));
  signal.addEventListener('abort', stop, { once: true });
  if (signal.aborted) stop();
  try {
    await Promise.race([work, aborted]);
  } catch (err) {
    if (!signal.aborted) throw err;
  } finally {
    signal.removeEventListener('abort', stop);
  }
}

function abortError(): Error {
  const error = new Error('Waiting for an agent session was aborted.');
  error.name = 'AbortError';
  return error;
}
