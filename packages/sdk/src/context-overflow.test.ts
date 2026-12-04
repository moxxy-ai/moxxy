import { describe, expect, it } from 'vitest';
import { isContextOverflowError, parseContextOverflow } from './index.js';

/**
 * When a server rejects a request for its size, the numbers it reports are the
 * truth about that request: Moxxy's own estimate missed it. Reading them lets the
 * loop compact against the real size and lets the UI show what the server said.
 */
describe('parseContextOverflow', () => {
  it('reads the sizes llama.cpp reports (as the OpenAI SDK prefixes the status)', () => {
    const message = '400 request (65663 tokens) exceeds the available context size (65536 tokens), try increasing it';
    expect(isContextOverflowError(message)).toBe(true);
    expect(parseContextOverflow(message)).toEqual({ requestedTokens: 65_663, limitTokens: 65_536 });
  });

  it('reads the sizes Anthropic reports', () => {
    expect(parseContextOverflow('prompt is too long: 250000 tokens > 200000 maximum')).toEqual({
      requestedTokens: 250_000,
      limitTokens: 200_000,
    });
  });

  it('reads the sizes OpenAI Chat Completions reports', () => {
    const message =
      "This model's maximum context length is 128000 tokens. However, your messages resulted in 130500 tokens. " +
      'Please reduce the length of the messages.';
    expect(parseContextOverflow(message)).toEqual({ requestedTokens: 130_500, limitTokens: 128_000 });
  });

  it('recognises an overflow that carries no sizes, such as the OpenAI Responses API', () => {
    expect(
      parseContextOverflow('Your input exceeds the context window of this model. Please adjust your input and try again.'),
    ).toEqual({});
  });

  it('is null for an error that is not about the context size', () => {
    expect(parseContextOverflow('429 rate limit reached for requests')).toBeNull();
  });
});
