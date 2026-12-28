import type { WindowChats } from '@moxxy/desktop-ipc-contract';
import type { CommandBus } from '@moxxy/desktop-ipc-contract/bus';
import { pendingAsks } from '../ask-broker';
import type { RunnerPool } from '../runner-pool';
import { ChatUse } from './chat-use';
import { chatsWithJobs } from './jobs';
import { neededBy, OpenWindows } from './open-windows';

const UNUSED_FOR_MS = 15 * 60_000;
const LOOK_EVERY_MS = 30_000;

export interface IdleChatsOptions {
  /** How long a chat must be unused before its process may end. */
  readonly afterMs?: number;
  readonly everyMs?: number;
}

/**
 * Takes the processes back from chats nobody uses. What runs in a chat its own process
 * knows, and it has the last word ({@link RunnerPool.release}). Here is what only the app
 * can tell: when a chat was last used, what its windows need, which questions are open and
 * which chats have jobs.
 */
export class IdleChats {
  private readonly use: ChatUse;
  private readonly windows: OpenWindows;
  private round: Promise<void> | null = null;

  constructor(
    private readonly pool: RunnerPool,
    private readonly options: IdleChatsOptions = {},
  ) {
    this.use = new ChatUse(pool);
    this.windows = new OpenWindows(this.use);
  }

  /** The same bus, on which a command for a chat is a use of it for as long as it runs. */
  watch(bus: CommandBus): CommandBus {
    return this.use.counting(bus);
  }

  /** Until the window has said what it does with chats, it may need any. Call the returned function when it closes. */
  windowOpened(window: WindowChats['window']): () => void {
    this.windows.opened(window);
    return () => this.windows.closed(window);
  }

  /** A chat a window needs gets a process again if it gave its own back. */
  windowSays(report: WindowChats): void {
    this.windows.says(report);
    for (const id of neededBy(report)) void this.pool.bringBack(id).catch(() => undefined);
  }

  /** Look every half minute until the returned function is called. */
  start(): () => void {
    // What cannot be told in one round may be in the next.
    const timer = setInterval(() => void this.look().catch(() => undefined), this.options.everyMs ?? LOOK_EVERY_MS);
    timer.unref();
    return () => clearInterval(timer);
  }

  /** One round, never two at once. Rejects, and ends nothing, when it cannot be told which chats have jobs. */
  look(): Promise<void> {
    this.round ??= this.lookAround().finally(() => {
      this.round = null;
    });
    return this.round;
  }

  private async lookAround(): Promise<void> {
    const jobs = await chatsWithJobs();
    for (const id of jobs) await this.pool.bringBack(id);
    // One after another: after a night of sleep every chat is due at once.
    for (const { id } of this.pool.list()) {
      if (this.isNeeded(id, jobs)) continue;
      const answer = await this.pool.release(id);
      // What works in it may take hours: ask again only after it was left alone as long once more.
      if (answer.kind === 'stays') this.use.note(id);
    }
  }

  private isNeeded(id: string, jobs: ReadonlySet<string>): boolean {
    return (
      this.use.unusedFor(id) < (this.options.afterMs ?? UNUSED_FOR_MS) ||
      this.windows.mayNeed(id) ||
      pendingAsks().some(({ workspaceId }) => workspaceId === id) ||
      jobs.has(id)
    );
  }
}
