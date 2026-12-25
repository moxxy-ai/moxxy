import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Session, silentLogger } from '@moxxy/core';
import { AGENT_CONDUCT, asTurnId, assertDefined } from '@moxxy/sdk';
import { buildVaultPlugin, createStaticKeySource, deriveKey, generateSalt } from '@moxxy/plugin-vault';
import { BUILTIN_REQUIREMENT_DECISIONS, buildBuiltinsCore } from './builtins.js';
import { removeDir } from '@moxxy/vitest-preset/fs';

let tmp: string;

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'moxxy-builtins-'));
});

afterEach(async () => {
  await removeDir(tmp);
});

function buildEntries(session: Session) {
  const { plugin: vaultPlugin, vault } = buildVaultPlugin({
    filePath: path.join(tmp, 'vault.json'),
    keySource: createStaticKeySource(deriveKey('pw', generateSalt())),
  });
  return buildBuiltinsCore({
    session,
    rawConfig: {},
    vault,
    vaultPlugin,
    schedulerRunner: { runPrompt: async () => ({ text: '' }) },
    webhookRunner: { runPrompt: async () => ({ text: '' }) },
    logger: silentLogger,
  });
}

describe('builtin plugin requirement inventory', () => {
  it('documents a requirement decision for every builtin plugin entry and for no other plugin', () => {
    const session = new Session({ cwd: tmp, logger: silentLogger });
    const built = buildEntries(session);

    // The config plugin manages the other entries, so setup.ts adds it after them.
    const names = [...built.entries.map((entry) => entry.name), '@moxxy/plugin-config'];

    expect(Object.keys(BUILTIN_REQUIREMENT_DECISIONS).sort()).toEqual(names.sort());
    expect(built.entries.map((entry) => entry.name)).toContain('@moxxy/mode-plan');
    // Collaborative mode was removed: neither its mode nor its hub ships.
    expect(built.entries.map((entry) => entry.name)).not.toContain('@moxxy/mode-collaborative');
    expect(built.entries.map((entry) => entry.name)).not.toContain('@moxxy/plugin-collab');
    // The mobile app was removed, and with it the channel that paired a phone.
    expect(built.entries.map((entry) => entry.name)).not.toContain('@moxxy/plugin-channel-mobile');
    // memory(+consolidate, merged into one plugin) is no longer a builtin
    // entry — the slim wave's last unbundle.
    // stt-whisper is no longer a builtin entry (slim wave) — its
    // requirements gate now reads from the on-disk package.json at discovery.
  });
});

describe('agent conduct', () => {
  it('reaches every provider request of a CLI-built session, so the desktop, the TUI and the channels share it', async () => {
    const session = new Session({ cwd: tmp, logger: silentLogger });
    const conduct = buildEntries(session).entries.find((entry) => entry.name === '@moxxy/agent-conduct');
    assertDefined(conduct, 'the agent conduct builtin');
    session.pluginHost.registerStatic(conduct.plugin);

    const req = await session.dispatcher.dispatchBeforeProviderCall(
      { model: 'm', messages: [] },
      { ...session.appContext(), turnId: asTurnId('t1'), iteration: 0 },
    );

    expect(req.system).toBe(AGENT_CONDUCT);
  });
});

describe('project instructions', () => {
  it("put the working folder's AGENTS.md into every native provider request, ahead of the conduct", async () => {
    const previousHome = process.env.MOXXY_HOME;
    process.env.MOXXY_HOME = path.join(tmp, 'moxxy-home');
    try {
      await fs.writeFile(path.join(tmp, 'AGENTS.md'), 'Reply with the word PINEAPPLE.');
      const session = new Session({ cwd: tmp, logger: silentLogger });
      const entries = buildEntries(session).entries;
      for (const name of ['@moxxy/project-instructions', '@moxxy/agent-conduct']) {
        const entry = entries.find((e) => e.name === name);
        assertDefined(entry, name);
        session.pluginHost.registerStatic(entry.plugin);
      }
      const ctx = { ...session.appContext(), turnId: asTurnId('t1'), iteration: 0 };

      const req = await session.dispatcher.dispatchBeforeProviderCall({ model: 'm', messages: [], system: 'base' }, ctx);
      const again = await session.dispatcher.dispatchBeforeProviderCall(req, ctx);

      assertDefined(req.system, 'system text');
      expect(req.system.startsWith('base\n\n## Project instructions')).toBe(true);
      expect(req.system).toContain('Reply with the word PINEAPPLE.');
      expect(req.system.indexOf('PINEAPPLE')).toBeLessThan(req.system.indexOf(AGENT_CONDUCT));
      expect(again.system).toBe(req.system);
    } finally {
      if (previousHome === undefined) delete process.env.MOXXY_HOME;
      else process.env.MOXXY_HOME = previousHome;
    }
  });
});
