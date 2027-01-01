import type { CodexUserInput } from './protocol.js';

/** What Codex may do in a turn before it puts the message into its conversation: run the person's hooks, shorten its context. */
const BEFORE_THE_MESSAGE: ReadonlySet<string> = new Set(['contextCompaction', 'hookPrompt']);

/**
 * What Codex was sent and may not have yet. It accepts a message first and puts
 * it into its conversation later; a Stop in between leaves it out for good.
 * That Codex has it shows in its own report of the message (`userMessage`), or
 * in a turn that ran to its end.
 */
export class SentToCodex {
  private waiting: Array<{ readonly text: string | undefined; readonly onTaken: () => void }> = [];
  private working = false;

  /** `text` tells the message from others in what Codex reports. Without one (a goal, a picture) any work in the turn shows that Codex has it. */
  add(text: string | undefined, onTaken: () => void): void {
    this.waiting.push({ text, onTaken });
  }

  /** Whether Codex has begun with what the turn is about. */
  get atWork(): boolean {
    return this.working;
  }

  turnStarted(): void {
    this.working = false;
  }

  /** An item of the turn, begun or done. */
  sawItem(item: { readonly type?: unknown; readonly content?: unknown }): void {
    if (typeof item.type !== 'string' || BEFORE_THE_MESSAGE.has(item.type)) return;
    this.working = true;
    const texts = item.type === 'userMessage' ? textsOf(item.content) : [];
    this.take(({ text }) => text === undefined || texts.includes(text));
  }

  turnCompleted(): void {
    this.working = true;
    this.take(() => true);
  }

  /** Moxxy's turn is over: what Codex did not take by now, it never will. */
  clear(): void {
    this.waiting = [];
  }

  private take(has: (sent: { readonly text: string | undefined }) => boolean): void {
    const taken = this.waiting.filter(has);
    this.waiting = this.waiting.filter((sent) => !taken.includes(sent));
    for (const { onTaken } of taken) onTaken();
  }
}

function textsOf(content: unknown): string[] {
  return Array.isArray(content) ? (content as CodexUserInput[]).flatMap((part) => (part.type === 'text' ? [part.text] : [])) : [];
}
