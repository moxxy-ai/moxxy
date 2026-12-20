/**
 * The analytics data contract, shared by the desktop (which makes events) and
 * the telemetry relay (which checks them before passing them on). An event
 * carries only the fields below: no chat, prompt, path, file name, e-mail or
 * account id can ride along, because any other field fails the check.
 */

import { measurements, type MeasurementName, type Measurement } from './measurements.js';
import { z } from 'zod/v3';

/** Original event names supported alongside version 2 measurements. */
export const ANALYTICS_EVENT_NAMES = [
  'desktop_first_launch',
  'desktop_active_day',
  'desktop_task_completed',
  'desktop_feature_used',
] as const;
export type AnalyticsEventName = (typeof ANALYTICS_EVENT_NAMES)[number] | MeasurementName;

/** The approved features `desktop_feature_used` may name. */
export const ANALYTICS_FEATURES = ['voice', 'attachment', 'workflow_run'] as const;
export type AnalyticsFeature = (typeof ANALYTICS_FEATURES)[number];

/** The most events one request may carry. */
export const MAX_ANALYTICS_BATCH = 50;

export interface AnalyticsEvent {
  /** Random per event; a retry sends the same id, so it is counted once. */
  readonly id: string;
  readonly name: AnalyticsEventName;
  readonly version?: 2;
  readonly data?: Measurement['data'];
  /** Random, made when analytics was turned on. */
  readonly installId: string;
  /** ISO 8601 time the event happened. */
  readonly occurredAt: string;
  readonly appVersion: string;
  readonly platform: 'darwin' | 'win32' | 'linux';
  readonly arch: 'arm64' | 'x64';
  /** Only on `desktop_feature_used`. */
  readonly feature?: AnalyticsFeature;
}

/** A random id (also used by the error reports). */
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
/** A Moxxy version number such as `0.54.1` or `0.54.1-beta.2`. */
export const APP_VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}(-[0-9A-Za-z.-]{1,40})?$/;

const eventSchema = z
  .object({
    id: z.string().regex(UUID),
    name: z.enum([...ANALYTICS_EVENT_NAMES, ...Object.keys(measurements)]),
    version: z.literal(2).optional(),
    data: z.record(z.unknown()).optional(),
    installId: z.string().regex(UUID),
    occurredAt: z.string().datetime(),
    appVersion: z.string().regex(APP_VERSION),
    platform: z.enum(['darwin', 'win32', 'linux']),
    arch: z.enum(['arm64', 'x64']),
    feature: z.enum(ANALYTICS_FEATURES).optional(),
  })
  .strict()
  .refine((event) => {
    if (Object.hasOwn(measurements, event.name)) {
      return event.version === 2 && !event.feature && measurements[event.name as MeasurementName].safeParse(event.data).success;
    }
    return event.data === undefined && (event.name === 'desktop_feature_used') === (event.feature !== undefined);
  }, {
    message: 'a feature goes with desktop_feature_used and nothing else',
  });

const batchSchema = z.object({ events: z.array(eventSchema).min(1).max(MAX_ANALYTICS_BATCH) }).strict();

export type ParsedAnalyticsBatch =
  | { readonly ok: true; readonly events: ReadonlyArray<AnalyticsEvent> }
  | { readonly ok: false; readonly error: string };

/** Check a request body against the contract; unknown fields fail it. */
export function parseAnalyticsBatch(input: unknown): ParsedAnalyticsBatch {
  const parsed = batchSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'invalid batch' };
  return { ok: true, events: parsed.data.events as ReadonlyArray<AnalyticsEvent> };
}

export * from './measurements.js';
