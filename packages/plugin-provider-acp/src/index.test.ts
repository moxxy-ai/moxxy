/** The plugin entry: OpenCode is ready once installed, offers its own models, and ends with the conversation. */
import { describe, expect, it, vi } from 'vitest';
import { collectTurn } from '@moxxy/core';
import { assertDefined, definePlugin } from '@moxxy/sdk';
import { createFakeSession } from '@moxxy/testing';
import { defaultModePlugin } from '@moxxy/mode-default';
import { AcpAgentProvider, acpSessions, acpAgentPlugin, opencodeProviderDef, __setOpenCodeCommandRunner } from './index.js';
import { FakeOpenCode } from './fake-opencode.testkit.js';

const resolveHost = { cwd: '/work/app' } as never;

describe('the OpenCode plugin', () => {
  it('offers the models the person OpenCode can run once it is switched on', async () => {
    __setOpenCodeCommandRunner(async (_executable, args) =>
      args[0] === 'models'
        ? { code: 0, stdout: 'opencode/big-pickle\nopenai/gpt-6-luna\n', stderr: '' }
        : { code: 0, stdout: '●  OpenAI oauth\n└  1 credentials\n', stderr: '' },
    );
    const resolve = opencodeProviderDef.resolveCredentials;
    assertDefined(resolve, 'resolveCredentials');

    const config = await resolve({ providerConfig: { model: 'openai/gpt-6-luna' }, host: resolveHost } as never);
    const client = opencodeProviderDef.createClient(config);

    expect(config).toMatchObject({ cwd: '/work/app', executable: 'opencode', models: ['opencode/big-pickle', 'openai/gpt-6-luna'] });
    expect(client.models.map((model) => model.id)).toEqual(['openai/gpt-6-luna', 'opencode/big-pickle']);
  });

  it('lists the models the person OpenCode offers without switching it on', async () => {
    __setOpenCodeCommandRunner(async (_executable, args) =>
      args[0] === 'models' ? { code: 0, stdout: 'opencode/big-pickle\nopenai/gpt-6-luna\n', stderr: '' } : { code: 1, stdout: '', stderr: '' },
    );
    const models = opencodeProviderDef.agentCli?.models;
    assertDefined(models, 'agentCli.models');

    const offered = await models();

    expect(offered.map((model) => model.id)).toEqual(['opencode/big-pickle', 'openai/gpt-6-luna']);
    expect(offered.every((model) => model.contextWindow === 200_000)).toBe(true);
  });

  it('offers only the free model OpenCode keeps before it is switched on, not a promotional one that comes and goes', () => {
    expect(opencodeProviderDef.models.map((model) => model.id)).toEqual(['opencode/big-pickle']);
  });

  it('will not switch on when OpenCode is not installed', async () => {
    __setOpenCodeCommandRunner(async () => ({ code: 1, stdout: '', stderr: '', error: Object.assign(new Error('ENOENT'), { code: 'ENOENT' }) }));
    const resolve = opencodeProviderDef.resolveCredentials;
    assertDefined(resolve, 'resolveCredentials');

    await expect(resolve({ providerConfig: {}, host: resolveHost } as never)).rejects.toThrow(/Install OpenCode/);
  });

  it('starts OpenCode afresh once the conversation is cleared, with nothing of the old one', async () => {
    const opencode = new FakeOpenCode(async (turn) => turn.say('ok'));
    const provider = new AcpAgentProvider({ startAgent: opencode.start });
    const session = createFakeSession({ provider, plugins: [defaultModePlugin, definePlugin({ name: 'opencode-hooks', hooks: acpAgentPlugin.hooks ?? {} })] });
    await collectTurn(session, 'use port 5433');

    await session.reset();
    await collectTurn(session, 'which port?');

    // OpenCode is started a second time for its own rules, so only the ones that were asked count.
    const asked = opencode.servers.flatMap((server) => server.sent('session/prompt').map((prompt) => ({ ...prompt, closed: server.closed })));
    expect(asked.map((prompt) => prompt.closed)).toEqual([true, false]);
    expect(asked[1]?.sessionId).not.toBe(asked[0]?.sessionId);
    expect(asked[1]?.prompt).toEqual([{ type: 'text', text: 'which port?' }]);
    await session.close();
  });

  it('says what the conversation OpenCode is needed for, before the chat gives its process back', async () => {
    const { onIdleCheck } = acpAgentPlugin.hooks ?? {};
    assertDefined(onIdleCheck, 'the plugin says whether it is in use');
    let asked: string | undefined;
    const opencode = new FakeOpenCode(async (turn) => {
      asked = onIdleCheck(session.appContext());
      turn.say('hi');
    });
    const session = createFakeSession({ provider: new AcpAgentProvider({ startAgent: opencode.start }), plugins: [defaultModePlugin] });

    await collectTurn(session, 'hello');

    expect(asked).toBe('its agent is in a turn');
    expect(onIdleCheck(session.appContext())).toBeUndefined();
    await acpSessions().close(String(session.id));
    await session.close();
  });

  it('closes the conversation OpenCode when the conversation shuts down', async () => {
    const opencode = new FakeOpenCode(async (turn) => turn.say('hi'));
    const provider = new AcpAgentProvider({ startAgent: opencode.start });
    const session = createFakeSession({ provider, plugins: [defaultModePlugin] });
    await collectTurn(session, 'hello');
    expect(acpSessions().size).toBe(1);

    const onShutdown = acpAgentPlugin.hooks?.onShutdown;
    assertDefined(onShutdown, 'the plugin onShutdown hook');
    await onShutdown(session.appContext());

    expect(opencode.last.closed).toBe(true);
    expect(acpSessions().size).toBe(0);
    await session.close();
  });

  it('ends its live sessions before a sign-out, and keeps the connection usable', async () => {
    const mod = await import('./index.js');
    const pool = mod.acpSessions();
    const ended = vi.spyOn(pool, 'endAll').mockResolvedValue(undefined);
    await mod.opencodeProviderDef.agentCli?.closeSessions?.();
    expect(ended).toHaveBeenCalledTimes(1);
    ended.mockRestore();
  });
});
