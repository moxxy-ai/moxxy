import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Session, autoAllowResolver, silentLogger } from '@moxxy/core';
import { FakeProvider } from '@moxxy/testing';
import { defineProvider, definePlugin } from '@moxxy/sdk';
import { VaultStore, createStaticKeySource, deriveKey, generateSalt } from '@moxxy/plugin-vault';
import { modelSuggestions, resolveChannelModel, runModelCommand, savedChannelModel } from './channel-model.js';
import { removeDir } from '@moxxy/vitest-preset/fs';

const MODEL_KEY = 'test_bot_model';

let tmp: string;
let vault: VaultStore;
let session: Session;

function providerDef(name: string, modelIds: ReadonlyArray<string>) {
  const models = modelIds.map((id) => ({
    id,
    contextWindow: 100_000,
    maxOutputTokens: 4_000,
    supportsTools: true,
    supportsStreaming: true,
  }));
  const instance = new FakeProvider({ name, models });
  return defineProvider({ name, models, createClient: () => instance });
}

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'mox-channel-model-'));
  vault = new VaultStore({
    filePath: path.join(tmp, 'vault.json'),
    keySource: createStaticKeySource(deriveKey('test', generateSalt())),
  });
  session = new Session({ cwd: tmp, logger: silentLogger, permissionResolver: autoAllowResolver });
  session.pluginHost.registerStatic(
    definePlugin({
      name: 'channel-model-test',
      providers: [providerDef('alpha', ['a-small', 'a-large']), providerDef('beta', ['b-fast'])],
    }),
  );
  session.providers.setActive('alpha');
  session.readyProviders = new Set(['alpha', 'beta']);
  session.credentialResolver = async () => ({});
});

afterEach(async () => {
  await removeDir(tmp);
});

const deps = () => ({ session, vault, vaultKey: MODEL_KEY });

describe('/model', () => {
  it('without an argument says the bot runs the default model and lists the choices', async () => {
    session.readyProviders = new Set(['alpha']);

    const reply = await runModelCommand('', deps());

    expect(reply).toMatch(/default/i);
    expect(reply).toContain('alpha::a-small');
    expect(reply).toContain('beta::b-fast (not connected)');
    expect(reply).toMatch(/\/model <name>/);
  });

  it('marks the channel model as current when one is saved', async () => {
    await vault.set(MODEL_KEY, 'beta::b-fast');

    const reply = await runModelCommand('', deps());

    expect(reply).toMatch(/beta::b-fast/);
    expect(reply).toMatch(/• beta::b-fast/);
  });

  it('switches to provider::model, activates the provider and saves it for this channel only', async () => {
    const reply = await runModelCommand('beta::b-fast', deps());

    expect(reply).toMatch(/✓.*beta::b-fast/);
    expect(await vault.get(MODEL_KEY)).toBe('beta::b-fast');
    expect(session.providers.getActiveName()).toBe('beta');
  });

  it('switches by a bare model id', async () => {
    await runModelCommand('a-large', deps());
    expect(await vault.get(MODEL_KEY)).toBe('alpha::a-large');
  });

  it('"default" forgets the channel model', async () => {
    await vault.set(MODEL_KEY, 'beta::b-fast');

    const reply = await runModelCommand('default', deps());

    expect(reply).toMatch(/default/i);
    expect(await vault.get(MODEL_KEY)).toBeNull();
  });

  it('refuses a provider that is not connected and keeps the saved model', async () => {
    session.readyProviders = new Set(['alpha']);

    const reply = await runModelCommand('beta::b-fast', deps());

    expect(reply).toMatch(/isn't connected/);
    expect(await vault.get(MODEL_KEY)).toBeNull();
    expect(session.providers.getActiveName()).toBe('alpha');
  });

  it('asks to be more specific when several models match', async () => {
    const reply = await runModelCommand('a-', deps());

    expect(reply).toMatch(/more specific/i);
    expect(reply).toContain('alpha::a-small');
    expect(reply).toContain('alpha::a-large');
    expect(await vault.get(MODEL_KEY)).toBeNull();
  });

  it('says so when nothing matches', async () => {
    expect(await runModelCommand('zzz', deps())).toMatch(/no model matches "zzz"/);
  });
});

describe('resolveChannelModel (before every turn)', () => {
  it('uses the default model when the channel has none saved', async () => {
    expect(await resolveChannelModel(deps())).toEqual({});
  });

  it('applies the saved channel model — also one changed from the desktop while the bot runs', async () => {
    await vault.set(MODEL_KEY, 'beta::b-fast');

    expect(await resolveChannelModel(deps())).toEqual({ model: 'b-fast' });
    expect(session.providers.getActiveName()).toBe('beta');
  });

  it('falls back to the default with a warning when the saved provider is not connected', async () => {
    session.readyProviders = new Set(['alpha']);
    await vault.set(MODEL_KEY, 'beta::b-fast');

    const out = await resolveChannelModel(deps());

    expect(out.model).toBeUndefined();
    expect(out.warning).toMatch(/beta::b-fast/);
    expect(session.providers.getActiveName()).toBe('alpha');
  });
});

describe('/model suggestions (what a picker offers as the user types)', () => {
  it('offers the default and every model, marking the current and the unconnected ones', async () => {
    session.readyProviders = new Set(['alpha']);
    await vault.set(MODEL_KEY, 'alpha::a-large');

    const choices = await modelSuggestions('', deps());

    expect(choices).toEqual([
      { name: 'default', value: 'default' },
      { name: 'alpha::a-small', value: 'alpha::a-small' },
      { name: 'alpha::a-large (current)', value: 'alpha::a-large' },
      { name: 'beta::b-fast (not connected)', value: 'beta::b-fast' },
    ]);
  });

  it('narrows the list to what has been typed so far', async () => {
    const choices = await modelSuggestions('FAST', deps());
    expect(choices).toEqual([{ name: 'beta::b-fast', value: 'beta::b-fast' }]);
  });

  it('picking a suggestion switches to it', async () => {
    const [picked] = await modelSuggestions('b-fast', deps());

    await runModelCommand(picked?.value ?? '', deps());

    expect(await vault.get(MODEL_KEY)).toBe('beta::b-fast');
  });

  it('stays within the 25 choices a picker shows by default', async () => {
    const many = Array.from({ length: 40 }, (_, i) => `m-${i}`);
    session.pluginHost.registerStatic(
      definePlugin({ name: 'channel-many-models', providers: [providerDef('gamma', many)] }),
    );

    expect(await modelSuggestions('', deps())).toHaveLength(25);
  });
});

describe('savedChannelModel', () => {
  it('reads the choice the channel saved, or null for the default', async () => {
    expect(await savedChannelModel(deps())).toBeNull();
    await vault.set(MODEL_KEY, 'beta::b-fast');
    expect(await savedChannelModel(deps())).toEqual({ provider: 'beta', model: 'b-fast' });
  });
});

describe('the saved model belongs to one channel', () => {
  it("a switch saved under one bot's key is not another bot's model", async () => {
    await runModelCommand('beta::b-fast', deps());

    expect(await resolveChannelModel({ session, vault, vaultKey: 'other_bot_model' })).toEqual({});
  });
});

describe('/model with a provider that lists its models at runtime (Vercel AI Gateway)', () => {
  let reads = 0;
  beforeEach(() => {
    reads = 0;
    const listed = [{ id: 'vendor/listed', contextWindow: 64_000, supportsTools: true, supportsStreaming: true }];
    session.providers.register(
      defineProvider({
        name: 'gw',
        models: [],
        supportsLiveModelDiscovery: true,
        discoverModels: async () => {
          reads += 1;
          return listed;
        },
        createClient: () => new FakeProvider({ name: 'gw', models: listed }),
      }),
    );
    session.readyProviders = new Set(['alpha', 'beta', 'gw']);
  });

  it('lists the models read from the service once the provider is connected', async () => {
    const reply = await runModelCommand('', deps());
    expect(reply).toContain('gw::vendor/listed');
  });

  it('switches to such a model by its id', async () => {
    const reply = await runModelCommand('vendor/listed', deps());
    expect(reply).toBe('✓ switched to gw::vendor/listed for this bot.');
  });

  it('suggests them while typing, reading the service once', async () => {
    const first = await modelSuggestions('vendor', deps());
    const second = await modelSuggestions('vendor/l', deps());
    expect(first.map((s) => s.value)).toContain('gw::vendor/listed');
    expect(second.map((s) => s.value)).toContain('gw::vendor/listed');
    expect(reads).toBe(1);
  });

  it('does not read the list of a provider without credentials', async () => {
    session.readyProviders = new Set(['alpha']);
    const reply = await runModelCommand('', deps());
    expect(reads).toBe(0);
    expect(reply).not.toContain('vendor/listed');
  });
});
