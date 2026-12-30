/** The plugin entry: the conversation's live Claude ends when the conversation does. */
import { describe, expect, it, vi } from 'vitest';
import { collectTurn } from '@moxxy/core';
import { assertDefined, definePlugin } from '@moxxy/sdk';
import { createFakeSession } from '@moxxy/testing';
import { defaultModePlugin } from '@moxxy/mode-default';
import { ClaudeAgentProvider, claudeSessions, claudeCodePlugin } from './index.js';
import { FakeClaude, assistantText } from './fake-claude.testkit.js';

describe('the Claude plugin', () => {
  it('closes the conversation running Claude when the conversation shuts down', async () => {
    const claude = new FakeClaude(async function* () {
      yield assistantText('hi');
    });
    const provider = new ClaudeAgentProvider({ executable: '/usr/local/bin/claude', loadSdk: async () => claude });
    const session = createFakeSession({ provider, plugins: [defaultModePlugin] });
    await collectTurn(session, 'hello');
    expect(claudeSessions().size).toBe(1);

    const onShutdown = claudeCodePlugin.hooks?.onShutdown;
    assertDefined(onShutdown, 'the plugin onShutdown hook');
    await onShutdown(session.appContext());

    expect(claude.last.closed).toBe(true);
    expect(claudeSessions().size).toBe(0);
    await session.close();
  });

  it('starts Claude afresh once the conversation is cleared, with nothing of the old one', async () => {
    const claude = new FakeClaude(async function* () {
      yield assistantText('ok');
    });
    const provider = new ClaudeAgentProvider({ executable: '/usr/local/bin/claude', loadSdk: async () => claude });
    const session = createFakeSession({ provider, plugins: [defaultModePlugin, definePlugin({ name: 'claude-hooks', hooks: claudeCodePlugin.hooks ?? {} })] });
    await collectTurn(session, 'use port 5433');

    await session.reset();
    await collectTurn(session, 'which port?');

    expect(claude.queries.map((query) => query.closed)).toEqual([true, false]);
    expect(claude.last.options.resume).toBeUndefined();
    expect(claude.last.received.map((message) => message.message.content)).toEqual([[{ type: 'text', text: 'which port?' }]]);
    await session.close();
  });

  it('says what the conversation running Claude is needed for, before the chat gives its process back', async () => {
    const { onIdleCheck } = claudeCodePlugin.hooks ?? {};
    assertDefined(onIdleCheck, 'the plugin says whether it is in use');
    let asked: string | undefined;
    const session = createFakeSession({
      provider: new ClaudeAgentProvider({
        executable: '/usr/local/bin/claude',
        loadSdk: async () =>
          new FakeClaude(async function* () {
            asked = onIdleCheck(session.appContext());
            yield assistantText('hi');
          }),
      }),
      plugins: [defaultModePlugin],
    });

    await collectTurn(session, 'hello');

    expect(asked).toBe('its agent is in a turn');
    expect(onIdleCheck(session.appContext())).toBeUndefined();
    await claudeSessions().close(String(session.id));
    await session.close();
  });

  it('starts a new conversation on Haiku 5.5 while the person chose no default model', async () => {
    const { claudeCodeProviderDef } = await import('./index.js');
    const provider = new ClaudeAgentProvider({
      executable: '/usr/local/bin/claude',
      loadSdk: async () => new FakeClaude(async function* () {}),
    });
    const session = createFakeSession({ provider, plugins: [defaultModePlugin] });

    expect(session.getInfo().defaultModel).toBe('claude-haiku-5-5');
    expect(claudeCodeProviderDef.starterModel).toBe('claude-haiku-5-5');
    await session.close();
  });

  it("lists the models the person's Claude offers, and still knows Haiku 5.5 when Claude is not asked", async () => {
    const { claudeCodeProviderDef, claudeCodeModels } = await import('./index.js');

    expect(typeof claudeCodeProviderDef.agentCli?.models).toBe('function');
    expect(claudeCodeModels.map((m) => m.id)).toContain('claude-haiku-5-5');
    expect(claudeCodeModels.map((m) => m.id)).not.toContain('claude-haiku-4-5');
  });

  it('ends its live sessions before a sign-out, and keeps the connection usable', async () => {
    const mod = await import('./index.js');
    const pool = mod.claudeSessions();
    const ended = vi.spyOn(pool, 'endAll').mockResolvedValue(undefined);
    await mod.claudeCodeProviderDef.agentCli?.closeSessions?.();
    expect(ended).toHaveBeenCalledTimes(1);
    ended.mockRestore();
  });
});
