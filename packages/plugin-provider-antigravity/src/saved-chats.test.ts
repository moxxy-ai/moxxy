import { assertDefined } from '@moxxy/sdk';
import { afterEach, describe, expect, it } from 'vitest';
import { logout, status } from './auth.js';
import { discover } from './connection.js';
import { installFakeAgy, type FakeAgy, type FakeAgyOptions } from './fake-agy.testkit.js';
import plugin from './index.js';

const OWN_CHAT = '11111111-2222-4333-8444-555555555555';

let agy: FakeAgy | undefined;

afterEach(() => {
  agy?.remove();
  agy = undefined;
});

function install(options?: FakeAgyOptions): FakeAgy {
  agy = installFakeAgy(options);
  agy.saveOwnChat(OWN_CHAT);
  return agy;
}

/** Closes the Moxxy conversation the check belonged to. */
async function closeMoxxy(): Promise<void> {
  const { onShutdown } = plugin.hooks ?? {};
  assertDefined(onShutdown, 'the plugin finishes its work as the session closes');
  await onShutdown({ sessionId: 'conv-a' } as never);
}

// A script with a #! line does not run on Windows.
describe.skipIf(process.platform === 'win32')('the chat agy opens to tell its models', () => {
  it('is gone after the check, and the chats of the person stay', async () => {
    const { saved } = install();

    expect(await discover()).toEqual({ defaultModel: 'gemini-pro', models: ['gemini-pro', 'gemini-flash'] });
    await closeMoxxy();

    expect(saved()).toEqual({ chats: [OWN_CHAT], folders: [OWN_CHAT] });
  });

  it('is gone after several checks at once', async () => {
    const { saved } = install();

    expect(await Promise.all([status(), status(), status()])).toEqual(Array(3).fill({ authState: 'signed-in', accountId: null }));
    await closeMoxxy();

    expect(saved()).toEqual({ chats: [OWN_CHAT], folders: [OWN_CHAT] });
  });

  it('does not hold up the answer while it is removed', async () => {
    const { saved } = install({ cleanTakesMs: 300 });

    await discover();

    expect(saved().chats).toHaveLength(2);
    await closeMoxxy();
    expect(saved().chats).toEqual([OWN_CHAT]);
  });

  it('is gone too when agy offered no models', async () => {
    const { saved } = install({ noModels: true });

    await expect(discover()).rejects.toThrow(/no usable models/i);
    await closeMoxxy();

    expect(saved()).toEqual({ chats: [OWN_CHAT], folders: [OWN_CHAT] });
  });

  it('keeps its folder when agy put a file there', async () => {
    const { saved } = install({ savesFile: true });

    await discover();
    await closeMoxxy();

    expect(saved().chats).toEqual([OWN_CHAT]);
    expect(saved().folders).toHaveLength(2);
  });

  it('stays without failing the check when agy cannot remove it', async () => {
    const { saved } = install({ failing: 'conversations' });

    expect(await status()).toEqual({ authState: 'signed-in', accountId: null });
    await closeMoxxy();

    expect(saved().chats).toHaveLength(2);
    expect(saved().folders).toHaveLength(2);
  });
});

describe.skipIf(process.platform === 'win32')('signing out', () => {
  it('signs agy out', async () => {
    const { signedOut } = install();

    expect(await logout()).toBe(true);

    expect(signedOut()).toBe(true);
  });

  it('says so when agy could not', async () => {
    install({ failing: 'logout' });

    await expect(logout()).rejects.toThrow(/could not sign out/i);
  });
});
