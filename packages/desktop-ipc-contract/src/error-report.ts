/**
 * The error report contract: everything a report to GlitchTip may hold. The
 * person sees exactly this before a manual report leaves, and the host checks
 * every report against it before sending. Only a manual report may carry a
 * reviewed note. Automatic reports have no message or analytics ID.
 */

import { diagnosticSchema, feedbackSchema, knownErrorType, knownErrorCode, type Diagnostic, type Feedback } from './diagnostic.js';
export * from './diagnostic.js';
import { z } from 'zod/v3';
import { APP_VERSION, UUID } from './telemetry.js';

/** Where the error happened. */
export const ERROR_REPORT_PROCESSES = ['main', 'renderer', 'runner'] as const;
export type ErrorReportProcess = (typeof ERROR_REPORT_PROCESSES)[number];

/** The most stack frames one report carries (the innermost ones). */
export const MAX_ERROR_REPORT_FRAMES = 40;

/** One stack frame in Moxxy's own code, as a path inside the app bundle. */
export interface ErrorReportFrame {
  /** `app:///dist/…` (the window) or `app:///dist-electron/…` (the main process). */
  readonly file: string;
  readonly debugId?: string;
  readonly function?: string;
  readonly line: number;
  readonly column?: number;
}

export interface ErrorReport {
  /** Random per report; a retry sends the same id, so GlitchTip keeps one. */
  readonly id: string;
  /** `error`: caught while Moxxy ran. `crash`: a process ended unexpectedly. */
  readonly kind: 'error' | 'crash' | 'manual';
  readonly diagnostic?: Diagnostic;
  readonly feedback?: Feedback;
  /** The error's class (`TypeError`) or the crash (`render-process-gone`). */
  readonly errorType: string;
  /** A short code such as `ENOENT` or the crash reason (`oom`). */
  readonly errorCode?: string;
  readonly process: ErrorReportProcess;
  readonly appVersion: string;
  readonly buildId?: string;
  readonly platform: 'darwin' | 'win32' | 'linux';
  readonly arch: 'arm64' | 'x64';
  readonly environment: 'production' | 'development';
  /** ISO 8601 time the error happened. */
  readonly occurredAt: string;
  /** Innermost first. */
  readonly frames: ReadonlyArray<ErrorReportFrame>;
}

/** What the window learns after reporting an error it caught. */
export interface CapturedError {
  /** Exactly what a report would send; null when this system cannot report. */
  readonly report: ErrorReport | null;
  /** Sent already under the independent diagnostics choice. */
  readonly autoSent: boolean;
  /** This build can send reports at all (it has a GlitchTip address). */
  readonly canSend: boolean;
}

export type ErrorReportSendResult = 'sent' | 'failed' | 'invalid' | 'unavailable';

// A path inside the bundle: no segment may start with a dot, so `..` cannot climb out.
const BUNDLE_FILE = /^app:\/\/\/(dist|dist-electron)(\/[A-Za-z0-9_@-][A-Za-z0-9._@-]{0,99}){1,12}$/;
const FUNCTION_NAME = /^[A-Za-z0-9_$.<> [\]-]{1,120}$/;
const ERROR_TYPE = /^[A-Za-z][A-Za-z0-9_.-]{0,59}$/;
const ERROR_CODE = /^[A-Za-z0-9_-]{1,40}$/;

const frameSchema = z
  .object({
    debugId: z.string().regex(UUID).optional(),
    file: z.string().regex(BUNDLE_FILE),
    function: z.string().regex(FUNCTION_NAME).optional(),
    line: z.number().int().min(1).max(10_000_000),
    column: z.number().int().min(1).max(10_000_000).optional(),
  })
  .strict();

const reportSchema = z
  .object({
    id: z.string().regex(UUID),
    kind: z.enum(['error', 'crash', 'manual']),
    diagnostic: diagnosticSchema.optional(),
    feedback: feedbackSchema.optional(),
    errorType: z.string().regex(ERROR_TYPE),
    errorCode: z.string().regex(ERROR_CODE).optional(),
    process: z.enum(ERROR_REPORT_PROCESSES),
    buildId: z.string().regex(UUID).optional(),
    appVersion: z.string().regex(APP_VERSION),
    platform: z.enum(['darwin', 'win32', 'linux']),
    arch: z.enum(['arm64', 'x64']),
    environment: z.enum(['production', 'development']),
    occurredAt: z.string().datetime(),
    frames: z.array(frameSchema).max(MAX_ERROR_REPORT_FRAMES),
  })
  .strict()
  .refine(r => !r.diagnostic || (knownErrorType(r.errorType) && (!r.errorCode || knownErrorCode(r.errorCode))))
  .refine((r) => (r.kind === 'manual') === Boolean(r.feedback));

export type ParsedErrorReport =
  | { readonly ok: true; readonly report: ErrorReport }
  | { readonly ok: false; readonly error: string };

/** Check a report against the contract; unknown fields fail it. */
export function parseErrorReport(input: unknown): ParsedErrorReport {
  const parsed = reportSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'invalid report' };
  return { ok: true, report: parsed.data as ErrorReport };
}

/** Whether one frame fits the contract (a file inside the bundle, short names). */
export function isErrorReportFrame(frame: unknown): frame is ErrorReportFrame {
  return frameSchema.safeParse(frame).success;
}

/** The same check as a zod schema, for the IPC boundary. */
export const errorReportSchema = reportSchema;
