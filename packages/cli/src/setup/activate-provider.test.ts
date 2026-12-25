import { afterEach, describe, expect, it, vi } from 'vitest';
import { Session, silentLogger } from '@moxxy/core';
import {
  definePlugin,
  defineProvider,
  type ProviderDef,
} from '@moxxy/sdk';
import { activateProvider } from './activate-provider.js';

function testProvider(name = 'test-provider'): ProviderDef {
  return defineProvider({
    name,
    models: [],
    createClient: () => ({
      name,
      models: [],
      stream: async function* () {},
      countTokens: async () => 0,
    }),
  });
}

function makeSession(providers: ProviderDef[]): Session {
  const session = new Session({ cwd: '/tmp', logger: silentLogger });
  session.pluginHost.registerStatic(
    definePlugin({ name: '@test/providers', providers }),
  );
  return session;
}

const vault = {
  get: async () => null,
  set: async () => undefined,
} as never;

const baseArgs = {
  vault,
  skipKeyPrompt: true,
  progress: () => undefined,
  logger: silentLogger,
};

describe('activateProvider', () => {
  it('marks provider auth as ready after credentials resolve and provider activates', async () => {
    const session = makeSession([testProvider()]);

    const result = await activateProvider({
      ...baseArgs,
      session,
      config: { plugins: { provider: { default: 'test-provider' } } },
      providerConfig: { apiKey: 'sk-test' },
    });

    expect(
      session.requirements.check([
        { kind: 'runtime', name: 'auth:provider:test-provider', state: 'ready' },
      ]),
    ).toEqual({ ready: true, issues: [] });
    expect(result.retiredReplaced).toBe(false);
  });

  it('carries the session workspace through production activation', async () => {
    const createClient = vi.fn(() => ({
      name: 'custom', models: [], stream: async function* () {}, countTokens: async () => 0,
    }));
    const resolveCredentials = vi.fn(async ({ providerConfig, host }) => ({
      ...providerConfig, credential: 'ready', cwd: host.cwd,
    }));
    const custom = defineProvider({ name: 'custom', models: [], createClient, resolveCredentials });
    const session = makeSession([custom]);
    expect(session.cwd).not.toBe(process.cwd());

    const result = await activateProvider({
      ...baseArgs,
      session,
      config: { plugins: { provider: { default: 'custom', items: { custom: { config: { option: true } } } } } },
      providerConfig: {},
    });
    const expected = { option: true, credential: 'ready', cwd: session.cwd };
    expect(result.activated?.name).toBe('custom');
    expect(resolveCredentials).toHaveBeenCalledWith(expect.objectContaining({
      providerConfig: { option: true }, host: { cwd: session.cwd },
    }));
    expect(createClient).toHaveBeenCalledWith(expected);
  });
});

describe('activateProvider and the providers a session does not start on', () => {
  function withOthers() {
    const asked: string[] = [];
    const provider = (name: string, signedIn: boolean) => defineProvider({
      ...testProvider(name),
      resolveCredentials: async ({ providerConfig }) => {
        asked.push(name);
        if (!signedIn) throw new Error('signed out');
        return { ...providerConfig };
      },
    });
    const session = makeSession([provider('chosen', true), provider('signed-in', true), provider('signed-out', false)]);
    const activate = (deferReadiness?: boolean) => activateProvider({
      ...baseArgs,
      session,
      config: { plugins: { provider: { default: 'chosen' } } },
      providerConfig: {},
      ...(deferReadiness === undefined ? {} : { deferReadiness }),
    });
    return { session, asked, activate };
  }

  it('asks each of them once and reports the signed-in ones', async () => {
    const { session, asked, activate } = withOthers();

    await activate();

    expect(asked).toEqual(['chosen', 'signed-in', 'signed-out']);
    expect([...(session.readyProviders ?? [])]).toEqual(['chosen', 'signed-in']);
  });

  it('asks none of them when the caller checks them later, and keeps the active one ready', async () => {
    const { session, asked, activate } = withOthers();

    const { activated } = await activate(true);

    expect(activated?.name).toBe('chosen');
    expect(asked).toEqual(['chosen']);
    // Not checked yet: the session reports the active provider alone, whichever it is by then.
    expect(session.readyProviders).toBeUndefined();
    expect(session.getInfo().readyProviders).toEqual(['chosen']);
    expect(await session.credentialResolver?.('signed-in')).toEqual({});
  });
});

describe('activateProvider on an agent that does not say whether it is signed in', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  function withAgent(signIn: () => Promise<Record<string, unknown>>) {
    vi.useFakeTimers();
    const session = makeSession([
      defineProvider({ ...testProvider('claude-code'), agentName: 'Claude', resolveCredentials: signIn }),
      testProvider('fallback'),
    ]);
    let done = false;
    const activate = (deferReadiness: boolean) => {
      const activation = activateProvider({
        ...baseArgs,
        session,
        config: {
          plugins: { provider: { default: 'claude-code', fallbacks: ['fallback'], items: { fallback: { config: { apiKey: 'sk-test' } } } } },
        },
        providerConfig: {},
        deferReadiness,
      });
      void activation.then(() => (done = true));
      return activation;
    };
    return { session, activate, isDone: () => done };
  }

  it('starts on it after 10 seconds, and not on a fallback the person did not pick', async () => {
    const { session, activate, isDone } = withAgent(() => new Promise(() => undefined));

    const activation = activate(true);
    await vi.advanceTimersByTimeAsync(9_900);
    expect(isDone()).toBe(false);
    await vi.advanceTimersByTimeAsync(200);

    expect((await activation).activated?.name).toBe('claude-code');
    expect(session.providers.getActiveName()).toBe('claude-code');
    expect(session.getInfo().readyProviders).toEqual([]);
    expect(
      session.requirements.check([{ kind: 'runtime', name: 'auth:provider:claude-code', state: 'ready' }]).ready,
    ).toBe(false);
  });

  it('takes the fallback, as before, when the agent says in time that it is signed out', async () => {
    const { session, activate } = withAgent(async () => {
      throw new Error('signed out');
    });

    await activate(true);

    expect(session.providers.getActiveName()).toBe('fallback');
  });

  it('waits for the answer when the start is for one request, which needs the agent anyway', async () => {
    let signedIn = (_config: Record<string, unknown>): void => undefined;
    const { session, activate, isDone } = withAgent(() => new Promise((resolve) => (signedIn = resolve)));

    const activation = activate(false);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(isDone()).toBe(false);
    signedIn({});
    await activation;

    expect(session.getInfo().readyProviders).toContain('claude-code');
  });
});

describe('activateProvider after ChatGPT sign-in was removed', () => {
  it('moves a configured ChatGPT sign-in to the Codex agent and says why', async () => {
    const codexAgent = defineProvider({
      ...testProvider('codex-agent'),
      resolveCredentials: async ({ providerConfig }) => ({ ...providerConfig, executable: 'codex' }),
    });
    const session = makeSession([codexAgent]);
    const warn = vi.fn();

    const result = await activateProvider({
      ...baseArgs,
      logger: { ...silentLogger, warn },
      session,
      config: { plugins: { provider: { default: 'openai-codex' } } },
      providerConfig: {},
    });

    expect(result.activated?.name).toBe('codex-agent');
    expect(result.retiredReplaced).toBe(true);
    expect(warn).toHaveBeenCalledWith(
      expect.stringMatching(/ChatGPT sign-in was removed.*ChatGPT — Codex agent/),
      expect.anything(),
    );
  });

  it('explains the removal, and asks for another provider, when the Codex agent cannot start', async () => {
    const codexAgent = defineProvider({
      name: 'codex-agent',
      models: [],
      createClient: () => { throw new Error('unused'); },
      resolveCredentials: async () => { throw new Error('Codex is not installed.'); },
    });
    const session = makeSession([codexAgent]);
    const progress = vi.fn();

    await activateProvider({
      ...baseArgs,
      progress,
      tolerateNoProvider: true,
      session,
      config: { plugins: { provider: { default: 'openai-codex' } } },
      providerConfig: {},
    });

    expect(session.providers.getActiveName()).toBeNull();
    expect(progress).toHaveBeenCalledWith(expect.objectContaining({
      kind: 'provider-failed',
      error: expect.stringMatching(/ChatGPT sign-in was removed.*choose another provider/),
    }));
    // The removal is explained once, and the real reason the Codex agent did
    // not start stays visible.
    const failed = progress.mock.calls.map(([event]) => event).find((event) => event.kind === 'provider-failed');
    expect(failed.error.match(/ChatGPT sign-in was removed/g)).toHaveLength(1);
    expect(failed.error).toContain('(Codex is not installed.)');
  });
});


it('does not carry retired backend options into the Codex agent', async () => {
  const received: unknown[] = [];
  const session = makeSession([defineProvider({
    ...testProvider('codex-agent'),
    resolveCredentials: async ({ providerConfig }) => { received.push(providerConfig); return providerConfig; },
  })]);
  await activateProvider({ ...baseArgs, session, config: { plugins: { provider: { default: 'openai-codex', items: { 'codex-agent': { config: { executable: 'codex' } } } } } }, providerConfig: { baseURL: 'https://chatgpt.com/backend-api', model: 'private-model' } });
  expect(received[0]).toEqual({ executable: 'codex' });
});
