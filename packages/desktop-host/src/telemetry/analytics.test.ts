/**
 * The analytics recorder over the REAL prefs and analytics files in a temp
 * `MOXXY_HOME`, sending to a REAL local HTTP receiver that stands in for the
 * telemetry relay (the one external boundary).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { AnalyticsEvent } from '@moxxy/desktop-ipc-contract/telemetry';
import { removeDirSync } from '@moxxy/vitest-preset/fs';
import {
  configureAnalytics,
  flushAnalytics,
  recordActivity,
  recordFeatureUsed,
  recordTaskCompleted,
  startAnalytics,
  MAX_QUEUED_EVENTS,
} from './analytics';
import { updatePrefs } from '../prefs';
import { answerPrivacyNotice, updatePrivacy } from './privacy';

interface Receiver {
  readonly url: string;
  readonly batches: AnalyticsEvent[][];
  status: number;
  /** Hold every answer until released. */
  hold: boolean;
  release: () => void;
  close: () => Promise<void>;
}

async function startReceiver(port = 0): Promise<Receiver> {
  const batches: AnalyticsEvent[][] = [];
  const waiting: Array<() => void> = [];
  const server: Server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk: Buffer) => (body += chunk.toString()));
    req.on('end', () => {
      const answer = (): void => {
        if (receiver.status < 300) batches.push((JSON.parse(body) as { events: AnalyticsEvent[] }).events);
        res.writeHead(receiver.status, { 'content-type': 'application/json' }).end('{}');
      };
      if (receiver.hold) waiting.push(answer);
      else answer();
    });
  });
  const receiver: Receiver = {
    url: '',
    batches,
    status: 202,
    hold: false,
    release: () => {
      for (const go of waiting.splice(0)) go();
    },
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
  (receiver as { url: string }).url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/events`;
  return receiver;
}

let home: string;
let originalHome: string | undefined;
let receiver: Receiver;
let now: Date;

const analyticsFile = (): string => path.join(home, 'desktop', 'analytics.json');
const sent = (): AnalyticsEvent[] => receiver.batches.flat();
const names = (): string[] => sent().map((event) => event.name);

function configure(endpoint: string | null = receiver.url): void {
  configureAnalytics({ endpoint, appVersion: '0.54.1', platform: 'darwin', arch: 'arm64', now: () => now, autoFlush: false });
}

beforeEach(async () => {
  home = mkdtempSync(path.join(os.tmpdir(), 'analytics-'));
  originalHome = process.env.MOXXY_HOME;
  process.env.MOXXY_HOME = home;
  now = new Date('2026-12-17T10:00:00.000Z');
  receiver = await startReceiver();
  configure();
});

afterEach(async () => {
  configureAnalytics(null);
  receiver.release();
  await receiver.close();
  if (originalHome === undefined) delete process.env.MOXXY_HOME;
  else process.env.MOXXY_HOME = originalHome;
  removeDirSync(home);
});

describe('before the person chose', () => {
  it('records and sends nothing', async () => {
    await recordActivity();
    await recordTaskCompleted();
    await recordFeatureUsed('voice');

    expect(await flushAnalytics()).toBe('off');
    expect(receiver.batches).toEqual([]);
    expect(existsSync(analyticsFile())).toBe(false);
  });
});

describe('a choice made in Settings', () => {
  it('answers the analytics notice too, so it is not asked again', async () => {
    expect((await updatePrivacy({ basicAnalytics: true })).noticeAnswered).toBe(true);
    expect((await updatePrivacy({ basicAnalytics: false })).noticeAnswered).toBe(true);
  });
});

describe('with the essential data on', () => {
  it('marks the start of measurement and the active day when turned on', async () => {
    await updatePrivacy({ basicAnalytics: true });

    expect(await flushAnalytics()).toBe('sent');

    expect(names()).toEqual(['desktop_first_launch', 'desktop_active_day']);
    const installId = (JSON.parse(readFileSync(analyticsFile(), 'utf8')) as { installId: string }).installId;
    expect(sent()[0]).toMatchObject({ installId, appVersion: '0.54.1', platform: 'darwin', arch: 'arm64', occurredAt: now.toISOString() });
    expect(Object.keys(sent()[0] ?? {}).sort()).toEqual(['appVersion', 'arch', 'id', 'installId', 'name', 'occurredAt', 'platform']);
  });

  it('counts one active day per UTC day, however often Moxxy starts', async () => {
    await answerPrivacyNotice({ basicAnalytics: true });
    await recordActivity();
    await recordActivity();
    now = new Date('2026-12-17T23:59:00.000Z');
    await recordActivity();
    now = new Date('2026-12-18T00:01:00.000Z');
    await recordActivity();
    await flushAnalytics();

    expect(names()).toEqual(['desktop_first_launch', 'desktop_active_day', 'desktop_active_day']);
  });

  it('sends one event per completed task', async () => {
    await updatePrivacy({ basicAnalytics: true });
    await recordTaskCompleted();
    await recordTaskCompleted();
    await flushAnalytics();

    expect(names().filter((name) => name === 'desktop_task_completed')).toHaveLength(2);
  });

  it('counts features only with feature usage on', async () => {
    await updatePrivacy({ basicAnalytics: true });
    await recordFeatureUsed('voice');
    await updatePrivacy({ featureUsage: true });
    await recordFeatureUsed('attachment');
    await flushAnalytics();

    expect(sent().filter((event) => event.name === 'desktop_feature_used').map((event) => event.feature)).toEqual(['attachment']);
  });

  it('keeps events through a network outage and sends each once, under the same id, when it is back', async () => {
    const url = receiver.url;
    await receiver.close();
    await updatePrivacy({ basicAnalytics: true });
    await recordTaskCompleted();

    expect(await flushAnalytics()).toBe('failed');
    const queued = (JSON.parse(readFileSync(analyticsFile(), 'utf8')) as { queue: AnalyticsEvent[] }).queue.map((e) => e.id);
    expect(queued).toHaveLength(3);

    receiver = await startReceiver(Number(new URL(url).port));
    expect(await flushAnalytics()).toBe('sent');
    expect(sent().map((event) => event.id)).toEqual(queued);
    expect(await flushAnalytics()).toBe('nothing');
    expect(sent()).toHaveLength(3);
  });

  it('retries a busy relay later rather than dropping the events', async () => {
    await updatePrivacy({ basicAnalytics: true });
    receiver.status = 429;
    expect(await flushAnalytics()).toBe('failed');
    receiver.status = 202;
    expect(await flushAnalytics()).toBe('sent');
    expect(names()).toEqual(['desktop_first_launch', 'desktop_active_day']);
  });

  it('drops a batch the relay refuses as invalid, so it cannot block the queue', async () => {
    await updatePrivacy({ basicAnalytics: true });
    receiver.status = 400;
    expect(await flushAnalytics()).toBe('failed');
    receiver.status = 202;
    expect(await flushAnalytics()).toBe('nothing');
  });

  it('keeps the queue bounded and forgets events older than a week', async () => {
    await updatePrivacy({ basicAnalytics: true });
    for (let i = 0; i < MAX_QUEUED_EVENTS + 5; i += 1) await recordTaskCompleted();
    const queue = (): AnalyticsEvent[] => (JSON.parse(readFileSync(analyticsFile(), 'utf8')) as { queue: AnalyticsEvent[] }).queue;
    expect(queue()).toHaveLength(MAX_QUEUED_EVENTS);

    // Eight days later: only that day's active day and its task are left.
    now = new Date('2026-12-25T10:00:01.000Z');
    await recordTaskCompleted();
    expect(queue().map((event) => [event.name, event.occurredAt])).toEqual([
      ['desktop_active_day', now.toISOString()],
      ['desktop_task_completed', now.toISOString()],
    ]);
  });
});

describe('turning the essential data off', () => {
  it('sends nothing that was still waiting', async () => {
    await updatePrivacy({ basicAnalytics: true });
    await recordTaskCompleted();
    await updatePrivacy({ basicAnalytics: false });

    expect(await flushAnalytics()).toBe('off');
    expect(receiver.batches).toEqual([]);
    expect(existsSync(analyticsFile())).toBe(false);
  });

  it('cancels a send in flight and does not bring the data back', async () => {
    await updatePrivacy({ basicAnalytics: true });
    receiver.hold = true;
    const sending = flushAnalytics();
    await waitFor(() => receiver.hold && existsSync(analyticsFile()));
    await new Promise((resolve) => setTimeout(resolve, 30));

    await updatePrivacy({ basicAnalytics: false });
    receiver.release();

    expect(await sending).toBe('off');
    expect(existsSync(analyticsFile())).toBe(false);
  });
});

describe('without a relay configured', () => {
  it('queues nothing', async () => {
    configure(null);
    await updatePrivacy({ basicAnalytics: true });
    await recordTaskCompleted();

    expect(await flushAnalytics()).toBe('nothing');
    const state = JSON.parse(readFileSync(analyticsFile(), 'utf8')) as { queue?: unknown[] };
    expect(state.queue ?? []).toEqual([]);
  });
});

async function waitFor(check: () => boolean): Promise<void> {
  for (let i = 0; i < 100 && !check(); i += 1) await new Promise((resolve) => setTimeout(resolve, 5));
}

describe('at app launch', () => {
  it('counts the new day and sends it, with no other call', async () => {
    now = new Date('2026-12-16T10:00:00.000Z');
    await updatePrivacy({ basicAnalytics: true });
    expect(await flushAnalytics()).toBe('sent');

    startAnalytics({ endpoint: receiver.url, appVersion: '0.54.2', platform: 'darwin', arch: 'arm64' });

    await vi.waitFor(() => expect(names()).toEqual(['desktop_first_launch', 'desktop_active_day', 'desktop_active_day']));
    expect(sent()[2]).toMatchObject({ appVersion: '0.54.2' });
  });

  it('sends nothing when the person has not turned analytics on', async () => {
    startAnalytics({ endpoint: receiver.url, appVersion: '0.54.2', platform: 'darwin', arch: 'arm64' });

    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(receiver.batches).toEqual([]);
    expect(existsSync(analyticsFile())).toBe(false);
  });
});

it('removes queued feature usage on opt-out even if re-enabled before the next retry', async () => {
  await updatePrivacy({ basicAnalytics: true, featureUsage: true });
  await recordFeatureUsed('voice');
  await recordTaskCompleted();
  await updatePrivacy({ featureUsage: false });
  await updatePrivacy({ featureUsage: true });
  await recordFeatureUsed('attachment');
  expect(await flushAnalytics()).toBe('sent');
  expect(sent().map((event) => event.feature ?? event.name)).toEqual([
    'desktop_first_launch', 'desktop_active_day', 'desktop_task_completed', 'attachment',
  ]);
});

it('checks the current optional choice again before sending an older queue', async () => {
  await updatePrivacy({ basicAnalytics: true, featureUsage: true });
  await recordFeatureUsed('workflow_run');
  await updatePrefs({ analyticsFeatures: false });
  expect(await flushAnalytics()).toBe('sent');
  expect(sent().map((event) => event.name)).toEqual(['desktop_first_launch', 'desktop_active_day']);
});

it('drops unapproved fields and events from a different period before the queue leaves the computer', async () => {
  await updatePrivacy({ basicAnalytics: true });
  const state = JSON.parse(readFileSync(analyticsFile(), 'utf8'));
  const [first, day] = state.queue;
  state.queue = [{ ...first, prompt: 'private' }, { ...first, installId: first.id }, day];
  writeFileSync(analyticsFile(), JSON.stringify(state));
  expect(await flushAnalytics()).toBe('sent');
  expect(sent()).toEqual([day]);
});

it('keeps one cancellable delivery when the startup flush overlaps the next flush', async () => {
  await updatePrivacy({ basicAnalytics: true, featureUsage: true });
  await recordFeatureUsed('voice');
  await Promise.all([flushAnalytics(), flushAnalytics()]);
  expect(receiver.batches).toHaveLength(1);
  expect(names()).toEqual(['desktop_first_launch', 'desktop_active_day', 'desktop_feature_used']);
});
