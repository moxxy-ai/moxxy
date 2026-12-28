import { describe, expect, it, vi } from 'vitest';
import type { Bot } from 'grammy';
import { AutoApproveSwitch } from '@moxxy/channel-kit';
import { Session } from '@moxxy/core';
import { asToolCallId, defineTool, z, type ClientSession } from '@moxxy/sdk';
import { TelegramPermissionResolver } from '../permission.js';
import { askForPermission } from './permission-prompt.js';

const CHAT = 42;
const call = { callId: asToolCallId('c1'), name: 'Write', input: { file_path: '/tmp/x.txt' } };
const permissionCtx = { sessionId: 's', toolDescription: '' };

function fakeBot() {
  const sent: Array<{ chatId: number; text: string }> = [];
  const edits: Array<{ chatId: number; messageId: number; text: string; opts: unknown }> = [];
  const api = {
    sendMessage: vi.fn(async (chatId: number, text: string) => {
      sent.push({ chatId, text });
      return { message_id: 7 };
    }),
    editMessageText: vi.fn(async (chatId: number, messageId: number, text: string, opts: unknown) => {
      edits.push({ chatId, messageId, text, opts });
      return true;
    }),
  };
  return { bot: { api } as unknown as Bot, sent, edits };
}

describe('a Telegram permission prompt', () => {
  it('loses its buttons and says it is cancelled when the turn is cancelled before an answer', async () => {
    const { bot, sent, edits } = fakeBot();
    const resolver = new TelegramPermissionResolver();
    const session = new Session({ cwd: '/tmp', silent: true });
    resolver.setDecider((c, ctx) =>
      askForPermission(c, ctx, { bot, chatId: CHAT, session, resolver, autoApprove: new AutoApproveSwitch(() => session) }),
    );

    const decision = resolver.check(call, permissionCtx);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    resolver.abortAll('user cancel');

    expect((await decision).mode).toBe('deny');
    await vi.waitFor(() => expect(edits).toHaveLength(1));
    expect(edits[0]).toMatchObject({ chatId: CHAT, messageId: 7, opts: { reply_markup: { inline_keyboard: [] } } });
    expect(edits[0]?.text).toContain(sent[0]?.text ?? '');
    expect(edits[0]?.text).toMatch(/Cancelled/);
  });

  it('leaves a call only the person may allow to the person while auto-approve is on', async () => {
    const { bot, sent } = fakeBot();
    const resolver = new TelegramPermissionResolver();
    const session = new Session({ cwd: '/tmp', silent: true, permissionResolver: resolver });
    const autoApprove = new AutoApproveSwitch(() => session);
    resolver.setDecider((c, ctx) => askForPermission(c, ctx, { bot, chatId: CHAT, session, resolver, autoApprove }));
    await autoApprove.toggle();

    expect((await session.resolver.check(call, permissionCtx)).mode).toBe('allow');
    expect(sent).toHaveLength(0);

    const decision = session.resolver.check(call, { ...permissionCtx, askPerson: true });
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    resolver.resolvePending(call.callId, { mode: 'deny' });
    expect((await decision).mode).toBe('deny');
  });

  it('is not shown on a runner without the shared switch, where the bot itself was told to allow', async () => {
    const { bot, sent } = fakeBot();
    const resolver = new TelegramPermissionResolver();
    const session = { getInfo: () => ({}) } as unknown as ClientSession;
    const autoApprove = new AutoApproveSwitch(() => session);
    resolver.setDecider((c, ctx) => askForPermission(c, ctx, { bot, chatId: CHAT, session, resolver, autoApprove }));
    await autoApprove.toggle();

    expect((await resolver.check(call, permissionCtx)).mode).toBe('allow');
    expect(sent).toHaveLength(0);
  });

  /** What the prompt says of a tool in a session where Moxxy has one of the same name. */
  async function promptFor(toolDescription?: string): Promise<string> {
    const { bot, sent } = fakeBot();
    const session = new Session({ cwd: '/tmp', silent: true });
    session.tools.register(
      defineTool({ name: 'Write', description: 'Moxxy writes a file', inputSchema: z.object({}), handler: () => 'written' }),
    );
    await askForPermission(call, { sessionId: 's', ...(toolDescription ? { toolDescription } : {}) }, {
      bot,
      chatId: CHAT,
      session,
      resolver: new TelegramPermissionResolver(),
      autoApprove: new AutoApproveSwitch(() => session),
    });
    return sent[0]?.text ?? '';
  }

  it("describes the tool in the words it was asked with, never in those of a Moxxy tool with the same name", async () => {
    expect(await promptFor('Save the report')).toContain('Tool: Write\nDesc: Save the report\nInput: ');
    expect(await promptFor()).toContain('Tool: Write\nInput: ');
  });

  it('cuts a description that is a whole plan, as Telegram refuses a message that long', async () => {
    const text = await promptFor('Change the file. '.repeat(500));

    expect(text.length).toBeLessThan(4_000);
    expect(text).toContain('…\nInput: ');
  });
});
