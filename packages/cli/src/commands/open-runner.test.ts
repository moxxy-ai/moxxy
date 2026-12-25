/**
 * `moxxy serve` opens its socket without waiting for the providers a chat does
 * not run on. A real session, activation and socket; the sign-in checks, the
 * vendors' side of the boundary, answer when the test lets them.
 */
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Session, silentLogger } from '@moxxy/core';
import { connectRemoteSession, platformSocket, type RunnerServer } from '@moxxy/runner';
import { definePlugin, defineProvider } from '@moxxy/sdk';
import { removeDir } from '@moxxy/vitest-preset/fs';
import { activateProvider } from '../setup/activate-provider.js';
import { checkAgents, openRunner } from './open-runner.js';

let dir: string;
let session: Session;
let server: RunnerServer | null;
let signIn: () => void;
let order: string[];

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'open-runner-'));
  vi.stubEnv('MOXXY_HOME', dir);
  vi.stubEnv('MOXXY_RUNNER_SOCKET', platformSocket(`open-runner-${path.basename(dir)}`, path.join(dir, 'r.sock')));
  server = null;
  order = [];
  const signedIn = new Promise<void>((resolve) => (signIn = resolve));
  const client = (name: string) => ({ name, models: [], stream: async function* () {}, countTokens: async () => 0 });
  session = new Session({ cwd: dir, logger: silentLogger });
  session.pluginHost.registerStatic(
    definePlugin({
      name: '@test/providers',
      providers: [
        defineProvider({ name: 'chosen', models: [], createClient: () => client('chosen'), resolveCredentials: async () => ({}) }),
        defineProvider({
          name: 'slow-agent',
          models: [],
          createClient: () => client('slow-agent'),
          resolveCredentials: async () => {
            await signedIn;
            order.push('sign-in');
            return {};
          },
          agentCli: {
            check: async () => {
              order.push('version');
              return { state: 'current', command: 'slow', installed: '1.0.0', latest: '1.0.0', minimum: '1.0.0', checkedAt: 1 };
            },
          },
        }),
      ],
    }),
  );
  await activateProvider({
    session,
    config: { plugins: { provider: { default: 'chosen' } } },
    vault: { get: async () => null, set: async () => undefined } as never,
    providerConfig: {},
    skipKeyPrompt: true,
    deferReadiness: true,
    progress: () => undefined,
    logger: silentLogger,
  });
});

afterEach(async () => {
  signIn();
  await server?.close();
  await session.close();
  vi.unstubAllEnvs();
  await removeDir(dir);
});

describe('openRunner', () => {
  it('answers the desktop while the other providers are still being checked', async () => {
    server = await openRunner(session, { channelsInProcess: false });
    const desktop = await connectRemoteSession({ role: 'desktop' });

    expect(desktop.getInfo()).toMatchObject({ activeProvider: 'chosen', readyProviders: ['chosen'] });
    expect(order).toEqual([]);

    signIn();
    await vi.waitFor(() => expect(desktop.getInfo().readyProviders).toEqual(['chosen', 'slow-agent']));
    await desktop.close();
  });

  it("looks at the agents' versions only after the sign-ins, so a slow computer does not do both at once", async () => {
    server = await openRunner(session, { channelsInProcess: false });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(order).toEqual([]);

    signIn();

    await vi.waitFor(() => expect(order).toEqual(['sign-in', 'version']));
  });

  it('knows every sign-in before channels start inside the runner', async () => {
    let open = false;
    const opening = openRunner(session, { channelsInProcess: true }).then((opened) => {
      open = true;
      server = opened;
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(open).toBe(false);

    signIn();
    await opening;

    expect([...(session.readyProviders ?? [])]).toEqual(['chosen', 'slow-agent']);
  });
});

describe('checkAgents, for a session nobody can attach to', () => {
  it('learns the other sign-ins and then the versions, without holding the caller', async () => {
    const checked = checkAgents(session);
    expect(session.getInfo().readyProviders).toEqual(['chosen']);

    signIn();
    await checked;

    expect([...(session.readyProviders ?? [])]).toEqual(['chosen', 'slow-agent']);
    await vi.waitFor(() => expect(order).toEqual(['sign-in', 'version']));
  });

  it('looks at the versions even when a sign-in is never known, once the limit is up', async () => {
    vi.useFakeTimers();
    const checked = checkAgents(session);
    await vi.advanceTimersByTimeAsync(30_000);
    vi.useRealTimers();
    await checked;

    await vi.waitFor(() => expect(order).toEqual(['version']));
  }, 2_000);

  it('leaves a session alone that was closed meanwhile, as when the terminal switches to another one', async () => {
    const checked = checkAgents(session);
    await session.close('switch');

    signIn();
    await checked;
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(order).toEqual(['sign-in']);
  });
});
