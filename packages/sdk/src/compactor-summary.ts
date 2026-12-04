import { parseContextOverflow, type ContextOverflow } from './context-overflow.js';
import type { LLMProvider } from './provider.js';

/**
 * Ask the session's own provider to write a summary of a digest.
 *
 * Shared by every compactor that compresses history with the model rather than
 * by truncation, because the CONTRACT here is subtle enough that a second copy
 * would drift:
 *
 *  - No provider / no model / an empty or failed completion → `null`, so the
 *    caller can degrade to an honest, clearly-labeled truncation.
 *  - A rejection for size is not a failure yet: the request is sent again with
 *    less of the digest, a bounded number of times.
 *  - A turn CANCELLATION is NOT a failure: it re-throws, because degrading to a
 *    lossy digest would silently rewrite history the user is abandoning. The
 *    signal is checked before the call, on every streamed event, and again in
 *    the catch (a provider that swallows the abort still yields an `error`
 *    event, which is the cancellation when the signal has fired).
 */
export interface ProviderSummaryOptions {
  /** System prompt describing what kind of summary to write. */
  readonly system: string;
  /** Wrap the (possibly truncated) digest into the user message text. */
  readonly prompt: (digest: string) => string;
  /** Hard ceiling on digest chars sent upstream; the middle is dropped. */
  readonly maxInputChars: number;
  /** Output budget for the summary. */
  readonly maxTokens: number;
  readonly provider?: LLMProvider;
  readonly model?: string;
  readonly signal?: AbortSignal;
}

/** Summary requests tried before giving up; each one sends less of the digest. */
const MAX_SUMMARY_ATTEMPTS = 5;
/** Below this much material a summary says nothing the caller could use. */
const MIN_SUMMARY_INPUT_CHARS = 500;
/** Margin under the server's own ratio, since the instructions ride along too. */
const OVERFLOW_SHRINK_MARGIN = 0.8;

export async function summarizeWithProvider(
  digest: string,
  opts: ProviderSummaryOptions,
): Promise<string | null> {
  const provider = opts.provider;
  if (!provider) return null;
  // Already cancelled before we even start; don't fabricate a fallback digest.
  if (opts.signal?.aborted) throwAbort();
  const model = opts.model ?? provider.models[0]?.id;
  if (!model) return null;
  // The material can itself be too big for the window. The server says so and,
  // usually, by how much: send less (the middle of the digest goes first) and
  // ask again, a bounded number of times.
  let budget = Math.min(opts.maxInputChars, digest.length);
  for (let attempt = 0; attempt < MAX_SUMMARY_ATTEMPTS; attempt++) {
    const outcome = await requestSummary(provider, model, truncateMiddle(digest, budget), opts);
    if (outcome.kind === 'done') return outcome.text;
    const next = Math.max(MIN_SUMMARY_INPUT_CHARS, smallerInput(budget, outcome.overflow));
    if (next >= budget) return null;
    budget = next;
  }
  return null;
}

type SummaryOutcome =
  | { readonly kind: 'done'; readonly text: string | null }
  | { readonly kind: 'too_big'; readonly overflow: ContextOverflow };

async function requestSummary(
  provider: LLMProvider,
  model: string,
  input: string,
  opts: ProviderSummaryOptions,
): Promise<SummaryOutcome> {
  try {
    let out = '';
    for await (const event of provider.stream({
      model,
      system: opts.system,
      messages: [{ role: 'user', content: [{ type: 'text', text: opts.prompt(input) }] }],
      maxTokens: opts.maxTokens,
      ...(opts.signal ? { signal: opts.signal } : {}),
    })) {
      // Stop consuming (and accumulating `out`) the moment the turn is
      // cancelled, even if the provider keeps yielding, so the caller's final
      // abort gate then no-ops rather than rewriting abandoned history.
      if (opts.signal?.aborted) throwAbort();
      if (event.type === 'text_delta') out += event.delta;
      if (event.type === 'error') {
        // An `error` event during an aborted turn is the cancellation, not a
        // transient provider failure, so propagate rather than degrade.
        if (opts.signal?.aborted) throwAbort();
        const overflow = parseContextOverflow(event.message);
        return overflow ? { kind: 'too_big', overflow } : { kind: 'done', text: null };
      }
    }
    const trimmed = out.trim();
    return { kind: 'done', text: trimmed.length > 0 ? trimmed : null };
  } catch (err) {
    // Distinguish a user/turn cancellation (re-throw) from a transient provider
    // failure (fall back). Re-throw if the thrown error is an abort OR the
    // signal fired mid-stream.
    if (isAbort(err) || opts.signal?.aborted) throw err instanceof Error ? err : abortError();
    const overflow = parseContextOverflow(err instanceof Error ? err.message : String(err));
    return overflow ? { kind: 'too_big', overflow } : { kind: 'done', text: null };
  }
}

/** Digest chars for the next try: scaled by the server's sizes when it gave them, else halved. */
function smallerInput(chars: number, overflow: ContextOverflow): number {
  const { requestedTokens, limitTokens } = overflow;
  if (requestedTokens !== undefined && limitTokens !== undefined && requestedTokens > 0) {
    return Math.floor(chars * (limitTokens / requestedTokens) * OVERFLOW_SHRINK_MARGIN);
  }
  return Math.floor(chars / 2);
}

/** Head+tail window of `text`, with the dropped middle called out. */
export function truncateMiddle(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const half = Math.floor(maxChars / 2);
  return `${text.slice(0, half)}\n[... digest truncated ...]\n${text.slice(-half)}`;
}

export function isAbort(err: unknown): boolean {
  return err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError');
}

export function abortError(message = 'compaction aborted'): Error {
  const e = new Error(message);
  e.name = 'AbortError';
  return e;
}

function throwAbort(): never {
  throw abortError();
}
