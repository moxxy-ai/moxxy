import { expect, it } from 'vitest';
import { accountLimit, turnLimit } from './usage.js';

function usage(remaining: number) {
  return JSON.stringify({ status: 'SUCCESS', command: { name: 'usage', data: { groups: [
    { name: 'Claude/GPT', buckets: [{ remaining_fraction: 0 }] },
    { name: 'Gemini', buckets: [
      { window: '5h', remaining_fraction: 0.7, reset_time: '1970-01-01T00:00:00Z' },
      { window: 'weekly', remaining_fraction: remaining, reset_time: '2030-01-01T00:00:00Z' },
    ] },
  ] } } });
}

it('reports the most constrained Gemini window without mixing in other model quotas', () => {
  expect(accountLimit(usage(0.9), 'gemini-pro')).toEqual({ state: 'ok', usedPercent: 30, windowMinutes: 300 });
  expect(accountLimit(usage(0.1), 'gemini-pro')).toEqual({ state: 'near', usedPercent: 90, windowMinutes: 10080, resetsAt: Date.UTC(2030, 0, 1) });
  expect(accountLimit(usage(0), 'gemini-flash')?.state).toBe('reached');
  expect(accountLimit(usage(0.001), 'gemini-flash')?.state).toBe('near');
});

it('keeps the explicit CLI quota refusal at 100% when the weekly usage snapshot lags behind', () => {
  const message = '\n⚠ Individual quota reached. Please upgrade your subscription to increase your limits. Resets in 166h4m38s.\n';
  const stale = accountLimit(usage(0.0001032), 'gemini-flash');
  expect(stale).toMatchObject({ state: 'near', usedPercent: 99 });
  expect(turnLimit(stale, { message, hasUsage: false })).toEqual({
    state: 'reached', usedPercent: 100, windowMinutes: 10080, resetsAt: Date.UTC(2030, 0, 1),
  });
  expect(turnLimit(undefined, { message, hasUsage: false })).toEqual({ state: 'reached', usedPercent: 100 });
  expect(turnLimit(stale, { message, hasUsage: true })).toBe(stale);
  expect(turnLimit(stale, { message: 'Example: ' + message, hasUsage: false })).toBe(stale);
  const renewed = accountLimit(usage(0.9), 'gemini-flash');
  expect(turnLimit(renewed, { message: 'Ready', hasUsage: true })).toBe(renewed);
});

it('does not invent a limit for unknown models or invalid responses', () => {
  expect(accountLimit(usage(0), 'another-model')).toBeUndefined();
  for (const text of ['error', '{}', usage(0).replace('SUCCESS', 'ERROR')]) expect(accountLimit(text, 'gemini-pro')).toBeUndefined();
});
