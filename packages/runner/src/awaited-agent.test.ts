/**
 * A chat whose own agent has not said yet whether it is signed in. Real
 * sessions, turns, servers and sockets; the vendor's side of the boundary, the
 * sign-in check and the agent itself, is scripted.
 */
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Session, autoAllowResolver, collectTurn, createSubagentSpawner, silentLogger } from '@moxxy/core';
import defaultModePlugin from '@moxxy/mode-default';
import { defineMode, definePlugin, defineProvider, type AgentOwnModes, type MoxxyEvent } from '@moxxy/sdk';
import { FakeAgentProvider, FakeProvider, textReply } from '@moxxy/testing';
import { removeDir } from '@moxxy/vitest-preset/fs';
import { platformSocket } from './socket-path.js';
import { providerSignIns } from './provider-readiness.js';
import { startRunnerServer, type RunnerServer } from './server.js';
import { connectRemoteSession, type RemoteSession } from './remote-session.js';

type Config = Record<string, unknown>;

const AGENT = 'claude-code';
const UNANSWERED =
  'Claude has not said yet whether it is signed in. Try again in a moment, or pick another model.';
const closers: Array<() => Promise<void>> = [];
let home: string;

beforeEach(async () => {
  home = await mkdtemp(path.join(os.tmpdir(), 'moxxy-awaited-'));
  vi.stubEnv('MOXXY_HOME', home);
});

afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
  vi.unstubAllEnvs();
  await removeDir(home);
});

/** An answer the test gives when it wants to. */
function answer(): { readonly given: Promise<Config>; readonly signedIn: (config?: Config) => void; readonly refused: (why: string) => void } {
  let signedIn = (_config?: Config): void => undefined;
  let refused = (_why: string): void => undefined;
  const given = new Promise<Config>((resolve, reject) => {
    signedIn = (config = {}) => resolve(config);
    refused = (why) => reject(new Error(why));
  });
  return { given, signedIn, refused };
}

/** A session with Claude, whose client says hello and with what it was built, and a provider that needs only a key. */
function chat(agentOwns?: AgentOwnModes) {
  const session = new Session({ cwd: process.cwd(), logger: silentLogger, permissionResolver: autoAllowResolver });
  closers.push(() => session.close());
  const keyed = new FakeProvider({ name: 'keyed', script: [textReply('hi from keyed')] });
  session.pluginHost.registerStatic(defaultModePlugin);
  session.pluginHost.registerStatic(
    definePlugin({
      name: '@test/providers',
      providers: [
        defineProvider({
          name: AGENT,
          agentName: 'Claude',
          models: [...keyed.models],
          createClient: (config) =>
            new FakeAgentProvider(
              async function* () {
                yield { type: 'message', text: `hello from ${String(config.executable ?? 'claude')}` };
              },
              AGENT,
              agentOwns ? { agentOwns } : {},
            ),
        }),
        defineProvider({ name: 'keyed', models: [...keyed.models], createClient: () => keyed }),
      ],
    }),
  );
  return session;
}

async function serve(session: Session, signInCheckLimitMs = 3_000): Promise<{ readonly server: RunnerServer; readonly desktop: RemoteSession }> {
  const name = `moxxy-awaited-${Math.random().toString(36).slice(2, 10)}`;
  const socketPath = platformSocket(name, path.join(os.tmpdir(), `${name}.sock`));
  const server = await startRunnerServer(session, { socketPath, signInCheckLimitMs });
  closers.push(() => server.close());
  const desktop = await connectRemoteSession({ socketPath, role: 'desktop' });
  closers.push(() => desktop.close());
  return { server, desktop };
}

function said(events: ReadonlyArray<MoxxyEvent>): string[] {
  return events.flatMap((e) => (e.type === 'assistant_message' ? [e.content] : []));
}

function errors(session: Session): string[] {
  return session.log.slice().flatMap((e) => (e.type === 'error' ? [e.message] : []));
}

function requirementMet(session: Session): boolean {
  return session.requirements.check([{ kind: 'runtime', name: `auth:provider:${AGENT}`, state: 'ready' }]).ready;
}

describe('a chat that starts on an agent which has not said yet whether it is signed in', () => {
  it('is on that agent, with its models, and does not call it ready', async () => {
    const session = chat();

    providerSignIns(session).startOn(AGENT, answer().given);

    const info = session.getInfo();
    expect(info.activeProvider).toBe(AGENT);
    expect(info.defaultModel).toBeDefined();
    expect(info.providers.find((p) => p.name === AGENT)?.models.length).toBeGreaterThan(0);
    expect(info.readyProviders).toEqual([]);
    expect(requirementMet(session)).toBe(false);
  });

  it('keeps the provider it was on before among the signed-in ones', () => {
    const session = chat();
    session.providers.setActive('keyed');

    providerSignIns(session).startOn(AGENT, answer().given);

    expect(session.getInfo().readyProviders).toEqual(['keyed']);
  });

  it('answers a message sent meanwhile once the agent says that it is signed in, and tells the clients', async () => {
    const session = chat();
    const claude = answer();
    providerSignIns(session).startOn(AGENT, claude.given);
    const { desktop } = await serve(session);
    const turn = collectTurn(session, 'hi');

    claude.signedIn({ executable: '/bin/claude' });

    expect(said(await turn)).toEqual(['hello from /bin/claude']);
    await vi.waitFor(() => expect(desktop.getInfo().readyProviders).toContain(AGENT));
    expect(requirementMet(session)).toBe(true);
  });

  it('gives a mode what the agent does by itself, as if it had been there from the start', async () => {
    const session = chat({ plan: true, goal: true });
    const seen: unknown[] = [];
    session.modes.register(
      defineMode({
        name: 'looks',
        run: async function* (ctx) {
          seen.push(ctx.provider.agentOwns);
        },
      }),
    );
    session.modes.setActive('looks');
    const claude = answer();
    providerSignIns(session).startOn(AGENT, claude.given);
    const turn = collectTurn(session, 'hi');

    claude.signedIn();
    await turn;

    expect(seen).toEqual([{ plan: true, goal: true }]);
  });

  it('says in the chat why the message got no answer when the agent stays silent', async () => {
    const session = chat();
    providerSignIns(session).startOn(AGENT, answer().given, 50);

    // An error of the turn, like any other of an agent, and not a failure of the turn itself: that one shows it twice.
    await collectTurn(session, 'hi');

    expect(errors(session)).toEqual([UNANSWERED]);
  });

  it('waits once for the limit, not again when the step of the agent begins', async () => {
    const session = chat();
    providerSignIns(session).startOn(AGENT, answer().given, 300);
    const since = Date.now();

    await collectTurn(session, 'hi');

    expect(Date.now() - since).toBeLessThan(550);
  });

  it('asks an agent that had its time once more at the next message', async () => {
    const session = chat();
    const asked = vi.fn(async (): Promise<Config> => ({}));
    session.credentialResolver = asked;
    providerSignIns(session).startOn(AGENT, answer().given, 50);
    await collectTurn(session, 'hi');
    expect(asked).not.toHaveBeenCalled();

    expect(said(await collectTurn(session, 'hi again'))).toEqual(['hello from claude']);
    expect(session.getInfo().readyProviders).toEqual([AGENT]);
  });

  it('says that the agent is signed out, and works once the person signed in, without a restart', async () => {
    const session = chat();
    const claude = answer();
    providerSignIns(session).startOn(AGENT, claude.given);
    claude.refused('Claude is not signed in.');
    session.credentialResolver = async () => {
      throw new Error('Claude is not signed in.');
    };
    await collectTurn(session, 'hi');
    expect(errors(session)).toEqual(['Claude is not signed in.']);
    expect(session.getInfo().readyProviders).toEqual([]);

    session.credentialResolver = async () => ({});

    expect(said(await collectTurn(session, 'hi'))).toEqual(['hello from claude']);
  });

  it('makes a sub-agent or a workflow, which start without a turn, wait as well', async () => {
    const session = chat();
    const claude = answer();
    providerSignIns(session).startOn(AGENT, claude.given);
    const helper = createSubagentSpawner({
      parentSession: session,
      parentTurnId: session.startTurn().turnId,
      parentSignal: session.signal,
      parentModel: 'any',
    }).spawn({ prompt: 'hi' });
    // Its step has begun by now, with nobody to take it yet.
    await new Promise((resolve) => setTimeout(resolve, 50));

    claude.signedIn();

    expect((await helper).text).toBe('hello from claude');
  });

  it('ends the wait on Stop as any stopped turn, with no error', async () => {
    const session = chat();
    providerSignIns(session).startOn(AGENT, answer().given);
    const stop = new AbortController();
    const turn = collectTurn(session, 'hi', { signal: stop.signal });
    await vi.waitFor(() => expect(session.log.ofType('user_prompt')).toHaveLength(1));

    stop.abort();

    const events = await turn;
    expect(events.map((e) => e.type)).toContain('abort');
    expect(errors(session)).toEqual([]);
  });

  it('moves to another provider at once, and a late answer does not take it back', async () => {
    const session = chat();
    const claude = answer();
    providerSignIns(session).startOn(AGENT, claude.given);
    session.credentialResolver = async () => ({});
    const { desktop } = await serve(session);
    const waiting = collectTurn(session, 'hi');

    await desktop.setActiveProvider('keyed');
    await waiting;
    expect(errors(session)).toEqual(['Another model was picked before Claude answered. Send the message again.']);
    claude.signedIn();

    await vi.waitFor(() => expect(desktop.getInfo().readyProviders).toEqual([AGENT, 'keyed']));
    expect(session.providers.getActiveName()).toBe('keyed');
    expect(said(await collectTurn(session, 'hi'))).toEqual(['hi from keyed']);
  });

  it('says so as well when the agent answers in the very moment another model is picked', async () => {
    const session = chat();
    const claude = answer();
    providerSignIns(session).startOn(AGENT, claude.given);
    const waiting = collectTurn(session, 'hi');
    await vi.waitFor(() => expect(session.log.ofType('user_prompt')).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 20));

    claude.signedIn();
    session.providers.setActive('keyed');
    await waiting;

    expect(errors(session)).toEqual(['Another model was picked before Claude answered. Send the message again.']);
  });

  it('lets a waiting message go when the person picks the same agent again and it answers', async () => {
    const session = chat();
    providerSignIns(session).startOn(AGENT, answer().given);
    session.credentialResolver = async () => ({ executable: 'second' });
    const { desktop } = await serve(session);
    const turn = collectTurn(session, 'hi');

    await desktop.setActiveProvider(AGENT);

    expect(said(await turn)).toEqual(['hello from second']);
  });
});

describe('the check of all providers while the chat waits for its own agent', () => {
  it('asks the others only, and does not call the agent ready', async () => {
    const session = chat();
    const asked: string[] = [];
    session.credentialResolver = async (name) => {
      asked.push(name);
      return {};
    };
    providerSignIns(session).startOn(AGENT, answer().given);
    const { server, desktop } = await serve(session);

    await server.checkProviders();

    expect(asked).toEqual(['keyed']);
    await vi.waitFor(() => expect(desktop.getInfo().readyProviders).toEqual(['keyed']));
    expect(requirementMet(session)).toBe(false);
  });

  it('asks an agent that was signed out as well, so signing in is noticed without a message', async () => {
    const session = chat();
    const claude = answer();
    providerSignIns(session).startOn(AGENT, claude.given);
    claude.refused('Claude is not signed in.');
    session.credentialResolver = async () => ({});
    const { desktop } = await serve(session);

    await desktop.providerAdmin.refreshReady();

    expect(desktop.getInfo().readyProviders).toEqual([AGENT, 'keyed']);
    expect(said(await collectTurn(session, 'hi'))).toEqual(['hello from claude']);
  });
});
