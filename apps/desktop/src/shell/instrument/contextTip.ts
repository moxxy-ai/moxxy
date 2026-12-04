import type { ContextUsage } from '@moxxy/client-core';

type ContextReading = Pick<
  ContextUsage,
  'contextTokens' | 'contextWindow' | 'contextEstimated' | 'nextRequestTokens' | 'rejected'
>;

/**
 * The precise reading, for the gauge's hover. Two sizes are kept apart because
 * both can be true at once for different requests: what the provider measured
 * for the last request it accepted, and what Moxxy expects the next one to be
 * (a big tool result sits between them). After a compaction the first is
 * Moxxy's estimate until the provider measures again, and a rejection shows the
 * sizes the server gave.
 */
export function contextTip(fraction: number, reading: ContextReading): string {
  const parts = [`${Math.round(fraction * 100)}% of the context window`];
  const { contextTokens: used, contextWindow: window } = reading;
  if (used != null && window != null) {
    const label = reading.contextEstimated ? 'estimate' : 'last measured';
    parts.push(`${label} ${used.toLocaleString()} / ${window.toLocaleString()} tokens`);
  }
  if (reading.nextRequestTokens != null) {
    parts.push(`next request ~${reading.nextRequestTokens.toLocaleString()}`);
  }
  const rejected = reading.rejected;
  if (rejected) {
    const { requestedTokens, limitTokens } = rejected;
    parts.push(
      requestedTokens !== undefined && limitTokens !== undefined
        ? `rejected ${requestedTokens.toLocaleString()} / ${limitTokens.toLocaleString()} by the server`
        : 'last request rejected by the server as too big',
    );
  }
  return parts.join(' · ');
}
