import type { WindowChats } from '@moxxy/desktop-ipc-contract';
import type { ChatUse } from './chat-use';

type WindowName = WindowChats['window'];

/** What the open windows do with chats, as each of them said last. */
export class OpenWindows {
  private readonly said = new Map<WindowName, ReadonlySet<string> | 'nothing yet'>();

  constructor(private readonly use: Pick<ChatUse, 'note'>) {}

  opened(window: WindowName): void {
    if (!this.said.has(window)) this.said.set(window, 'nothing yet');
  }

  closed(window: WindowName): void {
    this.noteUse(window);
    this.said.delete(window);
  }

  /** What it needed was in use until now, what it needs is from now on. */
  says(report: WindowChats): void {
    this.noteUse(report.window);
    this.said.set(report.window, neededBy(report));
    this.noteUse(report.window);
  }

  /** A window that has said nothing yet may need any chat. */
  mayNeed(id: string): boolean {
    return [...this.said.values()].some((chats) => chats === 'nothing yet' || chats.has(id));
  }

  private noteUse(window: WindowName): void {
    const chats = this.said.get(window) ?? 'nothing yet';
    if (chats !== 'nothing yet') for (const id of chats) this.use.note(id);
  }
}

export function neededBy({ shown, waiting }: WindowChats): ReadonlySet<string> {
  return new Set(shown === null ? waiting : [shown, ...waiting]);
}
