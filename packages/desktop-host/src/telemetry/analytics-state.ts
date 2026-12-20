/**
 * The local analytics state of one measurement period, in
 * `~/.moxxy/desktop/analytics.json`: the random installation id, what has been
 * counted already, and the events waiting to be sent. It exists only while
 * the essential data is on; turning it off removes the file, and turning it on
 * again starts a new period with a new id.
 */

import { randomUUID } from 'node:crypto';
import { readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import type { AnalyticsEvent } from '@moxxy/desktop-ipc-contract/telemetry';
import { moxxyHome, writeFileAtomic } from '@moxxy/sdk/server';

export interface AnalyticsState {
  /** Random, made when analytics was turned on; never tied to an account. */
  readonly installId: string;
  /** When this measurement period began (ms since epoch). */
  readonly periodStartedAt: number;
  /** `desktop_first_launch` has been counted in this period. */
  readonly firstLaunchRecorded: boolean;
  /** The last UTC day (`YYYY-MM-DD`) counted as active. */
  readonly lastInteraction?: number;
  readonly activated?: boolean;
  readonly lastActiveDay: string | null;
  /** Events not sent yet, oldest first. */
  readonly queue: ReadonlyArray<AnalyticsEvent>;
}

export function analyticsStatePath(): string {
  return path.join(moxxyHome(), 'desktop', 'analytics.json');
}

export function newAnalyticsState(now: Date): AnalyticsState {
  return { installId: randomUUID(), periodStartedAt: now.getTime(), firstLaunchRecorded: false, lastActiveDay: null, queue: [] };
}

export function readAnalyticsState(): AnalyticsState | null {
  try {
    const parsed = JSON.parse(readFileSync(analyticsStatePath(), 'utf8')) as Partial<AnalyticsState>;
    if (typeof parsed.installId !== 'string' || typeof parsed.periodStartedAt !== 'number') return null;
    return {
      installId: parsed.installId,
      periodStartedAt: parsed.periodStartedAt,
      firstLaunchRecorded: parsed.firstLaunchRecorded === true,
      activated: parsed.activated === true,
      ...(typeof parsed.lastInteraction === 'number' ? { lastInteraction: parsed.lastInteraction } : {}),
      lastActiveDay: typeof parsed.lastActiveDay === 'string' ? parsed.lastActiveDay : null,
      queue: Array.isArray(parsed.queue) ? parsed.queue : [],
    };
  } catch {
    /* missing or malformed → no period */
    return null;
  }
}

export async function writeAnalyticsState(state: AnalyticsState): Promise<void> {
  await writeFileAtomic(analyticsStatePath(), JSON.stringify(state, null, 2));
}

/** Remove the id and everything queued with it. */
export function clearAnalyticsState(): void {
  rmSync(analyticsStatePath(), { force: true });
}
