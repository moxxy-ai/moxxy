/**
 * AI SDK / Gateway errors → Moxxy's `error` event. The harness decides about
 * retrying from `retryable` and recognises a context overflow by its text, so
 * the vendor's own message is kept.
 */
import { toFriendlyError, type ProviderEvent } from '@moxxy/sdk';
import { AI_GATEWAY_KEY_NAME, AI_GATEWAY_PROVIDER } from './constants.js';

type ErrorEvent = Extract<ProviderEvent, { type: 'error' }>;

export const ABORTED_EVENT: ErrorEvent = { type: 'error', message: 'aborted', retryable: false };

/** The AI SDK's `APICallError` and the Gateway's errors both carry these. */
function statusOf(err: unknown): { statusCode?: number; isRetryable?: boolean } {
  if (typeof err !== 'object' || err === null) return {};
  const { statusCode, isRetryable } = err as { statusCode?: unknown; isRetryable?: unknown };
  return {
    ...(typeof statusCode === 'number' ? { statusCode } : {}),
    ...(typeof isRetryable === 'boolean' ? { isRetryable } : {}),
  };
}

export function toErrorEvent(err: unknown, signal?: AbortSignal): ErrorEvent {
  if (signal?.aborted || (err instanceof Error && err.name === 'AbortError')) return ABORTED_EVENT;
  const { statusCode, isRetryable } = statusOf(err);
  if (statusCode === 403) {
    // A 403 is about the Vercel account (card check, plan), not the key, which
    // a 401 reports: keep Vercel's own reason so the person knows what to fix.
    const reason = err instanceof Error ? err.message.split('\n')[0]?.trim() : '';
    return {
      type: 'error',
      message:
        `AI Gateway refused the request (403)${reason ? `: ${reason}` : '.'} ` +
        'Check the account in the Vercel dashboard under AI Gateway.',
      retryable: false,
    };
  }
  if (statusCode === 401) {
    // The AI SDK's own text guesses at OIDC tokens and `vercel link`, which do
    // not apply: Moxxy always sends the key from the vault.
    return {
      type: 'error',
      message:
        `AI Gateway refused the key (${statusCode}). Check ${AI_GATEWAY_KEY_NAME} in the vault; ` +
        'keys are made in the Vercel dashboard under AI Gateway → API Keys.',
      retryable: false,
    };
  }
  const friendly = toFriendlyError(err, { provider: AI_GATEWAY_PROVIDER });
  return { type: 'error', message: friendly.message, retryable: isRetryable ?? friendly.retryable };
}
