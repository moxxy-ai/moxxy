import { describe, expect, it } from 'vitest';
import { exceedsBudget } from './index.js';
import { replyReserve } from './compactor-helpers.js';

/**
 * When to make room. Production agents do not wait for the window to be full:
 * Codex compacts at 90% of the window, between the steps of one request, so
 * the next step still fits. Moxxy used to act only once the next request plus
 * the reply no longer fit, which on a local model meant compaction came too
 * late to help the running task.
 */
describe('exceedsBudget', () => {
  it('asks for room once the request reaches 90% of what is left after the reply', () => {
    // KERN: 65 536 window, 4 096 kept for the reply, 61 440 usable; 90% is 55 296.
    expect(exceedsBudget({ contextWindow: 65_536, estimatedTokens: 56_000, reserveForOutput: 4_096 })).toBe(true);
  });

  it('leaves a request below that alone', () => {
    expect(exceedsBudget({ contextWindow: 65_536, estimatedTokens: 50_000, reserveForOutput: 4_096 })).toBe(false);
  });

  it('always asks for room after the server rejected a request for its size', () => {
    expect(
      exceedsBudget({ contextWindow: 65_536, estimatedTokens: 1_000, reserveForOutput: 4_096, confirmedOverflow: {} }),
    ).toBe(true);
  });
});

describe('replyReserve', () => {
  it('keeps 4 096 tokens for the reply of a model that states no limit', () => {
    expect(replyReserve(0, 65_536)).toBe(4_096);
  });

  it('never gives a large output limit more than a tenth of the window', () => {
    // A 64K-output model on a 200K window would otherwise compact at under 70%.
    expect(replyReserve(64_000, 200_000)).toBe(20_000);
  });
});
