import { createHash } from 'node:crypto';
import { isWorkingScreenshot } from '@moxxy/sdk';

/**
 * The working screenshots Moxxy's tools lent an agent in one of its sessions,
 * remembered by content. An agent can report a lent picture again as the
 * result of a tool of its own (OpenCode runs Moxxy's tools inside `execute`);
 * that copy is as temporary as the screenshot it copies, and this tells it is one.
 *
 * Holds digests, not pictures, and only the latest `limit` of them.
 */
export class LentWorkingPictures {
  private readonly digests = new Set<string>();

  constructor(private readonly limit = 256) {}

  /** Remember every picture of `output` when it is a working screenshot. */
  note(output: unknown): void {
    if (!isWorkingScreenshot(output)) return;
    const { base64, moreImages } = output as { base64?: unknown; moreImages?: unknown };
    const more = Array.isArray(moreImages) ? moreImages.map((image) => (image as { base64?: unknown } | null)?.base64) : [];
    for (const data of [base64, ...more]) {
      if (typeof data !== 'string' || data === '') continue;
      const digest = digestOf(data);
      this.digests.delete(digest);
      this.digests.add(digest);
    }
    for (const oldest of this.digests) {
      if (this.digests.size <= this.limit) break;
      this.digests.delete(oldest);
    }
  }

  /** Whether `base64` is a picture of a working screenshot lent to the agent. */
  has(base64: string): boolean {
    return this.digests.has(digestOf(base64));
  }
}

const digestOf = (base64: string): string => createHash('sha256').update(base64).digest('hex');
