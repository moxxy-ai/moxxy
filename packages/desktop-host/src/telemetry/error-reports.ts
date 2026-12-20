/**
 * Error reports to GlitchTip, through the telemetry relay.
 *
 * - A manual report is sent only when the person confirms it after seeing
 *   exactly what it holds, and works whether analytics is on or off.
 * - With the essential data on (it includes crash reports), a caught error is
 *   sent by itself, and so is a crash from the last run at the next start.
 * - A crash is kept on disk as one short report (`crash-report.json`) until it
 *   is sent or the person dismisses it; with the essential data off it waits
 *   for the person to review it after a restart.
 *
 * Nothing here throws into the app: reporting that cannot work never stops
 * Moxxy from working.
 */

import { readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import {
  parseErrorReport,
  type CapturedError,
  type ErrorReport,
  type ErrorReportProcess,
  type ErrorReportSendResult,
} from '@moxxy/desktop-ipc-contract/error-report';
import { UUID } from '@moxxy/desktop-ipc-contract/telemetry';
import { moxxyHome, writeFileAtomicSync } from '@moxxy/sdk/server';
import { readPrefs } from '../prefs';
import { buildCrashReport, buildErrorReport, type RawError, type ReportContext } from './error-report';
import { sendErrorReport } from './error-report-sender';

export interface ErrorReportsConfig extends Omit<ReportContext, 'now' | 'debugIds'> {
  /** The relay's `/v1/errors` address; empty when this build sends no reports. */
  readonly endpoint: string;
}

let config: (ErrorReportsConfig & ReportContext) | null = null;

// The active bundle carries only the IDs. The source maps stay on the server.
function readDebugIds(root: string): Map<string, string> {
  const ids = new Map<string, string>();
  try {
    const file = path.join(root, 'dist-electron', 'main', 'debug-ids.json');
    const entries: unknown = JSON.parse(readFileSync(file, 'utf8'));
    if (entries && typeof entries === 'object') {
      for (const [key, id] of Object.entries(entries)) {
        if (typeof id === 'string' && UUID.test(id)) ids.set(key, id);
      }
    }
  } catch {
    // Local builds and older bundles have no index.
  }
  return ids;
}

export function configureErrorReports(next: ErrorReportsConfig | null): void {
  config = next && { ...next, debugIds: readDebugIds(next.bundleRoot) };
}

const essentialOn = (): boolean => readPrefs().analyticsBasic === true;
const canSend = (): boolean => Boolean(config?.endpoint);
const crashReportPath = (): string => path.join(moxxyHome(), 'desktop', 'crash-report.json');

function readPendingCrash(): ErrorReport | null {
  try {
    const parsed = parseErrorReport(JSON.parse(readFileSync(crashReportPath(), 'utf8')));
    return parsed.ok ? parsed.report : null;
  } catch {
    return null;
  }
}

function writePendingCrash(report: ErrorReport | null): void {
  try {
    if (!report) return;
    // Synchronous: the process may be about to end.
    writeFileAtomicSync(crashReportPath(), JSON.stringify(report, null, 2), { mode: 0o600 });
  } catch {
    /* reporting never breaks the app */
  }
}

/** Send a report the person confirmed; a sent pending crash is done with. */
export async function sendReport(report: ErrorReport): Promise<ErrorReportSendResult> {
  if (!config?.endpoint) return 'unavailable';
  const result = await sendErrorReport(report, { endpoint: config.endpoint });
  if (result === 'sent' && readPendingCrash()?.id === report.id) await dismissPendingCrash();
  return result;
}

/** An error the window caught: the report to show, sent already when the essential data is on. */
export async function captureError(error: RawError, process: ErrorReportProcess): Promise<CapturedError> {
  try {
    const report = config ? buildErrorReport(error ?? {}, process, config) : null;
    if (!report) return { report: null, autoSent: false, canSend: false };
    const autoSent = canSend() && essentialOn() && (await sendReport(report)) === 'sent';
    return { report, autoSent, canSend: canSend() };
  } catch {
    return { report: null, autoSent: false, canSend: false };
  }
}

/** A process ended unexpectedly: keep its short report for the next start. */
export function recordCrash(crash: { readonly errorType: string; readonly reason?: string }, process: ErrorReportProcess): void {
  if (config) writePendingCrash(buildCrashReport(crash, process, config));
}

/** An error nothing caught: keep its report for the next start. */
export function recordUncaughtError(error: RawError, process: ErrorReportProcess): void {
  if (config) writePendingCrash(buildErrorReport(error ?? {}, process, config));
}

/** The crash from the last run, when it waits for the person (the essential data is off). */
export function pendingCrashForReview(): ErrorReport | null {
  if (essentialOn() && canSend()) return null;
  return readPendingCrash();
}

export async function dismissPendingCrash(): Promise<void> {
  rmSync(crashReportPath(), { force: true });
}

/** At start, with the essential data on: send the crash from the last run. It stays when that fails. */
export async function sendPendingCrash(): Promise<void> {
  try {
    if (!essentialOn() || !canSend()) return;
    const pending = readPendingCrash();
    if (pending) await sendReport(pending);
  } catch {
    /* reporting never breaks the app */
  }
}

/** Start reporting for this launch. */
export function startErrorReports(next: ErrorReportsConfig): void {
  configureErrorReports(next);
  void sendPendingCrash();
}
