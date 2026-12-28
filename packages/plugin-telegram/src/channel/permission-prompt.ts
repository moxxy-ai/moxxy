import { type Bot, InlineKeyboard } from 'grammy';
import type { AutoApproveSwitch } from '@moxxy/channel-kit';
import type { PendingToolCall, PermissionContext } from '@moxxy/sdk';
import type { ClientSession as Session } from '@moxxy/sdk';
import type { TelegramPermissionResolver } from '../permission.js';
import { truncate } from './html.js';

export interface PermissionPromptDeps {
  readonly bot: Bot | null;
  readonly chatId: number | null;
  readonly session: Session | null;
  readonly resolver: TelegramPermissionResolver;
  readonly autoApprove: Pick<AutoApproveSwitch, 'enabledLocally'>;
  readonly logger?: { warn(msg: string, meta?: Record<string, unknown>): void };
}

/** Telegram refuses a message over 4096 characters, and an agent's description can be a whole plan. */
const DESCRIPTION_LIMIT = 3000;

/** What a prompt says once its turn was cancelled before anyone answered it. */
const CANCELLED_NOTE = '⏹ Cancelled — no longer waiting for an answer.';

/**
 * Render an inline-keyboard permission prompt for a pending tool call.
 * The decider promise resolves when the user clicks a button (routed
 * back via the callback handler) or when the resolver aborts on stop.
 */
export async function askForPermission(
  call: PendingToolCall,
  ctx: PermissionContext,
  deps: PermissionPromptDeps,
): Promise<void> {
  if (!deps.bot || !deps.chatId || !deps.session) return;
  // Auto-approve on a runner without the shared switch (the session allows
  // before asking when it has one): resolve without rendering a prompt.
  if (deps.autoApprove.enabledLocally) {
    deps.resolver.resolvePending(call.callId, { mode: 'allow', reason: 'yolo mode' });
    return;
  }
  const keyboard = new InlineKeyboard()
    .text('Allow once', `perm:${call.callId}:allow`)
    .text('Allow session', `perm:${call.callId}:allow_session`)
    .row()
    .text('Deny', `perm:${call.callId}:deny`);
  const description = ctx.toolDescription?.trim();
  const summary =
    `🔐 Tool permission requested\n` +
    `Tool: ${call.name}\n` +
    (description ? `Desc: ${truncate(description, DESCRIPTION_LIMIT)}\n` : '') +
    `Input: ${truncate(JSON.stringify(call.input), 300)}`;
  try {
    const bot = deps.bot;
    const chatId = deps.chatId;
    const sent = await bot.api.sendMessage(chatId, summary, { reply_markup: keyboard });
    deps.resolver.showsPrompt(call.callId, async () => {
      await bot.api.editMessageText(chatId, sent.message_id, `${summary}\n\n${CANCELLED_NOTE}`, {
        reply_markup: { inline_keyboard: [] },
      });
    });
  } catch (err) {
    deps.logger?.warn('permission send failed', { err: String(err) });
    deps.resolver.resolvePending(call.callId, { mode: 'deny', reason: 'unable to render prompt' });
  }
}
