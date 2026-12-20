/**
 * Error reports to GlitchTip, through the telemetry relay.
 *
 * - A manual report is sent only when the person confirms it after seeing
 *   exactly what it holds, and works whether analytics is on or off.
 * - With diagnostics on (it includes crash reports), a caught error is
 *   sent by itself, and so is a crash from the last run at the next start.
 * - A crash is kept on disk as one short report (`crash-report.json`) until it
 *   is sent or the person dismisses it; with diagnostics off it waits
 *   for the person to review it after a restart.
 *
 * Nothing here throws into the app: reporting that cannot work never stops
 * Moxxy from working.
 */

import { readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import {
  parseErrorReport,
  failureKey,
  rendererReason,
  type Failure,
  maskNote,
  type Diagnostic,
  type Feedback,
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
  resetDiagnostics();
  current = { view: 'chat' };
  config = next && { ...next, debugIds: readDebugIds(next.bundleRoot) };
}

const diagnosticsOn = (): boolean => readPrefs().errorDiagnostics === true;
const canSend = (): boolean => Boolean(config?.endpoint);
const crashReportPath = (): string => path.join(moxxyHome(), 'desktop', 'crash-report.json');

const fiveMinutes = 300_000;
type Step = Diagnostic['steps'][number];
let current: Diagnostic['state'] = { view: 'chat' };
let steps: Array<Omit<Step, 'ageMs'> & { time: number }> = [];
let recordedUntil = 0;
let reproduced: ErrorReport | null = null;
let expiry: ReturnType<typeof setTimeout> | undefined;
const recent = new Map<string, number>();
const active = new Set<AbortController>();

export function resetDiagnostics(): void {
  for (const controller of active) controller.abort();
  recent.clear();
  setRecording(false);
}

export function setRecording(enabled: boolean): number | null {
  if (enabled && diagnosticsOn()) return null;
  clearTimeout(expiry);
  reproduced = null;
  steps = [];
  delete current.lastAction;
  recordedUntil = enabled ? Date.now() + fiveMinutes : 0;
  if (enabled) {
    expiry = setTimeout(() => setRecording(false), fiveMinutes);
    expiry.unref?.();
  }
  return recordedUntil || null;
}

export function updateDiagnosticState(state: Partial<Diagnostic['state']>): void {
  current = { ...current, ...state };
}

export function recordDiagnosticStep(action: Step['action'], outcome?: Step['outcome'], view?: Step['view']): void {
  const time = Date.now();
  if (time >= recordedUntil && !diagnosticsOn()) return;
  current.lastAction = action;
  steps = steps.filter((s) => time - s.time <= fiveMinutes).slice(-49);
  steps.push({ action, time, ...(outcome ? { outcome } : {}), ...(view ? { view } : {}) });
}

function context(category: Diagnostic['category'], manual = false): Diagnostic {
  const now = Date.now();
  const include = diagnosticsOn() || (manual && recordedUntil > now);
  const state = { ...current };
  if (!include) delete state.lastAction;
  return {
    version: 2, category, state,
    steps: include ? steps.flatMap(({ time, ...step }) => {
      const ageMs = now - time;
      return ageMs >= 0 && ageMs <= fiveMinutes ? [{ ...step, ageMs }] : [];
    }) : [],
  };
}

export function previewFeedback(input: Feedback): ErrorReport | null {
  if (!config || !canSend()) return null;
  const sample = recordedUntil > Date.now() ? reproduced : null;
  const report = buildErrorReport({ name: 'UserFeedback' }, sample?.process ?? 'renderer', config);
  if (!report) return null;
  const note = maskNote(input.note ?? '');
  // Keep the failure's timestamp and breadcrumbs together. Opening the form
  // can change the active view and the connection before review.
  const diagnostic: Diagnostic = sample?.diagnostic
    ? { ...sample.diagnostic, category: 'manual' }
    : context('manual', true);
  return {
    ...report, kind: 'manual', diagnostic,
    ...(sample ? { occurredAt: sample.occurredAt, frames: sample.frames, errorType: sample.errorType } : {}),
    ...(sample?.errorCode ? { errorCode: sample.errorCode } : {}),
    feedback: { area: input.area, symptom: input.symptom, ...(note ? { note } : {}) },
  };
}

function readPendingCrash(automatic = false): ErrorReport | null {
  try {
    const { automaticAtCapture, ...body } = JSON.parse(readFileSync(crashReportPath(), 'utf8'));
    if (automatic && automaticAtCapture !== true) return null;
    const parsed = parseErrorReport(body);
    return parsed.ok ? parsed.report : null;
  } catch {
    return null;
  }
}

function writePendingCrash(report: ErrorReport | null, failure?: Failure): void {
  try {
    if (!report) return;
    // Synchronous: the process may be about to end.
    const diagnostic = context('application');
    if (failure) diagnostic.failure = failure;
    if (report.process === 'runner') diagnostic.state.targetConnected = false;
    const payload = { ...report, diagnostic, automaticAtCapture: diagnosticsOn() };
    writeFileAtomicSync(crashReportPath(), JSON.stringify(payload), { mode: 0o600 });
  } catch {
    /* reporting never breaks the app */
  }
}

/** Send a report the person confirmed; a sent pending crash is done with. */
export async function sendReport(report: ErrorReport): Promise<ErrorReportSendResult> {
  if (!config?.endpoint) return 'unavailable';
  const result = await sendErrorReport(report, { endpoint: config.endpoint });
  if (result === 'sent' && report.kind === 'manual' && recordedUntil) setRecording(false);
  if (result === 'sent' && readPendingCrash()?.id === report.id) await dismissPendingCrash();
  return result;
}

async function automaticSend(report: ErrorReport): Promise<boolean> {
  if (!config?.endpoint || !diagnosticsOn() || report.kind === 'manual') return false;
  const first = report.frames[0];
  const failure = report.diagnostic?.failure;
  const key = [report.process, report.errorType, report.errorCode, failure && failureKey(failure),
    first?.file, first?.line, first?.column].join('|');
  const now = Date.now();
  for (const [k, at] of recent) if (now - at >= fiveMinutes) recent.delete(k);
  if (recent.has(key) || recent.size >= 500) return false;
  recent.set(key, now);
  const controller = new AbortController();
  active.add(controller);
  try {
    const sent = await sendErrorReport(report, { endpoint: config.endpoint, signal: controller.signal });
    if (sent !== 'sent') recent.delete(key);
    return sent === 'sent';
  } finally {
    active.delete(controller);
  }
}

/** An error the window caught: the report to show, sent already when diagnostics is on. */
export async function captureError(
  error: RawError,
  process: ErrorReportProcess,
  options: {
    category?: Diagnostic['category'];
    failure?: Failure | undefined;
    onPrepared?: ((manual: ErrorReport | null) => void) | undefined;
  } = {},
): Promise<CapturedError> {
  const { category = 'application', failure, onPrepared } = options;
  let report: ErrorReport | null = null;
  try {
    const raw = config ? buildErrorReport(error ?? {}, process, config) : null;
    if (raw) {
      const snapshot = (manual: boolean): ErrorReport => {
        const diagnostic = context(category, manual);
        if (failure) diagnostic.failure = failure;
        if (raw.errorCode === 'RUNNER_NOT_CONNECTED') diagnostic.state.targetConnected = false;
        return { ...raw, diagnostic };
      };
      report = snapshot(false);
      if (recordedUntil > Date.now()) reproduced = snapshot(true);
    }
  } catch {
    // The failure still needs to be visible even when no report can be built.
  }
  try {
    onPrepared?.(report && canSend() && !diagnosticsOn() ? report : null);
    if (!report) return { report: null, autoSent: false, canSend: false };
    const autoSent = await automaticSend(report);
    return { report, autoSent, canSend: canSend() };
  } catch {
    return { report: null, autoSent: false, canSend: false };
  }
}

let quitting = false;
/** Moxxy is quitting (or the computer is shutting down): the runner ending now is no crash. */
export function noteAppQuitting(value = true): void {
  quitting = value;
}

/** A process ended unexpectedly: keep its short report for the next start. */
export function recordCrash(
  crash: { readonly errorType: string; readonly reason?: string },
  process: ErrorReportProcess,
  failure?: Failure,
): void {
  if (process === 'runner' && quitting) return;
  if (config) writePendingCrash(buildCrashReport(crash, process, config), failure);
}

export function recordRendererExit(
  details: { reason: string; exitCode: number },
  phase: Extract<Failure, { source: 'renderer' }>['phase'],
): void {
  if (details.reason === 'clean-exit') return;
  const reason = rendererReason.safeParse(details.reason);
  recordCrash({ errorType: 'RendererGone', reason: details.reason }, 'renderer',
    reason.success ? { source: 'renderer', cause: reason.data, exitCode: details.exitCode, phase } : undefined);
}

/** An error nothing caught: keep its report for the next start. */
export function recordUncaughtError(error: RawError, process: ErrorReportProcess): void {
  if (config) writePendingCrash(buildErrorReport(error ?? {}, process, config));
}

/** The crash from the last run, when it waits for the person (diagnostics is off). */
export function pendingCrashForReview(): ErrorReport | null {
  if (diagnosticsOn() && canSend() && readPendingCrash(true)) return null;
  return readPendingCrash();
}

export async function dismissPendingCrash(): Promise<void> {
  rmSync(crashReportPath(), { force: true });
}

/** At start, with diagnostics on: send the crash from the last run. It stays when that fails. */
export async function sendPendingCrash(): Promise<void> {
  try {
    if (!diagnosticsOn() || !canSend()) return;
    const pending = readPendingCrash(true);
    if (pending && await automaticSend(pending) && readPendingCrash()?.id === pending.id) await dismissPendingCrash();
  } catch {
    /* reporting never breaks the app */
  }
}

/** Start reporting for this launch. */
export function startErrorReports(next: ErrorReportsConfig): void {
  configureErrorReports(next);
  void sendPendingCrash();
}
