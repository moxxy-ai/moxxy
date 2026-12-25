/**
 * The runner answers on its socket before it has checked every provider's
 * sign-in. Real sessions, servers and sockets; only the sign-in itself, the
 * vendor's side of the boundary, is stood in by a check the test releases.
 */
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Session, autoAllowResolver, silentLogger } from '@moxxy/core';
import { definePlugin, defineProvider } from '@moxxy/sdk';
import { FakeProvider, textReply } from '@moxxy/testing';
import { platformSocket } from './socket-path.js';
import { startRunnerServer, type RunnerServer } from './server.js';
import { connectRemoteSession, type RemoteSession } from './remote-session.js';

const closers: Array<() => Promise<void>> = [];

afterEach(async () => {
  for (const close of closers.splice(0).reverse()) await close();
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

function sessionWith(names: ReadonlyArray<string>, active: string): Session {
  const session = new Session({ cwd: process.cwd(), logger: silentLogger, permissionResolver: autoAllowResolver });
  const client = new FakeProvider({ script: [textReply('hi')] });
  session.pluginHost.registerStatic(
    definePlugin({
      name: '@test/providers',
      providers: names.map((name) => defineProvider({ name, models: [...client.models], createClient: () => client })),
    }),
  );
  session.providers.setActive(active);
  return session;
}

async function serve(session: Session): Promise<{ readonly server: RunnerServer; readonly socketPath: string }> {
  const name = `moxxy-readiness-${Math.random().toString(36).slice(2, 10)}`;
  const socketPath = platformSocket(name, path.join(os.tmpdir(), `${name}.sock`));
  const server = await startRunnerServer(session, { socketPath });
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

  it('tells plugins that require a sign-in which ones are there', async () => {
    const session = sessionWith(['active', 'signed-in', 'signed-out'], 'active');
    session.requirements.setRuntime('auth:provider:signed-out', 'ready');
    session.credentialResolver = async (name) => {
      if (name === 'signed-out') throw new Error('signed out');
      return {};
    };
    const { server } = await serve(session);

    await server.checkProviders();

    const ready = (name: string): boolean =>
      session.requirements.check([{ kind: 'runtime', name: `auth:provider:${name}`, state: 'ready' }]).ready;
    expect({ active: ready('active'), signedIn: ready('signed-in'), signedOut: ready('signed-out') })
      .toEqual({ active: true, signedIn: true, signedOut: false });
  });
});
