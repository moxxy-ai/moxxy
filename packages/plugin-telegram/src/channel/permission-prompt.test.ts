import { describe, expect, it, vi } from 'vitest';
import type { Bot } from 'grammy';
import { Session } from '@moxxy/core';
import { asToolCallId } from '@moxxy/sdk';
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
      askForPermission(c, ctx, { bot, chatId: CHAT, session, resolver, yolo: false }),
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
});
