import type { ClientSession } from '@moxxy/sdk';

/**
 * `/auto-approve` in a channel: a bot, or the terminal. Auto-approve belongs to
 * the conversation: the session records the switch, so the desktop (and any
 * other client) shows and changes the same state, and the core session allows
 * tool calls before the channel's resolver is ever asked. A runner that predates
 * the shared switch reports none — the channel then keeps a flag of its own.
 */
export class AutoApproveSwitch {
  private local = false;

  constructor(private readonly session: () => ClientSession | null) {}

  get enabled(): boolean {
    return this.shared() ?? this.local;
  }

  /**
   * On by the channel's own flag, so nobody but the channel allows the calls.
   * On the shared switch the session has allowed them before asking, and one
   * that still reaches the channel is for the person to answer.
   */
  get enabledLocally(): boolean {
    return this.shared() === undefined && this.local;
  }

  async toggle(): Promise<boolean> {
    const next = !this.enabled;
    const session = this.session();
    if (session?.setAutoApprove && this.shared() !== undefined) await session.setAutoApprove(next);
    this.local = next;
    return next;
  }

  /** Drop the channel's own flag (a `/new` conversation starts with it off). */
  forgetLocal(): void {
    this.local = false;
  }

  private shared(): boolean | undefined {
    const session = this.session();
    return session?.setAutoApprove ? session.getInfo().autoApprove : undefined;
  }
}
