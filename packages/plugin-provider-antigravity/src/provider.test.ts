import { assertDefined } from '@moxxy/sdk';
import { expect, it } from 'vitest';
import plugin, { antigravityProvider } from './index.js';
import { discover, modelChoices } from './connection.js';
import manifest from '../package.json' with { type: 'json' };

it('registers a separate OAuth connection with agent turns and a tools catalog', () => {
  expect(manifest.moxxy.catalog.provides).toContainEqual({ category: 'provider', name: 'antigravity' });
  expect(plugin.providers).toContain(antigravityProvider);
  expect(antigravityProvider.auth?.kind).toBe('oauth');
  const client = antigravityProvider.createClient({ models: ['gemini-pro', 'gemini-flash'], defaultModel: 'gemini-flash' });
  expect(client.name).toBe('antigravity');
  expect(client.agentStep).toBeTypeOf('function');
  expect(client.models.map((model) => model.id)).toEqual(['gemini-flash', 'gemini-pro']);
});

it('gets the actual model ID and default from the account, including option groups', () => {
  expect(modelChoices({ configOptions: [{ id: 'model', currentValue: 'gemini-pro', options: [
    { group: 'Google', options: [{ value: 'gemini-flash' }, { value: 'gemini-pro' }] }, { value: 'gemini-flash' },
  ] }] })).toEqual({ defaultModel: 'gemini-pro', models: ['gemini-pro', 'gemini-flash'] });
  expect(() => modelChoices({ configOptions: [] })).toThrow(/models/i);
});

it.runIf(process.env.MOXXY_TEST_AGY_SIGNED_OUT === '1')('reports a signed-out agy without opening login or using a key', async () => {
  await expect(discover()).rejects.toThrow(/sign in/i);
}, 20000);

it('lends the real Moxxy tool catalog and skills without duplicating native tools', async () => {
  const { agent } = await import('./index.js');
  expect(agent.catalog).toBe(true);
  for (const name of ['browser_open', 'computer_click', 'dispatch_agent', 'terminal', 'ask_user', 'recall']) expect(agent.ownTools.has(name)).toBe(false);
  for (const name of ['Bash', 'Write', 'Edit', 'Read']) expect(agent.ownTools.has(name)).toBe(true);
});

it("hears Moxxy's rules with the first message, since agy only files an MCP server's instructions away", async () => {
  const { agent } = await import('./index.js');
  expect(agent.rulesWithFirstMessage).toBe(true);
});

it('keeps its chat while agy runs, since agy does not list its background jobs', async () => {
  const { agent } = await import('./index.js');
  expect(agent.hidesBackgroundWork).toBe(true);
  // No agy runs for this conversation: nothing needs its process.
  const { onIdleCheck } = plugin.hooks ?? {};
  assertDefined(onIdleCheck, 'the plugin says whether it is in use');
  expect(onIdleCheck({ sessionId: 'conv-a' } as never)).toBeUndefined();
});

it('ends the agy of a conversation that is cleared, so the next message starts a new chat', async () => {
  const { acpSessions } = await import('@moxxy/plugin-provider-acp');
  let closed = false;
  const lease = await acpSessions('antigravity').acquire('conv-cleared', { create: async () => ({ close: async () => void (closed = true) }) as never });
  lease.release();

  await plugin.hooks?.onReset?.({ sessionId: 'conv-cleared' } as never);

  expect(closed).toBe(true);
  expect(acpSessions('antigravity').running('conv-cleared')).toBeUndefined();
});

it('requires per-session approval of native writes and commands and never opts into extra credits', async () => {
  const { agentArguments } = await import('./connection.js');
  const args = agentArguments();
  expect(args.at(-1)).toBe('acp');
  expect(args[0]).toBe('--settings');
  expect(JSON.parse(args[1])).toMatchObject({
    useG1Credits: false, permissions: { ask: expect.arrayContaining(['write_file(*)', 'command(*)']) },
  });
});

it('rejects a stale model instead of advertising it and uses the signed-in default for the placeholder', async () => {
  const client = antigravityProvider.createClient({ models: ['gemini-free'], model: 'default', defaultModel: 'gemini-free' });
  await expect(client.prepareModel('gemini-paid')).rejects.toThrow(/unavailable/i);
  await client.prepareModel('default');
  expect(client.models.map((m) => m.id)).toEqual(['gemini-free']);
});

it('starts in the mode that lets Moxxy decide permissions even after leaving plan mode', async () => {
  const { agent } = await import('./index.js');
  expect(agent.interactiveMode).toBe('default');
});

it.runIf(process.env.MOXXY_TEST_AGY_SIGNED_OUT === '1')('removes its own empty scratch directory before a runner can exit', async () => {
  const { readdirSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { startAgent } = await import('./connection.js');
  const folders = () => readdirSync(tmpdir()).filter((name) => name.startsWith('moxxy-agy-session-'));
  const before = new Set(folders());
  const child = await startAgent({ cwd: tmpdir() });
  const own = folders().filter((dir) => !before.has(dir));
  child.close();
  expect(own).toHaveLength(1);
  expect(folders()).not.toContain(own[0]);
});
