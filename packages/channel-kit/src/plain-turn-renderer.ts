import { agentSessionReplacedNotice, type MoxxyEvent } from '@moxxy/sdk';
import { agentMarkupAsText } from '@moxxy/chat-model';

/**
 * Accumulate streamed assistant text from the event log into a single growing
 * snapshot — the minimal plain-text turn renderer for channels without a rich
 * frame format (Slack v1 and future thin adapters). `assistant_chunk` deltas
 * render live; the final `assistant_message` content (which supersedes the
 * streamed deltas for the same turn) wins so the last edit always carries the
 * complete reply. Why an agent goes on in a new session stands above it.
 */
export class PlainTurnRenderer {
  private streamed = '';
  private finalText: string | null = null;
  private notice: string | undefined;

  /** Returns true when the event changed the snapshot (schedule an edit). */
  accept(event: MoxxyEvent): boolean {
    if (event.type === 'assistant_chunk') {
      this.streamed += event.delta;
      return true;
    }
    if (event.type === 'provider_request' && this.streamed) {
      // A new request writes its reply from the start: words still unfinished are those of one that failed.
      this.streamed = '';
      return true;
    }
    if (event.type === 'assistant_message') {
      this.finalText = event.content;
      return true;
    }
    const notice = agentSessionReplacedNotice(event);
    if (notice === undefined) return false;
    this.notice = notice;
    return true;
  }

  snapshot(): string {
    // An agent's own markup reads as its plain meaning; while the answer
    // streams, markup still being written waits until it is complete.
    const text = this.finalText !== null ? agentMarkupAsText(this.finalText) : agentMarkupAsText(this.streamed, { streaming: true });
    return [this.notice, text.trim()].filter(Boolean).join('\n\n');
  }
}
