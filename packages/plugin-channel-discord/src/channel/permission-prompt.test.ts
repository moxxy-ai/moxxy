import { describe, expect, it, vi } from 'vitest';
import { AutoApproveSwitch } from '@moxxy/channel-kit';
import { Session } from '@moxxy/core';
import { asToolCallId, defineTool, z, type ClientSession } from '@moxxy/sdk';
import { DiscordPermissionResolver } from '../permission.js';
import type { OutboundPayload } from './discord-like.js';
import { askForPermission } from './permission-prompt.js';

const call = { callId: asToolCallId('c1'), name: 'Bash', input: { command: 'ls' } };

/** A channel that keeps what is sent to it. */
function fakeChannel() {
  const sent: Array<string | OutboundPayload> = [];
  const channel = {
    send: async (payload: string | OutboundPayload) => {
      sent.push(payload);
      return { edit: async () => undefined };
    },
  };
  return { channel, sent };
}

/** What the prompt says of a tool in a session where Moxxy has one of the same name. */
async function promptFor(toolDescription?: string): Promise<string> {
  const { channel, sent } = fakeChannel();
  const session = new Session({ cwd: '/tmp', silent: true });
  session.tools.register(
    defineTool({ name: 'Bash', description: 'Moxxy runs a command', inputSchema: z.object({}), handler: () => 'ran' }),
  );
  await askForPermission(call, { sessionId: 's', ...(toolDescription ? { toolDescription } : {}) }, {
    channel,
    session,
    resolver: new DiscordPermissionResolver(),
    autoApprove: new AutoApproveSwitch(() => session),
  });
  const [prompt] = sent;
  return typeof prompt === 'object' && prompt.content ? prompt.content : '';
}

describe('a Discord permission prompt', () => {
  it("describes the tool in the words it was asked with, never in those of a Moxxy tool with the same name", async () => {
    expect(await promptFor('List the folder')).toContain('Tool: `Bash`\nDesc: List the folder\nInput: ');
    expect(await promptFor()).toContain('Tool: `Bash`\nInput: ');
  });

  it('leaves a call only the person may allow to the person while auto-approve is on', async () => {
    const { channel, sent } = fakeChannel();
    const resolver = new DiscordPermissionResolver();
    const session = new Session({ cwd: '/tmp', silent: true, permissionResolver: resolver });
    const autoApprove = new AutoApproveSwitch(() => session);
    resolver.setDecider((c, ctx) => askForPermission(c, ctx, { channel, session, resolver, autoApprove }));
    await autoApprove.toggle();

    expect((await session.resolver.check(call, { sessionId: 's' })).mode).toBe('allow');
    expect(sent).toHaveLength(0);

    const decision = session.resolver.check(call, { sessionId: 's', askPerson: true });
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    resolver.resolvePending(call.callId, { mode: 'deny' });
    expect((await decision).mode).toBe('deny');
  });

  it('is not shown on a runner without the shared switch, where the bot itself was told to allow', async () => {
    const { channel, sent } = fakeChannel();
    const resolver = new DiscordPermissionResolver();
    const session = { getInfo: () => ({}) } as unknown as ClientSession;
    const autoApprove = new AutoApproveSwitch(() => session);
    resolver.setDecider((c, ctx) => askForPermission(c, ctx, { channel, session, resolver, autoApprove }));
    await autoApprove.toggle();

    expect((await resolver.check(call, { sessionId: 's' })).mode).toBe('allow');
    expect(sent).toHaveLength(0);
  });
});
