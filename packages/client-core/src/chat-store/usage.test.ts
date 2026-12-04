import { describe, expect, it } from 'vitest';
import { assertDefined, type MoxxyEvent } from '@moxxy/sdk';
import { EMPTY_USAGE, PER_CALL_CAP, recordUsage } from './usage.js';

type ProviderResponse = Extract<MoxxyEvent, { type: 'provider_response' }>;

let n = 0;
function providerResponse(usage: Partial<ProviderResponse>): ProviderResponse {
  n += 1;
  return {
    type: 'provider_response',
    id: `e${n}`,
    seq: n,
    ts: n,
    sessionId: 's',
    turnId: 't',
    source: 'model',
    provider: 'p',
    model: 'm',
    ...usage,
  } as unknown as ProviderResponse;
}

describe('recordUsage', () => {
  it("shows the agent's context, not its whole turn's usage, as the size of the conversation", () => {
    const u = recordUsage(EMPTY_USAGE, providerResponse({ inputTokens: 2_000, cacheReadTokens: 1_498_000, outputTokens: 900, contextTokens: 154_000 }));
    assertDefined(u, 'a prompt-bearing call folds to a usage snapshot');

    expect(u.latestPrompt).toBe(154_000);
    expect(u.perCall).toEqual([154_000]);
    expect(u.totalCacheRead).toBe(1_498_000);
  });

  it('returns null (no re-render) for a usage-less response', () => {
    expect(recordUsage(EMPTY_USAGE, providerResponse({}))).toBeNull();
  });

  it('folds prompt + output token counts cumulatively', () => {
    let u = EMPTY_USAGE;
    const u1 = recordUsage(u, providerResponse({ inputTokens: 100, outputTokens: 20 }));
    assertDefined(u1, 'a prompt-bearing call folds to a usage snapshot');
    u = u1;
    const u2 = recordUsage(u, providerResponse({ inputTokens: 50, cacheReadTokens: 10, outputTokens: 5 }));
    assertDefined(u2, 'a prompt-bearing call folds to a usage snapshot');
    u = u2;
    expect(u.calls).toBe(2);
    expect(u.totalInput).toBe(150);
    expect(u.totalCacheRead).toBe(10);
    expect(u.totalOutput).toBe(25);
    // latestPrompt = input + cacheRead + cacheCreation of the last prompt-bearing call.
    expect(u.latestPrompt).toBe(60);
    expect(u.perCall).toEqual([100, 60]);
  });

  it('counts an output-only call without growing perCall', () => {
    let u = EMPTY_USAGE;
    const u1 = recordUsage(u, providerResponse({ inputTokens: 100 }));
    assertDefined(u1, 'a prompt-bearing call folds to a usage snapshot');
    u = u1;
    const beforeLen = u.perCall.length;
    const u2 = recordUsage(u, providerResponse({ outputTokens: 12 }));
    assertDefined(u2, 'an output-only call folds to a usage snapshot');
    u = u2;
    expect(u.calls).toBe(2);
    expect(u.totalOutput).toBe(12);
    // No prompt tokens → no new sparkline point, latestPrompt unchanged.
    expect(u.perCall.length).toBe(beforeLen);
    expect(u.latestPrompt).toBe(100);
  });

  it('caps perCall at PER_CALL_CAP (head-evict) while totals fold every call', () => {
    let u = EMPTY_USAGE;
    const calls = PER_CALL_CAP + 50;
    for (let i = 0; i < calls; i += 1) {
      // distinct prompt size per call so we can assert the retained window.
      const next = recordUsage(u, providerResponse({ inputTokens: i + 1 }));
      assertDefined(next, 'a prompt-bearing call folds to a usage snapshot');
      u = next;
    }
    // perCall is bounded; the OLDEST entries were evicted, newest kept.
    expect(u.perCall).toHaveLength(PER_CALL_CAP);
    expect(u.perCall[u.perCall.length - 1]).toBe(calls); // last prompt = calls
    expect(u.perCall[0]).toBe(calls - PER_CALL_CAP + 1); // first retained entry
    // Cumulative counters reflect ALL calls — trimming perCall is lossless.
    expect(u.calls).toBe(calls);
    const expectedTotal = (calls * (calls + 1)) / 2;
    expect(u.totalInput).toBe(expectedTotal);
    expect(u.latestPrompt).toBe(calls);
  });
});

/**
 * Two numbers, kept apart: what the provider measured for the last request it
 * accepted, and what Moxxy expects the next one to be. A tool result can make
 * the next request far bigger than the last measurement (97% measured, then a
 * 65 663 / 65 536 rejection), and right after a compaction no measurement exists
 * yet, so the meter shows an estimate until the provider measures again.
 */
describe('recordRequestForecast / recordContextOverflow', () => {
  const request = (estimatedInputTokens?: number) =>
    ({
      type: 'provider_request', id: 'r', seq: 1, ts: 1, sessionId: 's', turnId: 't', source: 'system',
      provider: 'local', model: 'kern', ...(estimatedInputTokens !== undefined ? { estimatedInputTokens } : {}),
    }) as unknown as Extract<MoxxyEvent, { type: 'provider_request' }>;
  const overflow = (contextOverflow: { requestedTokens?: number; limitTokens?: number }) =>
    ({
      type: 'error', id: 'x', seq: 2, ts: 2, sessionId: 's', turnId: 't', source: 'system', kind: 'retryable',
      message: '400 request (65663 tokens) exceeds the available context size (65536 tokens), try increasing it',
      contextOverflow,
    }) as unknown as Extract<MoxxyEvent, { type: 'error' }>;

  it('keeps the forecast of the next request beside the last measurement', async () => {
    const { recordRequestForecast } = await import('./usage.js');
    const measured = recordUsage(EMPTY_USAGE, providerResponse({ inputTokens: 155, cacheReadTokens: 63_452 }));
    assertDefined(measured, 'measured');

    const next = recordRequestForecast(measured, request(65_900));

    expect(next?.latestPrompt).toBe(63_607);
    expect(next?.nextRequestEstimate).toBe(65_900);
  });

  it('remembers the sizes the server gave when it rejected a request, until it measures one again', async () => {
    const { recordContextOverflow } = await import('./usage.js');
    const measured = recordUsage(EMPTY_USAGE, providerResponse({ inputTokens: 63_607 }));
    assertDefined(measured, 'measured');

    const rejected = recordContextOverflow(measured, overflow({ requestedTokens: 65_663, limitTokens: 65_536 }));
    expect(rejected?.rejected).toEqual({ requestedTokens: 65_663, limitTokens: 65_536 });

    assertDefined(rejected, 'rejected');
    const again = recordUsage(rejected, providerResponse({ inputTokens: 20_000 }));
    expect(again?.rejected).toBeNull();
  });

  it('starts with no forecast, no rejection and a measured (not estimated) reading', () => {
    expect(EMPTY_USAGE).toMatchObject({ nextRequestEstimate: null, rejected: null, latestPromptEstimated: false });
  });
});
