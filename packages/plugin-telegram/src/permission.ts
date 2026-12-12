import { createSessionGrants } from '@moxxy/sdk';
import type { PendingToolCall, PermissionContext, PermissionDecision, PermissionResolver } from '@moxxy/sdk';

export interface PendingPermission {
  readonly callId: string;
  readonly call: PendingToolCall;
  readonly ctx: PermissionContext;
  readonly resolve: (decision: PermissionDecision) => void;
}

/**
 * Permission resolver that defers each tool call to an external decider (the
 * Telegram bot, which renders an inline keyboard and waits for a callback).
 * The Telegram channel registers a callback handler that invokes
 * `resolvePending(callId, decision)` when the user clicks a button.
 */
export class TelegramPermissionResolver implements PermissionResolver {
  readonly name = 'telegram';
  private readonly pending = new Map<string, PendingPermission>();
  /** How to close the prompt message each waiting call shows, should it stop waiting unanswered. */
  private readonly prompts = new Map<string, () => Promise<void>>();
  // Same rules as the desktop: a tool that narrows its grant is remembered per request.
  private readonly grants = createSessionGrants();
  private deciderFn:
    | ((call: PendingToolCall, ctx: PermissionContext) => Promise<void>)
    | null = null;

  setDecider(fn: (call: PendingToolCall, ctx: PermissionContext) => Promise<void>): void {
    this.deciderFn = fn;
  }

  async check(call: PendingToolCall, ctx: PermissionContext): Promise<PermissionDecision> {
    if (this.grants.covers(call)) {
      return { mode: 'allow_session', reason: 'allow_session previously granted' };
    }
    if (!this.deciderFn) {
      return { mode: 'deny', reason: 'no decider attached (bot not running)' };
    }
    const decider = this.deciderFn;
    const decision = await new Promise<PermissionDecision>((resolve) => {
      this.pending.set(call.callId, { callId: call.callId, call, ctx, resolve });
      decider(call, ctx).catch((err) => {
        this.pending.delete(call.callId);
        resolve({ mode: 'deny', reason: err instanceof Error ? err.message : String(err) });
      });
    });
    if (decision.mode === 'allow_session') this.grants.remember(call, decision, ctx);
    return decision;
  }

  /** Called by the bot when a permission callback button is clicked. */
  resolvePending(callId: string, decision: PermissionDecision): boolean {
    const pending = this.pending.get(callId);
    if (!pending) return false;
    this.pending.delete(callId);
    this.prompts.delete(callId);
    pending.resolve(decision);
    return true;
  }

  /**
   * The bot showed a prompt for this call; `close` takes its buttons away. It
   * runs if the call stops waiting without an answer (a cancelled turn), or at
   * once if it already has.
   */
  showsPrompt(callId: string, close: () => Promise<void>): void {
    if (this.pending.has(callId)) this.prompts.set(callId, close);
    else void close().catch(() => undefined);
  }

  abortAll(reason = 'channel closed'): void {
    for (const pending of this.pending.values()) {
      pending.resolve({ mode: 'deny', reason });
      void this.prompts.get(pending.callId)?.().catch(() => undefined);
    }
    this.pending.clear();
    this.prompts.clear();
  }
}
