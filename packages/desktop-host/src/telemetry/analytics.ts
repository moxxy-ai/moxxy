/**
 * Records the approved analytics events and sends them to the telemetry relay.
 *
 * The person's choice is read from the prefs when an event is made and again
 * when it is sent, so nothing leaves after the essential data is turned off:
 * that also cancels a send in flight and removes the queue. Events wait in
 * `analytics.json` through a network outage, in a bounded queue that forgets
 * anything older than a week, and keep their random id on a retry so the relay
 * counts each once. Nothing here throws into the app: analytics that cannot
 * work never stops Moxxy from working.
 */

import { randomUUID } from 'node:crypto';
import {
  MAX_ANALYTICS_BATCH,
  parseAnalyticsBatch,
  type AnalyticsEvent,
  type AnalyticsEventName,
  type AnalyticsFeature,
} from '@moxxy/desktop-ipc-contract/telemetry';
import { createMutex } from '@moxxy/sdk';
import { readPrefs } from '../prefs';
import {
  clearAnalyticsState,
  newAnalyticsState,
  readAnalyticsState,
  writeAnalyticsState,
  type AnalyticsState,
} from './analytics-state';

/** The most events kept while they cannot be sent; the oldest go first. */
export const MAX_QUEUED_EVENTS = 500;
/** An event not sent within a week is dropped. */
const MAX_EVENT_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const SEND_TIMEOUT_MS = 15_000;
const FLUSH_DELAY_MS = 5_000;
const FIRST_RETRY_MS = 60_000;
const MAX_RETRY_MS = 30 * 60_000;

export interface AnalyticsConfig {
  /** The relay's `/v1/events` URL; null when this build has none. */
  readonly endpoint: string | null;
  readonly appVersion: string;
  readonly platform: NodeJS.Platform;
  readonly arch: string;
  readonly now?: () => Date;
  /** Send by itself a moment after an event, and retry after a failure. */
  readonly autoFlush?: boolean;
}

export type FlushResult = 'sent' | 'nothing' | 'failed' | 'off';

let config: AnalyticsConfig | null = null;
let inflight: AbortController | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let retryMs = FIRST_RETRY_MS;
const lock = createMutex();
// Serialize sends separately so an opt-out can still clear the file during a slow POST.
const delivery = createMutex();

const now = (): Date => config?.now?.() ?? new Date();
const essentialOn = (): boolean => readPrefs().analyticsBasic === true;
const featuresOn = (): boolean => readPrefs().analyticsFeatures === true;

export function configureAnalytics(next: AnalyticsConfig | null): void {
  config = next;
  if (timer) clearTimeout(timer);
  timer = null;
  retryMs = FIRST_RETRY_MS;
  if (!next) inflight?.abort();
}

function eventFor(state: AnalyticsState, name: AnalyticsEventName, feature?: AnalyticsFeature): AnalyticsEvent | null {
  if (!config) return null;
  const { platform, arch, appVersion } = config;
  if (platform !== 'darwin' && platform !== 'win32' && platform !== 'linux') return null;
  if (arch !== 'arm64' && arch !== 'x64') return null;
  return {
    id: randomUUID(),
    name,
    installId: state.installId,
    occurredAt: now().toISOString(),
    appVersion,
    platform,
    arch,
    ...(feature ? { feature } : {}),
  };
}

function eligible(queue: ReadonlyArray<AnalyticsEvent>): AnalyticsEvent[] {
  const oldest = now().getTime() - MAX_EVENT_AGE_MS;
  const features = featuresOn();
  return queue.filter((event) =>
    event && Date.parse(event.occurredAt) >= oldest && (features || event.name !== 'desktop_feature_used'),
  );
}

/** Add what this moment counts: the first launch of the period, today as an active day, and `extra`. */
async function record(extra: (state: AnalyticsState) => ReadonlyArray<AnalyticsEvent | null> = () => []): Promise<void> {
  try {
    await lock.run(async () => {
      if (!config?.endpoint || !essentialOn()) return;
      const state = readAnalyticsState() ?? newAnalyticsState(now());
      const today = now().toISOString().slice(0, 10);
      const added = [
        state.firstLaunchRecorded ? null : eventFor(state, 'desktop_first_launch'),
        state.lastActiveDay === today ? null : eventFor(state, 'desktop_active_day'),
        ...extra(state),
      ].filter((event): event is AnalyticsEvent => event !== null);
      const queue = [...eligible(state.queue), ...added].slice(-MAX_QUEUED_EVENTS);
      await writeAnalyticsState({ ...state, firstLaunchRecorded: true, lastActiveDay: today, queue });
    });
    schedule(FLUSH_DELAY_MS);
  } catch {
    /* analytics never breaks the app */
  }
}

/** Moxxy is in use: counts the first launch of the period and the day. */
export function recordActivity(): Promise<void> {
  return record();
}

/** A turn the person started finished without an error. */
export function recordTaskCompleted(): Promise<void> {
  return record((state) => [eventFor(state, 'desktop_task_completed')]);
}

/** The person used an approved feature; counted only with feature usage on. */
export async function recordFeatureUsed(feature: AnalyticsFeature): Promise<void> {
  if (!featuresOn()) return;
  return record((state) => (featuresOn() ? [eventFor(state, 'desktop_feature_used', feature)] : []));
}

/** Start a new measurement period with a new id, counting its start. */
export async function startAnalyticsPeriod(): Promise<void> {
  await lock.run(async () => {
    clearAnalyticsState();
    await writeAnalyticsState(newAnalyticsState(now()));
  });
  await recordActivity();
}

/** End the period: cancel a send in flight and remove the id and the queue. */
export async function endAnalyticsPeriod(): Promise<void> {
  inflight?.abort();
  if (timer) clearTimeout(timer);
  timer = null;
  await lock.run(async () => clearAnalyticsState());
}

/** Remove optional events now, even if the person turns them back on before the next retry. */
export async function stopFeatureUsage(): Promise<void> {
  inflight?.abort();
  await lock.run(async () => {
    const state = readAnalyticsState();
    if (state) await writeAnalyticsState({ ...state, queue: eligible(state.queue) });
  });
}

async function removeFromQueue(installId: string, ids: ReadonlySet<string>): Promise<void> {
  await lock.run(async () => {
    const state = readAnalyticsState();
    // A new period (or none) since the batch left: nothing of it to remove.
    if (!state || state.installId !== installId || !essentialOn()) return;
    await writeAnalyticsState({ ...state, queue: state.queue.filter((event) => !ids.has(event.id)) });
  });
}

type Batch = { readonly installId: string; readonly events: ReadonlyArray<AnalyticsEvent> };

async function nextBatch(): Promise<Batch | 'off' | 'nothing'> {
  return lock.run(async () => {
    if (!essentialOn()) {
      clearAnalyticsState();
      return 'off';
    }
    const state = readAnalyticsState();
    if (!config?.endpoint || !state) return 'nothing';
    // A previous build or a damaged file can leave data outside today's contract.
    const queue = eligible(state.queue).filter((event) =>
      event.installId === state.installId && parseAnalyticsBatch({ events: [event] }).ok,
    );
    if (queue.length !== state.queue.length) await writeAnalyticsState({ ...state, queue });
    if (queue.length === 0) return 'nothing';
    return { installId: state.installId, events: queue.slice(0, MAX_ANALYTICS_BATCH) };
  });
}

/** Send what is queued, batch by batch, while the essential data stays on. */
export function flushAnalytics(): Promise<FlushResult> {
  return delivery.run(sendQueued);
}

async function sendQueued(): Promise<FlushResult> {
  let sentAny = false;
  for (;;) {
    const batch = await nextBatch().catch(() => 'nothing' as const);
    if (batch === 'off') return 'off';
    if (batch === 'nothing') return sentAny ? 'sent' : 'nothing';
    if (!essentialOn()) return 'off';
    if (!featuresOn() && batch.events.some((event) => event.name === 'desktop_feature_used')) continue;
    const endpoint = config?.endpoint;
    if (!endpoint) return 'nothing';

    const controller = new AbortController();
    inflight = controller;
    const timeout = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS);
    let status: number;
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ events: batch.events }),
        signal: controller.signal,
      });
      status = response.status;
    } catch {
      status = 0;
    } finally {
      clearTimeout(timeout);
      if (inflight === controller) inflight = null;
    }

    if (!essentialOn()) return 'off';
    const ids = new Set(batch.events.map((event) => event.id));
    if (status >= 200 && status < 300) {
      await removeFromQueue(batch.installId, ids).catch(() => undefined);
      sentAny = true;
      continue;
    }
    // The relay refused the batch itself: sending it again cannot help.
    if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
      await removeFromQueue(batch.installId, ids).catch(() => undefined);
    }
    return 'failed';
  }
}

function schedule(delayMs: number): void {
  if (!config?.autoFlush || timer) return;
  timer = setTimeout(() => {
    timer = null;
    void flushAnalytics().then((result) => {
      if (result === 'failed') {
        schedule(retryMs);
        retryMs = Math.min(retryMs * 2, MAX_RETRY_MS);
      } else {
        retryMs = FIRST_RETRY_MS;
      }
    });
  }, delayMs);
  timer.unref?.();
}

/**
 * Start analytics for this launch: count Moxxy as in use (only when the
 * essential data is on) and send what an earlier launch left queued.
 */
export function startAnalytics(next: Omit<AnalyticsConfig, 'autoFlush' | 'now'>): void {
  configureAnalytics({ ...next, autoFlush: true });
  void recordActivity().then(() => flushAnalytics()).catch(() => undefined);
}
