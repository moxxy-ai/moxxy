/**
 * The runner answers on its socket before it has checked every provider's
 * sign-in. Real sessions, servers and sockets; only the sign-in itself, the
 * vendor's side of the boundary, is stood in by a check the test releases.
 */
import { mkdtemp, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setCategoryDefault } from '@moxxy/config';
import { Session, autoAllowResolver, silentLogger } from '@moxxy/core';
import { definePlugin, defineProvider } from '@moxxy/sdk';
import { FakeProvider, textReply } from '@moxxy/testing';
import { removeDir } from '@moxxy/vitest-preset/fs';
import { platformSocket } from './socket-path.js';
import { SIGN_IN_CHECK_LIMIT_MS, providerSignIns, refreshProviderReadiness } from './provider-readiness.js';
import { startRunnerServer, type RunnerServer } from './server.js';
import { connectRemoteSession, type RemoteSession } from './remote-session.js';

const closers: Array<() => Promise<void>> = [];
let home: string;

beforeEach(async () => {
  home = await mkdtemp(path.join(os.tmpdir(), 'moxxy-readiness-'));
  vi.stubEnv('MOXXY_HOME', home);
});

afterEach(async () => {
  vi.useRealTimers();
  for (const close of closers.splice(0).reverse()) await close();
  vi.unstubAllEnvs();
  await removeDir(home);
});

/** A sign-in check that answers only when the test says so. */
function heldCheck(): { readonly started: Promise<void>; readonly release: () => void; readonly wait: () => Promise<void> } {
  let markStarted = (): void => undefined;
  let release = (): void => undefined;
  const started = new Promise<void>((resolve) => (markStarted = resolve));
  const released = new Promise<void>((resolve) => (release = resolve));
  return {
    started,
    release: () => release(),
    wait: () => {
      markStarted();
      return released;
    },
  };
}

/** A check that never answers, like a vendor's command that hangs. */
function hang(): Promise<never> {
  return new Promise(() => undefined);
}

function sessionWith(names: ReadonlyArray<string>, active: string, agents: ReadonlyArray<string> = []): Session {
  const session = new Session({ cwd: process.cwd(), logger: silentLogger, permissionResolver: autoAllowResolver });
  closers.push(() => session.close());
  const client = new FakeProvider({ script: [textReply('hi')] });
  session.pluginHost.registerStatic(
    definePlugin({
      name: '@test/providers',
      providers: names.map((name) =>
        defineProvider({
          name,
          models: [...client.models],
          createClient: () => client,
          ...(agents.includes(name) ? { agentName: name } : {}),
        }),
      ),
    }),
  );
  session.providers.setActive(active);
  return session;
}

async function serve(
  session: Session,
  opts: { readonly signInCheckLimitMs?: number } = {},
): Promise<{ readonly server: RunnerServer; readonly socketPath: string }> {
  const name = `moxxy-readiness-${Math.random().toString(36).slice(2, 10)}`;
  const socketPath = platformSocket(name, path.join(os.tmpdir(), `${name}.sock`));
  const server = await startRunnerServer(session, { socketPath, ...opts });
  closers.push(() => server.close());
  return { server, socketPath };
}

async function attach(socketPath: string, role: string): Promise<RemoteSession> {
  const remote = await connectRemoteSession({ socketPath, role });
  closers.push(() => remote.close());
  return remote;
}

async function waitFor(predicate: () => boolean): Promise<void> {
  const deadline = Date.now() + 2_000;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('waitFor: condition not met in time');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

/** What a wait gave, or a failure when a check that hangs still holds it. */
async function released<T>(waiting: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const held = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('still held up by the sign-in check')), 1_000);
  });
  try {
    return await Promise.race([waiting, held]);
  } finally {
    clearTimeout(timer);
  }
}

/** Lets everything that waits for an answer just given run. */
async function settle(): Promise<void> {
  await new Promise((resolve) => setImmediate(resolve));
}

function requirementMet(session: Session, name: string): boolean {
  return session.requirements.check([{ kind: 'runtime', name: `auth:provider:${name}`, state: 'ready' }]).ready;
}

describe('RunnerServer.checkProviders', () => {
  it('lets the desktop in at once and pushes the other sign-ins when they are known', async () => {
    const session = sessionWith(['active', 'other'], 'active');
    const check = heldCheck();
    session.credentialResolver = async () => {
      await check.wait();
      return {};
    };
    const { server, socketPath } = await serve(session);

    const checked = server.checkProviders();
    await check.started;
    const desktop = await attach(socketPath, 'desktop');
    expect(desktop.getInfo().readyProviders).toEqual(['active']);

    check.release();
    await checked;
    await waitFor(() => desktop.getInfo().readyProviders.includes('other'));
  });

  it('answers any other client only once every sign-in is known, so a bot never takes "not checked" for "not connected"', async () => {
    const session = sessionWith(['active', 'other'], 'active');
    const check = heldCheck();
    session.credentialResolver = async () => {
      await check.wait();
      return {};
    };
    const { server, socketPath } = await serve(session);

    const checked = server.checkProviders();
    await check.started;
    let attached = false;
    const attaching = attach(socketPath, 'telegram').then((remote) => {
      attached = true;
      return remote;
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(attached).toBe(false);

    check.release();
    await checked;
    expect((await attaching).getInfo().readyProviders).toEqual(['active', 'other']);
  });

  it('asks one provider at a time, as each agent starts its CLI to answer', async () => {
    const session = sessionWith(['active', 'first', 'second'], 'active');
    const first = heldCheck();
    const asked: string[] = [];
    session.credentialResolver = async (name) => {
      asked.push(name);
      if (name === 'first') await first.wait();
      return {};
    };

    const checked = refreshProviderReadiness(session);
    await settle();
    expect(asked).toEqual(['first']);

    first.release();
    await checked;
    expect(asked).toEqual(['first', 'second']);
  });

  it('keeps a key saved while the first check still runs', async () => {
    const session = sessionWith(['active', 'keyed', 'slow'], 'active');
    const check = heldCheck();
    let keySaved = false;
    session.credentialResolver = async (name) => {
      if (name === 'keyed') {
        if (!keySaved) throw new Error('no key');
        return { apiKey: 'sk-test' };
      }
      await check.wait();
      return {};
    };
    const { server, socketPath } = await serve(session);

    const checked = server.checkProviders();
    // `keyed` was already asked, and refused; the check now waits on `slow`.
    await check.started;
    const desktop = await attach(socketPath, 'desktop');
    keySaved = true;
    const refreshed = desktop.providerAdmin.refreshReady();
    check.release();
    await Promise.all([checked, refreshed]);

    expect([...(session.readyProviders ?? [])]).toEqual(['active', 'keyed', 'slow']);
  });

  it('counts a provider registered after the session was set up, as the ones a person adds are', async () => {
    const session = sessionWith(['active'], 'active');
    session.credentialResolver = async () => ({});
    const { server, socketPath } = await serve(session);
    const client = new FakeProvider({ script: [textReply('hi')] });
    session.providers.register(defineProvider({ name: 'my-own', models: [...client.models], createClient: () => client }));

    await server.checkProviders();

    expect((await attach(socketPath, 'desktop')).getInfo().readyProviders).toEqual(['active', 'my-own']);
  });

  it('tells clients once of providers that answer together', async () => {
    const session = sessionWith(['active', 'a', 'b', 'c'], 'active');
    session.credentialResolver = async () => ({});
    const { server, socketPath } = await serve(session);
    const desktop = await attach(socketPath, 'desktop');
    const pushed: string[][] = [];
    desktop.onInfoChanged((info) => pushed.push([...info.readyProviders]));

    await server.checkProviders();
    await waitFor(() => pushed.length > 0);
    await settle();

    expect(pushed).toEqual([['active', 'a', 'b', 'c']]);
  });

  it('has told of what changed when the round is over, as Settings reads it right after', async () => {
    const session = sessionWith(['active', 'keyed'], 'active');
    session.credentialResolver = async () => ({});
    const told = vi.fn();
    providerSignIns(session).onChange(told);

    await refreshProviderReadiness(session);

    expect(told).toHaveBeenCalledTimes(1);
  });

  it('tells clients only when an answer changes something', async () => {
    const session = sessionWith(['active', 'agent', 'signed-out'], 'active');
    let signedIn = true;
    session.credentialResolver = async (name) => {
      if (name === 'signed-out' || !signedIn) throw new Error('signed out');
      return {};
    };
    const { server, socketPath } = await serve(session);
    await server.checkProviders();
    const desktop = await attach(socketPath, 'desktop');
    const told = vi.fn();
    desktop.onInfoChanged(told);

    // The second reply comes after anything the first round sent.
    await desktop.providerAdmin.refreshReady();
    await desktop.providerAdmin.refreshReady();
    expect(told).not.toHaveBeenCalled();

    signedIn = false;
    await desktop.providerAdmin.refreshReady();
    expect(desktop.getInfo().readyProviders).toEqual(['active']);
    expect(told).toHaveBeenCalledTimes(1);
  });

  it('tells plugins that require a sign-in which ones are there', async () => {
    const session = sessionWith(['active', 'signed-in', 'signed-out'], 'active');
    session.requirements.setRuntime('auth:provider:signed-out', 'ready');
    session.credentialResolver = async (name) => {
      if (name === 'signed-out') throw new Error('signed out');
      return {};
    };
    const { server } = await serve(session);

    await server.checkProviders();

    expect(['active', 'signed-in', 'signed-out'].map((name) => requirementMet(session, name))).toEqual([true, true, false]);
  });
});

describe('a sign-in check that does not answer in time', () => {
  const limited = { signInCheckLimitMs: 50 };

  it.each(['tui', 'telegram'])('lets a %s client in at the limit, with what the others answered', async (role) => {
    const session = sessionWith(['active', 'hung', 'quick'], 'active');
    session.credentialResolver = async (name) => (name === 'hung' ? hang() : {});
    const { server, socketPath } = await serve(session, limited);

    void server.checkProviders();
    const client = await released(attach(socketPath, role));

    expect(client.getInfo().readyProviders).toEqual(['active', 'quick']);
  });

  it('tells clients at once of a provider that only needs a key, whatever an agent does', async () => {
    const session = sessionWith(['active', 'agent', 'keyed'], 'active', ['agent']);
    session.credentialResolver = async (name) => (name === 'agent' ? hang() : {});
    const { server, socketPath } = await serve(session);
    const desktop = await attach(socketPath, 'desktop');

    void server.checkProviders();

    await waitFor(() => desktop.getInfo().readyProviders.includes('keyed'));
  });

  it('tells clients of another agent when it answers, long before the limit', async () => {
    const session = sessionWith(['active', 'hung', 'quick'], 'active', ['hung', 'quick']);
    const quick = heldCheck();
    session.credentialResolver = async (name) => {
      if (name === 'hung') return hang();
      await quick.wait();
      return {};
    };
    const { server, socketPath } = await serve(session, { signInCheckLimitMs: 3_000 });
    void server.checkProviders();
    const desktop = await attach(socketPath, 'desktop');
    expect(desktop.getInfo().readyProviders).toEqual(['active']);

    quick.release();

    await waitFor(() => desktop.getInfo().readyProviders.includes('quick'));
  });

  it('gives a saved key back at the limit, and the key counts', async () => {
    const session = sessionWith(['active', 'hung', 'keyed'], 'active');
    let keySaved = false;
    session.credentialResolver = async (name) => {
      if (name === 'hung') return hang();
      if (!keySaved) throw new Error('no key');
      return { apiKey: 'sk-test' };
    };
    const { server, socketPath } = await serve(session, limited);
    void server.checkProviders();
    const desktop = await attach(socketPath, 'desktop');

    keySaved = true;
    await released(desktop.providerAdmin.refreshReady());

    expect(desktop.getInfo().readyProviders).toEqual(['active', 'keyed']);
  });

  it('refuses to switch to that provider at the limit, says why, and still switches to another one', async () => {
    const session = sessionWith(['active', 'quick'], 'active');
    const client = new FakeProvider({ script: [textReply('hi')] });
    session.providers.register(
      defineProvider({ name: 'claude-code', agentName: 'Claude Code', models: [...client.models], createClient: () => client }),
    );
    session.credentialResolver = async (name) => (name === 'claude-code' ? hang() : {});
    const { socketPath } = await serve(session, limited);
    const desktop = await attach(socketPath, 'desktop');

    await expect(released(desktop.setActiveProvider('claude-code'))).rejects.toThrow(
      'Claude Code has not said yet whether it is signed in. Try again in a moment.',
    );
    expect(session.providers.getActiveName()).toBe('active');

    await released(desktop.setActiveProvider('quick'));
    expect(session.providers.getActiveName()).toBe('quick');
  });

  it('leaves the choice to the last switch asked for, also when an earlier one is answered after it', async () => {
    const session = sessionWith(['active', 'slow', 'quick'], 'active');
    const check = heldCheck();
    session.credentialResolver = async (name) => {
      if (name === 'slow') await check.wait();
      return {};
    };
    const { socketPath } = await serve(session);
    const desktop = await attach(socketPath, 'desktop');
    const earlier = desktop.setActiveProvider('slow');
    const refused = expect(released(earlier)).rejects.toThrow('Another provider was picked meanwhile.');
    await released(desktop.setActiveProvider('quick'));

    check.release();

    await refused;
    expect(session.providers.getActiveName()).toBe('quick');
  });

  it('writes nothing about it: the saved default stays, and so does every other setting', async () => {
    await setCategoryDefault('provider', 'hung');
    const config = path.join(home, 'config.yaml');
    const before = await readFile(config, 'utf8');
    const session = sessionWith(['active', 'hung'], 'active');
    session.credentialResolver = hang;
    const { server, socketPath } = await serve(session, limited);

    await released(server.checkProviders());
    const desktop = await attach(socketPath, 'desktop');
    await released(desktop.providerAdmin.refreshReady());
    await expect(released(desktop.setActiveProvider('hung'))).rejects.toThrow(/has not said yet/);

    expect(await readFile(config, 'utf8')).toBe(before);
    expect(session.providers.isEnabled('hung')).toBe(true);
    expect(session.providers.getActiveName()).toBe('active');
  });

  it('keeps a provider that was signed in, as no answer is not "signed out"', async () => {
    const session = sessionWith(['active', 'agent'], 'active');
    session.credentialResolver = async () => ({});
    const { server } = await serve(session, limited);
    await server.checkProviders();

    session.credentialResolver = hang;
    await released(server.checkProviders());

    expect(session.getInfo().readyProviders).toEqual(['active', 'agent']);
    expect(requirementMet(session, 'agent')).toBe(true);
  });

  it('adds the provider when it answers after all, and tells every client', async () => {
    const session = sessionWith(['active', 'late', 'quick'], 'active');
    const check = heldCheck();
    session.credentialResolver = async (name) => {
      if (name === 'late') await check.wait();
      return {};
    };
    const { server, socketPath } = await serve(session, limited);
    await released(server.checkProviders());
    const bot = await attach(socketPath, 'telegram');
    expect(bot.getInfo().readyProviders).toEqual(['active', 'quick']);
    expect(requirementMet(session, 'late')).toBe(false);

    check.release();

    await waitFor(() => bot.getInfo().readyProviders.includes('late'));
    expect(bot.getInfo().readyProviders).toEqual(['active', 'late', 'quick']);
    expect(requirementMet(session, 'late')).toBe(true);
  });

  it('tells the clients of a runner that was opened only after the limit', async () => {
    const session = sessionWith(['active', 'late'], 'active');
    const check = heldCheck();
    session.credentialResolver = async () => {
      await check.wait();
      return {};
    };
    await released(refreshProviderReadiness(session, limited.signInCheckLimitMs));
    const { socketPath } = await serve(session, limited);
    const client = await attach(socketPath, 'tui');

    check.release();

    await waitFor(() => client.getInfo().readyProviders.includes('late'));
  });

  it('ignores a late "signed out" once a newer check found the provider signed in', async () => {
    const session = sessionWith(['active', 'agent'], 'active');
    const first = heldCheck();
    let asked = 0;
    session.credentialResolver = async () => {
      asked += 1;
      if (asked > 1) return {};
      await first.wait();
      throw new Error('signed out');
    };
    const { server, socketPath } = await serve(session, limited);
    await released(server.checkProviders());
    const desktop = await attach(socketPath, 'desktop');
    await released(desktop.setActiveProvider('agent'));
    await released(desktop.setActiveProvider('active'));

    first.release();
    await settle();

    expect(session.getInfo().readyProviders).toEqual(['active', 'agent']);
    expect(requirementMet(session, 'agent')).toBe(true);
  });

  it('ignores a late "signed out" about a provider connected meanwhile', async () => {
    const session = sessionWith(['active', 'agent'], 'active');
    const check = heldCheck();
    session.credentialResolver = async () => {
      await check.wait();
      throw new Error('signed out');
    };
    await released(refreshProviderReadiness(session, limited.signInCheckLimitMs));

    providerSignIns(session).markReady('agent');
    check.release();
    await settle();

    expect(session.getInfo().readyProviders).toEqual(['active', 'agent']);
    expect(requirementMet(session, 'agent')).toBe(true);
  });

  it('ignores a late "signed in" once a newer check found the provider signed out', async () => {
    const session = sessionWith(['active', 'agent'], 'active');
    const ofRound = heldCheck();
    const ofSwitch = heldCheck();
    let asked = 0;
    session.credentialResolver = async () => {
      asked += 1;
      if (asked === 2) {
        await ofSwitch.wait();
        return {};
      }
      if (asked === 1) await ofRound.wait();
      throw new Error('signed out');
    };
    const { server, socketPath } = await serve(session, limited);
    await released(server.checkProviders());
    const desktop = await attach(socketPath, 'desktop');
    await expect(released(desktop.setActiveProvider('agent'))).rejects.toThrow(/has not said yet/);
    await released(server.checkProviders());

    ofRound.release();
    await waitFor(() => asked === 3);
    await settle();
    ofSwitch.release();
    await settle();

    expect(session.getInfo().readyProviders).toEqual(['active']);
  });

  it('offers a provider that answers after someone gave up switching to it, and does not switch by itself', async () => {
    const session = sessionWith(['active', 'late'], 'active');
    const check = heldCheck();
    session.credentialResolver = async () => {
      await check.wait();
      return {};
    };
    const { socketPath } = await serve(session, limited);
    const desktop = await attach(socketPath, 'desktop');
    await expect(released(desktop.setActiveProvider('late'))).rejects.toThrow(/has not said yet/);

    check.release();

    await waitFor(() => desktop.getInfo().readyProviders.includes('late'));
    expect(session.providers.getActiveName()).toBe('active');
  });

  it('survives a client that cannot be told, as nobody waits for a late answer', async () => {
    const session = sessionWith(['active', 'late'], 'active');
    const check = heldCheck();
    session.credentialResolver = async () => {
      await check.wait();
      return {};
    };
    await expect(providerSignIns(session).credentials('late', 1)).rejects.toThrow(/has not said yet/);
    const told = vi.fn();
    providerSignIns(session).onChange(() => {
      throw new Error('half torn down');
    });
    providerSignIns(session).onChange(told);

    check.release();

    await waitFor(() => told.mock.calls.length === 1);
  });

  it('starts no second check beside one that hangs, and asks once more when it has answered', async () => {
    const session = sessionWith(['active', 'hung'], 'active');
    const check = heldCheck();
    let asked = 0;
    session.credentialResolver = async () => {
      asked += 1;
      await check.wait();
      return {};
    };
    const { server, socketPath } = await serve(session, limited);
    const desktop = await attach(socketPath, 'desktop');

    await released(server.checkProviders());
    await released(desktop.providerAdmin.refreshReady());
    await released(desktop.providerAdmin.refreshReady());
    expect(asked).toBe(1);

    check.release();
    await waitFor(() => asked === 2);
    await settle();
    expect(asked).toBe(2);
  });

  it('starts no second check beside one a switch left hanging', async () => {
    const session = sessionWith(['active', 'hung'], 'active');
    let asked = 0;
    session.credentialResolver = async () => {
      asked += 1;
      return hang();
    };
    const { server, socketPath } = await serve(session, limited);
    const desktop = await attach(socketPath, 'desktop');
    await expect(released(desktop.setActiveProvider('hung'))).rejects.toThrow(/has not said yet/);

    await released(server.checkProviders());

    expect(asked).toBe(1);
  });

  it('does not wait again for checks that have had their time, also for one asked later in the round', async () => {
    vi.useFakeTimers();
    const session = sessionWith(['active', 'hung', 'hung-too'], 'active');
    session.credentialResolver = hang;
    const first = refreshProviderReadiness(session);
    await vi.advanceTimersByTimeAsync(SIGN_IN_CHECK_LIMIT_MS);
    await first;

    await refreshProviderReadiness(session);

    expect(vi.getTimerCount()).toBe(0);
  }, 2_000);

  it('ends with the session: nothing waits on, asks the next provider, keeps the process alive or takes the answer', async () => {
    vi.useFakeTimers();
    const session = sessionWith(['active', 'late', 'next'], 'active');
    const check = heldCheck();
    const asked: string[] = [];
    session.credentialResolver = async (name) => {
      asked.push(name);
      await check.wait();
      return {};
    };
    const { server } = await serve(session);
    const checked = server.checkProviders();
    await check.started;

    await server.close();
    await session.close();
    await checked;
    expect(vi.getTimerCount()).toBe(0);
    expect(asked).toEqual(['late']);

    vi.useRealTimers();
    check.release();
    await settle();
    expect(session.getInfo().readyProviders).toEqual(['active']);
    expect(requirementMet(session, 'late')).toBe(false);
  }, 2_000);
});
