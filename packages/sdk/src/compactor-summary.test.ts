import { describe, expect, it } from 'vitest';
import { summarizeWithProvider, type LLMProvider, type ProviderEvent, type ProviderRequest } from './index.js';

/**
 * The summary request is a model call like any other, so the material sent to
 * be summarized can itself be too big for the window. The server says so; the
 * summarizer then sends less (dropping the middle of the digest) and asks again,
 * a bounded number of times, rather than giving up on the first rejection.
 *
 * The provider below stands in for the model server, the external boundary: it
 * measures a request at one token per two characters and rejects anything over
 * its window with llama.cpp's own message.
 */
class WindowedModel implements LLMProvider {
  readonly name = 'local';
  readonly models = [{ id: 'kern', contextWindow: 2_000, supportsTools: true, supportsStreaming: true }];
  readonly sizes: number[] = [];

  constructor(private readonly window: number) {}

  async *stream(req: ProviderRequest): AsyncIterable<ProviderEvent> {
    const chars = req.messages.reduce(
      (n, m) => n + m.content.reduce((k, b) => k + (b.type === 'text' ? b.text.length : 0), 0),
      req.system?.length ?? 0,
    );
    const tokens = Math.ceil(chars / 2);
    this.sizes.push(tokens);
    yield { type: 'message_start', model: req.model };
    if (tokens > this.window) {
      yield {
        type: 'error',
        message: `400 request (${tokens} tokens) exceeds the available context size (${this.window} tokens), try increasing it`,
        retryable: false,
      };
      return;
    }
    yield { type: 'text_delta', delta: 'Done: wrote notes.md. Next: count the words.' };
    yield { type: 'message_end', stopReason: 'end_turn' };
  }

  async countTokens(): Promise<number> {
    return 0;
  }
}

const options = (provider: LLMProvider) => ({
  system: 'Summarize the steps.',
  prompt: (d: string) => `Steps:\n\n${d}`,
  maxInputChars: 48_000,
  maxTokens: 200,
  provider,
  model: 'kern',
});

describe('summarizeWithProvider when the material does not fit the window', () => {
  it('sends less and asks again after the server rejects the summary request for its size', async () => {
    const model = new WindowedModel(2_000);

    const summary = await summarizeWithProvider('d'.repeat(6_000), options(model));

    expect(summary).toBe('Done: wrote notes.md. Next: count the words.');
    expect(model.sizes.length).toBeGreaterThanOrEqual(2);
    expect(model.sizes.at(-1)).toBeLessThanOrEqual(2_000);
    expect(model.sizes.at(-1)).toBeLessThan(model.sizes[0] ?? 0);
  });

  it('gives up after a bounded number of attempts instead of retrying forever', async () => {
    // A window no prompt fits in, not even the instructions alone.
    const model = new WindowedModel(1);

    const summary = await summarizeWithProvider('d'.repeat(6_000), options(model));

    expect(summary).toBeNull();
    expect(model.sizes.length).toBeGreaterThanOrEqual(2);
    expect(model.sizes.length).toBeLessThanOrEqual(6);
  });
});
