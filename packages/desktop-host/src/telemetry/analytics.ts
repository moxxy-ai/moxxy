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
  type Measurement,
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

/** Wait for already queued recorder writes without posting events or adding a measurement. */
export function waitForAnalyticsWrites(): Promise<void> {
  return lock.run(() => undefined);
}

const now = (): Date => config?.now?.() ?? new Date();
const essentialOn = (): boolean => readPrefs().analyticsBasic === true;
const featuresOn = (): boolean => readPrefs().analyticsFeatures === true;

export function configureAnalytics(next: AnalyticsConfig | null): void {
  period++;
  resetActivity();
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
    version: 2,
    installId: state.installId,
    occurredAt: now().toISOString(),
    appVersion,
    platform,
    arch,
    ...(feature ? { feature } : {}),
  };
}

const basic = new Set<AnalyticsEventName>([
  'desktop_first_launch', 'desktop_active_day', 'desktop_task_completed', 'desktop_session',
  'desktop_active_time', 'desktop_activation', 'desktop_launch', 'desktop_task', 'desktop_setup',
]);

/**
 * Keep at most {@link MAX_QUEUED_EVENTS}. Optional measurements go first, oldest
 * first, so a long offline stretch or a busy task never pushes out the start of
 * measurement, the active days or the finished tasks.
 */
function bounded(queue: AnalyticsEvent[]): AnalyticsEvent[] {
  let excess = queue.length - MAX_QUEUED_EVENTS;
  if (excess <= 0) return queue;
  const kept = queue.filter((event) => basic.has(event.name) || excess-- <= 0);
  return kept.slice(-MAX_QUEUED_EVENTS);
}

function eligible(queue: ReadonlyArray<AnalyticsEvent>): AnalyticsEvent[] {
  const oldest = now().getTime() - MAX_EVENT_AGE_MS;
  const features = featuresOn();
  return queue.filter((event) =>
    event && Date.parse(event.occurredAt) >= oldest && (features || basic.has(event.name)),
  );
}

let period = 0;
let optionalPeriod = 0;

/** Long operations cannot straddle two grants, even after an off/on cycle. */
export function consentAtStart() {
  const grant = period;
  const optionalGrant = optionalPeriod;
  const enabled = !!config?.endpoint && essentialOn();
  const optional = enabled && featuresOn();
  return {
    basic: () => enabled && grant === period,
    features: () => optional && grant === period && optionalGrant === optionalPeriod,
  };
}

let since: number | undefined;
let idleTimer: ReturnType<typeof setTimeout> | undefined;
function resetActivity(): void {
  clearTimeout(idleTimer);
  since = undefined;
}

function measured(state: AnalyticsState, measurement: Measurement): AnalyticsEvent | null {
  const event = eventFor(state, measurement.name);
  return event ? { ...event, data: measurement.data } : null;
}

export function recordMeasurement(measurement: Measurement): Promise<void> {
  if (!basic.has(measurement.name) && (!config?.endpoint || !featuresOn())) return Promise.resolve();
  return record(state => [measured(state, measurement)]);
}

async function record(extra: (state: AnalyticsState) => ReadonlyArray<AnalyticsEvent | null> = () => [],
  activity = false, activate = false): Promise<void> {
  const grant = period;
  if (!config?.endpoint || !essentialOn()) return;
  try {
    await lock.run(async () => {
      if (grant !== period || !config?.endpoint || !essentialOn()) return;
      const state = readAnalyticsState() ?? newAnalyticsState(now());
      const instant = now();
      const today = instant.toISOString().slice(0, 10);
      const time = instant.getTime();
      const newSession = activity && (state.lastInteraction === undefined || time - state.lastInteraction >= 1_800_000);
      const added = [
        state.firstLaunchRecorded ? null : eventFor(state, 'desktop_first_launch'),
        activity && state.lastActiveDay !== today ? eventFor(state, 'desktop_active_day') : null,
        newSession ? measured(state, { name: 'desktop_session', data: {} }) : null,
        ...extra(state),
        activate && !state.activated ? measured(state, { name: 'desktop_activation', data: {} }) : null,
      ].filter((event): event is AnalyticsEvent => event !== null && parseAnalyticsBatch({ events: [event] }).ok);
      const queue = bounded(eligible([...state.queue, ...added]));
      await writeAnalyticsState({
        ...state, firstLaunchRecorded: true, activated: !!state.activated || activate,
        ...(activity ? { lastInteraction: time, lastActiveDay: today } : {}), queue,
      });
    });
    schedule(FLUSH_DELAY_MS);
  } catch {
    /* analytics never breaks the app */
  }
}

function elapsed(): number {
  return since === undefined ? 0 : Math.min(60_000, Math.max(0, now().getTime() - since));
}

export function recordIdle(): Promise<void> {
  const durationMs = elapsed();
  resetActivity();
  return durationMs ? recordMeasurement({ name: 'desktop_active_time', data: { durationMs } }) : Promise.resolve();
}

export function recordActivity(): Promise<void> {
  if (!config?.endpoint || !essentialOn()) return Promise.resolve();
  const durationMs = elapsed();
  resetActivity();
  since = now().getTime();
  idleTimer = setTimeout(() => void recordIdle(), 60_000);
  idleTimer.unref?.();
  return record(state => durationMs ? [measured(state, { name: 'desktop_active_time', data: { durationMs } })] : [], true);
}

/** A turn the person started finished without an error. */
export function recordTaskCompleted(): Promise<void> {
  return record((state) => [eventFor(state, 'desktop_task_completed')], false, true);
}

/** The person used an approved feature; counted only with feature usage on. */
export async function recordFeatureUsed(feature: AnalyticsFeature): Promise<void> {
  if (!featuresOn()) return;
  return record((state) => (featuresOn() ? [eventFor(state, 'desktop_feature_used', feature)] : []));
}

type SetupResult = Extract<Measurement, { name: 'desktop_setup' }>['data'];
/** What this launch installed before the person could answer: kept in memory only. */
let setupResults: SetupResult[] = [];

/**
 * The runtime or the CLI this launch prepared, and how it went. A first launch
 * prepares them while the person is still reading the analytics question, so the
 * result waits in memory and is counted only if they agree; it is forgotten when
 * they decline or Moxxy quits first.
 */
export function recordSetupResult(step: 'node' | 'cli', outcome: 'success' | 'failure', durationMs: number): Promise<void> {
  const data: SetupResult = { step, outcome, durationMs: Math.min(86_400_000, Math.max(0, Math.round(durationMs))) };
  if (config?.endpoint && essentialOn()) return recordMeasurement({ name: 'desktop_setup', data });
  if (setupResults.length < 10) setupResults.push(data);
  return Promise.resolve();
}

function recordSetupResults(): Promise<void> {
  if (setupResults.length === 0 || !config?.endpoint || !essentialOn()) return Promise.resolve();
  const results = setupResults;
  setupResults = [];
  return record((state) => results.map((data) => measured(state, { name: 'desktop_setup', data })));
}

/** Start a new measurement period with a new id, counting its start. */
export async function startAnalyticsPeriod(): Promise<void> {
  period++;
  await lock.run(async () => {
    clearAnalyticsState();
    await writeAnalyticsState(newAnalyticsState(now()));
  });
  await record();
  await recordSetupResults();
}

/** End the period: cancel a send in flight and remove the id and the queue. */
export async function endAnalyticsPeriod(): Promise<void> {
  period++;
  setupResults = [];
  resetActivity();
  inflight?.abort();
  if (timer) clearTimeout(timer);
  timer = null;
  await lock.run(async () => clearAnalyticsState());
}

/** Remove optional events now, even if the person turns them back on before the next retry. */
export async function stopFeatureUsage(): Promise<void> {
  optionalPeriod++;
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
    const events = queue.slice(0, MAX_ANALYTICS_BATCH);
    while (events.length && Buffer.byteLength(JSON.stringify({ events })) > 32 * 1024) events.pop();
    return events.length ? { installId: state.installId, events } : 'nothing';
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
    if (!featuresOn() && batch.events.some((event) => !basic.has(event.name))) continue;
    const endpoint = config?.endpoint;
    if (!endpoint) return 'nothing';

    const controller = new AbortController();
    inflight = controller;
    const timeout = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS);
    let status: number;
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        redirect: 'error',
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
 * Start analytics for this launch: record a launch separately from activity (only when the
 * essential data is on) and send what an earlier launch left queued.
 */
export function startAnalytics(next: Omit<AnalyticsConfig, 'autoFlush' | 'now'>): void {
  configureAnalytics({ ...next, autoFlush: true });
  void recordMeasurement({ name: 'desktop_launch', data: {} })
    .then(() => recordSetupResults())
    .then(() => flushAnalytics())
    .catch(() => undefined);
}
