/**
 * A server's rejection of a request for being too big for the model's window.
 * The sizes, when the server gives them, are the truth about that request:
 * Moxxy's own estimate is what failed to see it coming.
 */
export interface ContextOverflow {
  /** Tokens the rejected request held, as the server counted them. */
  readonly requestedTokens?: number;
  /** Tokens the server accepts. */
  readonly limitTokens?: number;
}

/**
 * Providers phrase "too big for the context window" many ways (OpenAI "maximum
 * context length is N tokens", Anthropic "prompt is too long", llama.cpp
 * "exceeds the available context size", the runner's own "input exceeds context
 * window"), and it usually arrives as a non-retryable 400.
 */
const CONTEXT_OVERFLOW_PATTERNS: ReadonlyArray<RegExp> = [
  /context[\s_-]{0,2}(window|length)/i,
  /maximum context/i,
  /context_length_exceeded/i,
  /exceeds?\b[^.]{0,24}context/i,
  /input[^.]{0,24}(exceeds|too long|too large|too many)/i,
  /too many (input )?tokens/i,
  /prompt is too long/i,
  /reduce the length/i,
];

export function isContextOverflowError(message: string): boolean {
  return CONTEXT_OVERFLOW_PATTERNS.some((re) => re.test(message));
}

/** Phrasings that carry both sizes, with which capture group holds which. */
const SIZE_PATTERNS: ReadonlyArray<{ readonly re: RegExp; readonly requested: 1 | 2; readonly limit: 1 | 2 }> = [
  // llama.cpp: "request (65663 tokens) exceeds the available context size (65536 tokens)"
  { re: /request \((\d+) tokens\) exceeds the available context size \((\d+) tokens\)/i, requested: 1, limit: 2 },
  // Anthropic: "prompt is too long: 250000 tokens > 200000 maximum"
  { re: /prompt is too long:\s*(\d+) tokens\s*>\s*(\d+)/i, requested: 1, limit: 2 },
  // OpenAI Chat Completions: "maximum context length is 128000 tokens. However, your messages resulted in 130500 tokens"
  { re: /maximum context length is (\d+) tokens[\s\S]*?resulted in (\d+) tokens/i, requested: 2, limit: 1 },
];

/**
 * Read a context-overflow rejection: `null` when the error is about something
 * else, `{}` when it is an overflow whose sizes the server did not give, and the
 * sizes when it did.
 */
export function parseContextOverflow(message: string): ContextOverflow | null {
  if (!isContextOverflowError(message)) return null;
  for (const { re, requested, limit } of SIZE_PATTERNS) {
    const match = re.exec(message);
    if (!match) continue;
    const requestedTokens = Number(match[requested]);
    const limitTokens = Number(match[limit]);
    if (Number.isSafeInteger(requestedTokens) && Number.isSafeInteger(limitTokens)) {
      return { requestedTokens, limitTokens };
    }
  }
  return {};
}
