import type { CommandBus } from '@moxxy/desktop-ipc-contract/bus';
import type { RunnerPool } from '../runner-pool';

/** When each chat was last used: by something that happened in it, or by a command that names it. */
export class ChatUse {
  private readonly last = new Map<string, number>();
  /** How many commands run for a chat right now. */
  private readonly commands = new Map<string, number>();

  constructor(private readonly pool: RunnerPool) {
    const followed = new WeakSet<object>();
    pool.on('change', (id: string) => {
      this.note(id);
      const session = pool.get(id)?.remote();
      if (!session || followed.has(session)) return;
      followed.add(session);
      session.log.subscribe(() => this.note(id));
    });
  }

  note(id: string): void {
    this.last.set(id, Date.now());
  }

  /** By the clock on the wall, so the hours a computer slept count too. A chat nothing is known of counts as used now. */
  unusedFor(id: string): number {
    return this.commands.has(id) ? 0 : Date.now() - (this.last.get(id) ?? Date.now());
  }

  /** The same bus, on which a command for a chat is a use of it for as long as it runs. */
  counting(bus: CommandBus): CommandBus {
    return {
      handle: (channel, fn) =>
        bus.handle(channel, (...args) => {
          const id = chatOf(channel, args[0]);
          return id === undefined ? fn(...args) : this.during(id, () => fn(...args));
        }),
    };
  }

  private async during<T>(id: string, command: () => Promise<T>): Promise<T> {
    this.commands.set(id, (this.commands.get(id) ?? 0) + 1);
    try {
      // Its process may just agree to end, and a command that still reached it would be lost with it.
      await this.pool.asked(id);
      return await command();
    } finally {
      const others = (this.commands.get(id) ?? 1) - 1;
      if (others > 0) this.commands.set(id, others);
      else this.commands.delete(id);
      this.note(id);
    }
  }
}

/** The chat a command names; the commands on the list of chats call it `id`. */
function chatOf(channel: string, args: unknown): string | undefined {
  const { workspaceId, id } = (args ?? {}) as { readonly workspaceId?: string; readonly id?: string };
  return workspaceId ?? (channel.startsWith('sessions.') ? id : undefined);
}
