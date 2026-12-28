/**
 * The session a terminal starts for itself: ready as soon as the provider it
 * runs on is. Real session, activation and socket; the sign-in check of the
 * other provider, the vendor's side of the boundary, never answers here.
 */
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Session, silentLogger } from '@moxxy/core';
import { isRunnerUp, platformSocket } from '@moxxy/runner';
import { definePlugin, defineProvider } from '@moxxy/sdk';
import { removeDir } from '@moxxy/vitest-preset/fs';
import { activateProvider } from '../setup/activate-provider.js';
import type { SetupOptions, SetupResult } from '../setup.js';
import { hasWorkingProvider, startOwnSession, type OwnSession } from './own-session.js';

let dir: string;
let own: OwnSession | null;
let asked: string[];
let booted: Session[];
let configured: string;

/** What a boot does with providers, on a session that has two of them. */
async function boot(opts: SetupOptions): Promise<SetupResult> {
  const session = new Session({ cwd: dir, logger: silentLogger });
  booted.push(session);
  const provider = (name: string, resolveCredentials: () => Promise<Record<string, unknown>>) =>
    defineProvider({
      name,
      models: [],
      createClient: () => ({ name, models: [], stream: async function* () {}, countTokens: async () => 0 }),
      resolveCredentials: async () => {
        asked.push(name);
        return resolveCredentials();
      },
    });
  session.pluginHost.registerStatic(
    definePlugin({
      name: '@test/providers',
      providers: [
        provider('chosen', async () => ({})),
        provider('signed-out', async () => {
          throw new Error('signed out');
        }),
        provider('slow-agent', () => new Promise(() => undefined)),
      ],
    }),
  );
  await activateProvider({
    session,
    config: { plugins: { provider: { default: configured } } },
    vault: { get: async () => null, set: async () => undefined } as never,
    providerConfig: {},
    skipKeyPrompt: true,
    tolerateNoProvider: opts.tolerateNoProvider,
    deferReadiness: opts.deferProviderReadiness,
    progress: () => undefined,
    logger: silentLogger,
  });
  return { session } as SetupResult;
}

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'own-session-'));
  vi.stubEnv('MOXXY_HOME', dir);
  vi.stubEnv('MOXXY_RUNNER_SOCKET', platformSocket(`own-session-${path.basename(dir)}`, path.join(dir, 'r.sock')));
  own = null;
  asked = [];
  booted = [];
  configured = 'chosen';
});

afterEach(async () => {
  await own?.runnerServer?.close();
  for (const session of booted) await session.close();
  vi.unstubAllEnvs();
  await removeDir(dir);
});

describe('startOwnSession', () => {
  it('is ready while another provider has not answered, and other clients can attach', async () => {
    own = await startOwnSession({ cwd: dir }, { standalone: false }, boot);

    expect(own.result.session.getInfo()).toMatchObject({ activeProvider: 'chosen', readyProviders: ['chosen'] });
    expect(await isRunnerUp()).toBe(true);
    // Asked about the others all the same, after it was ready.
    await vi.waitFor(() => expect(asked).toEqual(['chosen', 'signed-out', 'slow-agent']));
  });

  it('opens no socket on its own, and still asks about the others', async () => {
    own = await startOwnSession({ cwd: dir }, { standalone: true }, boot);

    expect(own.runnerServer).toBeNull();
    expect(await isRunnerUp()).toBe(false);
    await vi.waitFor(() => expect(asked).toEqual(['chosen', 'signed-out', 'slow-agent']));
  });

  it('runs without sharing when another process took the socket first', async () => {
    own = await startOwnSession({ cwd: dir }, { standalone: false }, boot);
    await vi.waitFor(() => expect(asked).toHaveLength(3));
    asked = [];

    const second = await startOwnSession({ cwd: dir }, { standalone: false }, boot);

    expect(second.runnerServer).toBeNull();
    await vi.waitFor(() => expect(asked).toEqual(['chosen', 'signed-out', 'slow-agent']));
  });
});

describe('hasWorkingProvider', () => {
  it('answers from the configured provider alone and closes its session', async () => {
    expect(await hasWorkingProvider({ cwd: dir }, boot)).toBe(true);

    expect(asked).toEqual(['chosen']);
  });

  it('says no when the configured provider is signed out', async () => {
    configured = 'signed-out';

    expect(await hasWorkingProvider({ cwd: dir }, boot)).toBe(false);
    expect(asked).toEqual(['signed-out']);
  });
});
