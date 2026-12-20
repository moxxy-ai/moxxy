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

it('validates v2 measurements, including tool identity, unit limits and model allowlists', () => {
  const check = (name: string, data: unknown) => parseAnalyticsBatch({ events: [{ ...base, name, data, version: 2 }] }).ok;
  const tool = { tool: 'terminal', operation: 'run', outcome: 'success', durationMs: 25 };
  expect(check('desktop_tool', tool)).toBe(true);
  expect(check('desktop_tool', { ...tool, command: 'secret' })).toBe(false);
  expect(check('desktop_tool', { ...tool, tool: 'unrelated' })).toBe(false);
  expect(check('desktop_tool', { ...tool, durationMs: -1 })).toBe(false);
  expect(check('desktop_model', { model: 'private', provider: 'custom', effort: 'high' })).toBe(false);
  expect(check('desktop_view', { view: 'settings' })).toBe(true);
  expect(check('desktop_view', { view: 'settings', query: 'secret' })).toBe(false);
  expect(check('desktop_first_launch', tool)).toBe(false);
});

it('accepts timing for approved models and only closed palette categories', () => {
  const valid = (name:string, data:unknown) => parseAnalyticsBatch({ events:[{...base,version:2,name,data}] }).ok;
  expect(valid('desktop_model',{provider:'openai',model:'gpt-5.5',family:'gpt',effort:'default',outcome:'success',durationMs:15,firstTokenMs:4})).toBe(true);
  expect(valid('desktop_action',{action:'palette_select',category:'command',outcome:'success'})).toBe(true);
  expect(valid('desktop_action',{action:'palette_select',category:'private',outcome:'success'})).toBe(false);
});

it('accepts only closed execution and connection labels and still reads older model events', () => {
  const valid = (data: object) => parseAnalyticsBatch({ events: [{...base, name: 'desktop_model', version: 2, data}] }).ok;
  const old = { provider: 'openai', model: 'gpt-5.5', family: 'gpt', effort: 'default', outcome: 'success', durationMs: 1 };
  expect(valid(old)).toBe(true);
  const api = { ...old, model: 'gpt-4.1', harness: 'moxxy', connection: 'api', authKind: 'api-key', effort: 'off' };
  expect(valid(api)).toBe(true);
  for (const key of ['authKind', 'connection', 'harness', 'effort', 'provider', 'model', 'account', 'token']) {
    expect(valid({ ...api, [key]: 'private input' })).toBe(false);
  }
});
