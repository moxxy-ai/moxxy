import { describe, expect, it } from 'vitest';
import { MAX_ANALYTICS_BATCH, parseAnalyticsBatch, type AnalyticsEvent } from './telemetry.js';

const base: AnalyticsEvent = {
  id: '6f1c2a52-6f1e-4d5c-9a43-0c2f0f3c2a11',
  name: 'desktop_task_completed',
  installId: '0b6f7f9e-5a0d-4c55-8f7e-1d2a3b4c5d6e',
  occurredAt: '2026-12-17T10:00:00.000Z',
  appVersion: '0.54.1',
  platform: 'darwin',
  arch: 'arm64',
};

describe('the analytics event contract', () => {
  it('accepts each approved event', () => {
    for (const name of ['desktop_first_launch', 'desktop_active_day', 'desktop_task_completed'] as const) {
      expect(parseAnalyticsBatch({ events: [{ ...base, name }] }).ok).toBe(true);
    }
    expect(parseAnalyticsBatch({ events: [{ ...base, name: 'desktop_feature_used', feature: 'voice' }] }).ok).toBe(true);
  });

  it('rejects an unknown event name', () => {
    expect(parseAnalyticsBatch({ events: [{ ...base, name: 'desktop_clicked' }] }).ok).toBe(false);
  });

  it('rejects any field outside the contract, so nothing else can ride along', () => {
    for (const extra of [{ prompt: 'hello' }, { path: '/Users/me/file.txt' }, { email: 'a@b.c' }, { props: {} }]) {
      expect(parseAnalyticsBatch({ events: [{ ...base, ...extra }] }).ok, JSON.stringify(extra)).toBe(false);
    }
    expect(parseAnalyticsBatch({ events: [base], user: 'x' }).ok).toBe(false);
  });

  it('allows a feature only on a feature event, and only an approved one', () => {
    expect(parseAnalyticsBatch({ events: [{ ...base, feature: 'voice' }] }).ok).toBe(false);
    expect(parseAnalyticsBatch({ events: [{ ...base, name: 'desktop_feature_used' }] }).ok).toBe(false);
    expect(parseAnalyticsBatch({ events: [{ ...base, name: 'desktop_feature_used', feature: 'clipboard' }] }).ok).toBe(false);
  });

  it('takes ids only as random uuids and the version only as a version number', () => {
    expect(parseAnalyticsBatch({ events: [{ ...base, installId: 'user@example.com' }] }).ok).toBe(false);
    expect(parseAnalyticsBatch({ events: [{ ...base, id: 'retry-1' }] }).ok).toBe(false);
    expect(parseAnalyticsBatch({ events: [{ ...base, appVersion: '0.54.1 /Users/me' }] }).ok).toBe(false);
    expect(parseAnalyticsBatch({ events: [{ ...base, occurredAt: 'yesterday' }] }).ok).toBe(false);
  });

  it('accepts the pre-release and snapshot versions Moxxy ships', () => {
    for (const appVersion of ['0.54.1-next.3', '0.0.0-snapshot-20261217101500']) {
      expect(parseAnalyticsBatch({ events: [{ ...base, appVersion }] }).ok).toBe(true);
    }
  });

  it('bounds a batch', () => {
    expect(parseAnalyticsBatch({ events: [] }).ok).toBe(false);
    const many = Array.from({ length: MAX_ANALYTICS_BATCH + 1 }, () => base);
    expect(parseAnalyticsBatch({ events: many }).ok).toBe(false);
  });
});
