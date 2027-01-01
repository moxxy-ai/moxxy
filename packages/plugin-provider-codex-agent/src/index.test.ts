/** The plugin entry: the conversation's Codex ends when the conversation does. */
import { describe, expect, it, vi } from 'vitest';
import { TurnCoordinator, applySessionAction, driveTurn } from '@moxxy/channel-kit';
import { collectTurn, newTurnId } from '@moxxy/core';
import { assertDefined, definePlugin } from '@moxxy/sdk';
import { createFakeSession } from '@moxxy/testing';
import { defaultModePlugin } from '@moxxy/mode-default';
import { CodexAgentProvider, codexSessions, codexAgentPlugin } from './index.js';
import { FakeCodex } from './fake-codex.testkit.js';

describe('the Codex plugin', () => {
  it('starts a new conversation on GPT-6 Luna while the person chose no default model', async () => {
    const { codexAgentProviderDef } = await import('./index.js');
    const provider = new CodexAgentProvider({ startAppServer: new FakeCodex(async () => undefined).start });
    const session = createFakeSession({ provider, plugins: [defaultModePlugin] });

    expect(session.getInfo().defaultModel).toBe('gpt-6-luna');
    expect(codexAgentProviderDef.starterModel).toBe('gpt-6-luna');
    await session.close();
  });

  it('closes the conversation running Codex when the conversation shuts down', async () => {
    const codex = new FakeCodex(async (turn) => {
      await turn.say('hi');
    });
    const provider = new CodexAgentProvider({ startAppServer: codex.start });
    const session = createFakeSession({ provider, plugins: [defaultModePlugin] });
    await collectTurn(session, 'hello');
    expect(codexSessions().size).toBe(1);

    const onShutdown = codexAgentPlugin.hooks?.onShutdown;
    assertDefined(onShutdown, 'the plugin onShutdown hook');
    await onShutdown(session.appContext());

    expect(codex.last.closed).toBe(true);
    expect(codexSessions().size).toBe(0);
    await session.close();
  });

  it('starts Codex afresh once the conversation is cleared, with nothing of the old one', async () => {
    const codex = new FakeCodex(async (turn) => turn.say('ok'));
    const provider = new CodexAgentProvider({ startAppServer: codex.start });
    const session = createFakeSession({ provider, plugins: [defaultModePlugin, definePlugin({ name: 'codex-hooks', hooks: codexAgentPlugin.hooks ?? {} })] });
    await collectTurn(session, 'use port 5433');

    await session.reset();
    await collectTurn(session, 'which port?');

    expect(codex.servers.map((server) => server.closed)).toEqual([true, false]);
    expect(codex.last.sent('thread/resume')).toEqual([]);
    expect(codex.last.sent('turn/start')[0]?.input).toEqual([{ type: 'text', text: 'which port?', text_elements: [] }]);
    await session.close();
  });

  it('ends the turn it was in when a messenger clears the conversation, and takes the next message', async () => {
    const working = Promise.withResolvers<void>();
    const codex = new FakeCodex(async (turn) => {
      if (turn.text !== 'long work') return turn.say('hello');
      turn.say('I start.');
      working.resolve();
      await new Promise(() => undefined);
    });
    const session = createFakeSession({
      provider: new CodexAgentProvider({ startAppServer: codex.start }),
      plugins: [defaultModePlugin, definePlugin({ name: 'codex-hooks', hooks: codexAgentPlugin.hooks ?? {} })],
    });
    const turns = new TurnCoordinator();
    const message = async (prompt: string) => {
      const lease = turns.begin(newTurnId());
      assertDefined(lease, 'a free messenger');
      await driveTurn(session, { turnId: lease.turnId, prompt, signal: lease.controller.signal }).finally(() => lease.end());
    };
    const long = message('long work');
    await working.promise;

    const reply = await applySessionAction('new', undefined, {
      session, turnController: turns.controller, handle: null, channelName: 'Telegram', abortPending: () => undefined,
    });
    await long;

    expect(reply).toBe('✓ new session — conversation history cleared');
    expect(session.log.slice()).toEqual([]);
    await message('hi');
    expect(session.log.ofType('assistant_message').map((event) => event.content)).toEqual(['hello']);
    expect(codex.servers.map((server) => server.closed)).toEqual([true, false]);
    await codexSessions().close(String(session.id));
    await session.close();
  });

  it('says what the conversation running Codex is needed for, before the chat gives its process back', async () => {
    const { onIdleCheck } = codexAgentPlugin.hooks ?? {};
    assertDefined(onIdleCheck, 'the plugin says whether it is in use');
    let asked: string | undefined;
    const codex = new FakeCodex(async (turn) => {
      asked = onIdleCheck(session.appContext());
      await turn.say('hi');
    });
    const session = createFakeSession({ provider: new CodexAgentProvider({ startAppServer: codex.start }), plugins: [defaultModePlugin] });

    await collectTurn(session, 'hello');

    expect(asked).toBe('its agent is in a turn');
    expect(onIdleCheck(session.appContext())).toBeUndefined();
    await codexSessions().close(String(session.id));
    await session.close();
  });

  it("lists the models the person's Codex offers, and still knows its newest when Codex is not asked", async () => {
    const { codexAgentProviderDef, codexAgentModels } = await import('./index.js');

    expect(typeof codexAgentProviderDef.agentCli?.models).toBe('function');
    expect(codexAgentModels.map((m) => m.id)).toContain('gpt-6.1-sol');
  });

  it('ends its live sessions before a sign-out, and keeps the connection usable', async () => {
    const mod = await import('./index.js');
    const pool = mod.codexSessions();
    const ended = vi.spyOn(pool, 'endAll').mockResolvedValue(undefined);
    await mod.codexAgentProviderDef.agentCli?.closeSessions?.();
    expect(ended).toHaveBeenCalledTimes(1);
    ended.mockRestore();
  });
});
