import type { Session } from '@moxxy/core';
import { AwaitedAgent } from './awaited-agent.js';
import { waitUpTo } from './wait-up-to.js';

/**
 * The longest anyone waits for sign-in checks. On a slow PC the agents take
 * about 18 s, one after another. A check that needs longer than this hangs, or
 * installs the agent's SDK: its provider is not known yet, which is not "signed
 * out". The check goes on, never ended from here, and its answer counts when it
 * comes.
 */
export const SIGN_IN_CHECK_LIMIT_MS = 30_000;

interface SignInCheck {
  /** Its place among the session's checks: an older answer never replaces a newer one. */
  readonly turn: number;
  /** When the wait it was started for began. */
  readonly since: number;
  /** What a client of the provider needs; rejects when it is not signed in. */
  readonly credentials: Promise<Record<string, unknown>>;
}

/**
 * Which providers of a session are signed in (vault keys, env, an agent's own
 * sign-in), kept on the session as they answer: the ready set model pickers
 * read, and the `auth:provider:<name>` requirement plugins can ask for. The
 * active provider works by definition, except an agent the chat started on
 * before it had answered (see {@link startOn}).
 */
class ProviderSignIns {
  private turns = 0;
  /** The check of each provider that still runs. A round shares it, so commands that hang do not pile up. */
  private readonly running = new Map<string, SignInCheck>();
  /** The turn of the newest check that has answered, by provider. */
  private readonly answered = new Map<string, number>();
  private readonly listeners = new Set<() => void>();
  /** Whether something changed that the listeners have not heard of. */
  private unannounced = false;
  /** What the chat started on in place of an agent that had not answered. */
  private standIn: AwaitedAgent | null = null;

  constructor(private readonly session: Session) {}

  /**
   * Make the agent `name` active before its check, which still runs, has
   * answered. The chat can be used, a message waits for the answer up to the
   * limit, and the agent takes over by itself once it says that it is signed in.
   */
  startOn(name: string, credentials: Promise<Record<string, unknown>>, limitMs = SIGN_IN_CHECK_LIMIT_MS): void {
    const { providers } = this.session;
    const def = providers.list().find((p) => p.name === name);
    if (!def) throw new Error(`Provider not registered: ${name}`);
    const known = this.known();
    this.standIn = new AwaitedAgent(def, (standIn, signal) => this.waitForAgent(standIn, limitMs, signal));
    providers.replace(def, this.standIn);
    providers.setActive(name);
    this.session.readyProviders = new Set([...known].filter((p) => p !== name));
    this.noteAnswer(name, this.start(name, Date.now(), credentials));
  }

  /**
   * Ask every provider now and wait for the answers up to the limit. A session
   * without a credential resolver has nothing to ask with, so it is left as it is.
   */
  async refresh(limitMs: number): Promise<void> {
    const { credentialResolver, logger } = this.session;
    if (!credentialResolver) return;
    const status = await waitUpTo(limitMs, this.askAll(limitMs), this.session.signal);
    // Now, not a moment later: whoever asked for this round looks at the result next.
    this.announce();
    if (status === 'timeout') {
      logger.warn('some providers have not said yet whether they are signed in', { providers: [...this.running.keys()] });
    }
  }

  /**
   * What a client of `name` needs, for someone switching to it. Always a check
   * of its own: one that hangs must not keep the provider out of reach.
   */
  async credentials(name: string, limitMs: number): Promise<Record<string, unknown>> {
    const { credentials, turn } = this.start(name, Date.now());
    if ((await waitUpTo(limitMs, credentials, this.session.signal)) === 'ready') return credentials;
    credentials.then(
      () => this.note(name, true, turn),
      () => undefined,
    );
    throw new Error(`${this.titleOf(name)} has not said yet whether it is signed in. Try again in a moment.`);
  }

  /** `name` was just connected or switched to: what an older check still says does not count. */
  markReady(name: string): void {
    this.note(name, true, ++this.turns);
  }

  /** Called when a provider turns out signed in or signed out, once for answers that come together. Returns the unsubscribe. */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * One at a time, as each agent's check starts its CLI: all together they slow
   * down a first message on a PC with few cores, and each other, until one runs
   * into a limit of its own. One that takes a third of the limit probably hangs,
   * so then the next is asked as well. Agents last: the others only read a key.
   */
  private async askAll(limitMs: number): Promise<void> {
    const { providers, signal } = this.session;
    const active = providers.getActiveName();
    if (active && !this.isAwaited(active)) this.markReady(active);
    const others = providers.list().filter((p) => p.name !== active || (this.isAwaited(p.name) && !this.running.has(p.name)));
    const agentsLast = [...others.filter((p) => !p.agentName), ...others.filter((p) => p.agentName)];
    const since = Date.now();
    const awaited: Promise<void>[] = [];
    for (const { name } of agentsLast) {
      if (signal.aborted) return;
      const running = this.running.get(name);
      const hadItsTime = running !== undefined && since - running.since >= limitMs;
      const answer = this.ask(name, since);
      if (hadItsTime) continue;
      awaited.push(answer);
      await waitUpTo(limitMs / 3, answer, signal);
    }
    await Promise.all(awaited);
  }

  /** Put on the session what `name` says from now on. */
  private async ask(name: string, since: number): Promise<void> {
    const running = this.running.get(name);
    if (running) {
      // It may have started before what this round is about (a key just saved), so ask once more after it.
      await running.credentials.catch(() => undefined);
      if (this.session.signal.aborted) return;
    }
    const { credentials, turn } = this.running.get(name) ?? this.start(name, since);
    const signedIn = await credentials.then(
      () => true,
      () => false,
    );
    this.note(name, signedIn, turn);
  }

  private start(name: string, since: number, asked = this.askFor(name)): SignInCheck {
    const check: SignInCheck = {
      turn: ++this.turns,
      since,
      credentials: asked.then((config) => {
        this.takeOver(name, config);
        return config;
      }),
    };
    if (!this.running.has(name)) this.running.set(name, check);
    const ended = (): void => {
      if (this.running.get(name) === check) this.running.delete(name);
    };
    check.credentials.then(ended, ended);
    return check;
  }

  private async askFor(name: string): Promise<Record<string, unknown>> {
    const { credentialResolver } = this.session;
    return credentialResolver ? credentialResolver(name) : {};
  }

  /** Holds a message until the agent has taken over from `standIn`, or `signal` stops the message. */
  private async waitForAgent(standIn: AwaitedAgent, limitMs: number, signal = this.session.signal): Promise<void> {
    const { providers } = this.session;
    const { name } = standIn;
    const running = this.running.get(name);
    const check = running && Date.now() - running.since < limitMs ? running : this.start(name, Date.now());
    if (check !== running) this.noteAnswer(name, check);
    const left = new AbortController();
    const stopWatching = providers.onActiveChange(() => left.abort());
    const status = await waitUpTo(
      limitMs,
      Promise.race([check.credentials, standIn.arrived]),
      AbortSignal.any([signal, left.signal]),
    ).finally(stopWatching);
    if (signal.aborted) return;
    if (left.signal.aborted) throw new Error(`Another model was picked before ${this.titleOf(name)} answered. Send the message again.`);
    if (status === 'ready' && !this.isAwaited(name)) return;
    // It answered, but no agent took over: this says why.
    if (status === 'ready') await check.credentials;
    throw new Error(`${this.titleOf(name)} has not said yet whether it is signed in. Try again in a moment, or pick another model.`);
  }

  /** `name` is signed in: when the chat waits for it, its own client replaces the stand-in, also for messages already sent. */
  private takeOver(name: string, config: Record<string, unknown>): void {
    const { providers } = this.session;
    const def = providers.list().find((p) => p.name === name);
    if (!def || !this.standIn || !this.isAwaited(name)) return;
    const agent = def.createClient(config);
    providers.replace(def, agent);
    this.standIn.takeOver(agent);
  }

  /** Whether the chat runs on `name` and still waits for it. */
  private isAwaited(name: string): boolean {
    const { providers } = this.session;
    return this.standIn?.name === name && providers.getActiveName() === name && providers.isActiveClient(this.standIn);
  }

  /** The providers known to be signed in so far. */
  private known(): ReadonlySet<string> {
    const active = this.session.providers.getActiveName();
    return this.session.readyProviders ?? new Set(active && !this.isAwaited(active) ? [active] : []);
  }

  private titleOf(name: string): string {
    return this.session.providers.list().find((p) => p.name === name)?.agentName ?? name;
  }

  private noteAnswer(name: string, { credentials, turn }: SignInCheck): void {
    credentials.then(
      () => this.note(name, true, turn),
      () => this.note(name, false, turn),
    );
  }

  private note(name: string, signedIn: boolean, turn: number): void {
    const { providers, requirements, signal } = this.session;
    if (signal.aborted || turn <= (this.answered.get(name) ?? 0)) return;
    this.answered.set(name, turn);
    const before = this.known();
    const ready = signedIn || (name === providers.getActiveName() && !this.isAwaited(name));
    if (ready) requirements.setRuntime(`auth:provider:${name}`, 'ready');
    else requirements.clearRuntime(`auth:provider:${name}`);
    this.session.readyProviders = new Set(
      providers
        .list()
        .map((p) => p.name)
        .filter((p) => (p === name ? ready : before.has(p))),
    );
    if (ready === before.has(name)) return;
    this.unannounced = true;
    setImmediate(() => this.announce());
  }

  /** Mostly nobody awaits the answer that led here, so nobody could catch what a listener throws. */
  private announce(): void {
    if (!this.unannounced) return;
    this.unannounced = false;
    for (const listener of [...this.listeners]) {
      try {
        listener();
      } catch (err) {
        this.session.logger.warn('could not announce a sign-in', { error: err instanceof Error ? err.message : String(err) });
      }
    }
  }
}

/** One per session, as checks outlive the round, and the runner, that started them. */
const signIns = new WeakMap<Session, ProviderSignIns>();

export function providerSignIns(session: Session): ProviderSignIns {
  const known = signIns.get(session) ?? new ProviderSignIns(session);
  signIns.set(session, known);
  return known;
}

/** Ask every provider of the session whether it is signed in (see {@link ProviderSignIns.refresh}). */
export async function refreshProviderReadiness(session: Session, limitMs = SIGN_IN_CHECK_LIMIT_MS): Promise<void> {
  await providerSignIns(session).refresh(limitMs);
}
