/**
 * Turns a raw error into an {@link ErrorReport}: the error's class and code,
 * where it happened, and the stack frames that point into Moxxy's own bundle,
 * as `app:///dist…` paths. The error's message is never read, and a frame
 * anywhere else (Node internals, the dev server's files, a path on the
 * computer) is dropped, so neither the text of a chat nor a path can reach
 * GlitchTip. The result always fits the contract.
 */

import { randomUUID } from 'node:crypto';
import {
  MAX_ERROR_REPORT_FRAMES,
  isErrorReportFrame,
  type ErrorReport,
  type ErrorReportFrame,
  type ErrorReportProcess,
} from '@moxxy/desktop-ipc-contract/error-report';

export interface ReportContext {
  readonly appVersion: string;
  readonly platform: string;
  readonly arch: string;
  readonly environment: 'production' | 'development';
  /** The folder holding this bundle's `dist/` and `dist-electron/`. */
  readonly bundleRoot: string;
  readonly debugIds?: ReadonlyMap<string, string>;
  readonly now?: () => Date;
}

/** What an error offers; only its class, code and stack are used. */
export interface RawError {
  readonly name?: unknown;
  readonly code?: unknown;
  readonly message?: unknown;
  readonly stack?: unknown;
}

const ERROR_TYPE = /^[A-Za-z][A-Za-z0-9_.-]{0,59}$/;
const ERROR_CODE = /^[A-Za-z0-9_-]{1,40}$/;
const FUNCTION_NAME = /^[A-Za-z0-9_$.<> [\]-]{1,120}$/;
// `at fn (location)` or `at location`.
const FRAME_LINE = /^\s*at (?:(.*?) \((.*)\)|(.*))$/;
const LOCATION = /^(.*?):(\d+)(?::(\d+))?$/;
// The window is served from the bundle's `dist/` on a loopback origin.
const LOOPBACK = /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?\/(.*)$/;

const toSlashes = (value: string): string => value.replace(/\\/g, '/');
const withoutQuery = (value: string): string => value.replace(/[?#].*$/, '');

/** The path of `location` inside the bundle (`dist/…`), or null when it is outside. */
function bundlePath(location: string, ctx: ReportContext): string | null {
  const loopback = LOOPBACK.exec(location);
  if (loopback) return `dist/${withoutQuery(loopback[1] ?? '')}`;

  let file = location;
  if (file.startsWith('file://')) {
    try {
      file = decodeURIComponent(withoutQuery(file.slice('file://'.length)));
    } catch {
      return null;
    }
    if (/^\/[A-Za-z]:\//.test(file)) file = file.slice(1);
  }
  const root = toSlashes(ctx.bundleRoot).replace(/\/+$/, '');
  file = toSlashes(file);
  const sameCase = ctx.platform === 'win32' ? (value: string) => value.toLowerCase() : (value: string) => value;
  if (!root || !sameCase(file).startsWith(sameCase(`${root}/`))) return null;
  return file.slice(root.length + 1);
}

function frameFrom(line: string, ctx: ReportContext): ErrorReportFrame | null {
  const parts = FRAME_LINE.exec(line);
  if (!parts) return null;
  const name = parts[1];
  const location = LOCATION.exec(parts[2] ?? parts[3] ?? '');
  if (!location) return null;
  const inBundle = bundlePath(location[1] ?? '', ctx);
  if (!inBundle || inBundle.split('/').includes('@fs')) return null;
  const file = `app:///${inBundle}`;
  const debugId = ctx.debugIds?.get(file);
  const frame: ErrorReportFrame = {
    file,
    ...(debugId ? { debugId } : {}),
    ...(name && FUNCTION_NAME.test(name) ? { function: name } : {}),
    line: Number(location[2]),
    ...(location[3] ? { column: Number(location[3]) } : {}),
  };
  return isErrorReportFrame(frame) ? frame : null;
}

function framesFrom(stack: unknown, ctx: ReportContext): ErrorReportFrame[] {
  if (typeof stack !== 'string') return [];
  const frames: ErrorReportFrame[] = [];
  for (const line of stack.split('\n')) {
    const frame = frameFrom(line, ctx);
    if (frame) frames.push(frame);
    if (frames.length === MAX_ERROR_REPORT_FRAMES) break;
  }
  return frames;
}

function shortCode(code: unknown): string | undefined {
  const text = typeof code === 'number' ? String(code) : code;
  return typeof text === 'string' && ERROR_CODE.test(text) ? text : undefined;
}

function report(
  fields: Pick<ErrorReport, 'kind' | 'errorType' | 'frames'> & { readonly errorCode?: string | undefined },
  process: ErrorReportProcess,
  ctx: ReportContext,
): ErrorReport | null {
  const { platform, arch } = ctx;
  if (platform !== 'darwin' && platform !== 'win32' && platform !== 'linux') return null;
  if (arch !== 'arm64' && arch !== 'x64') return null;
  const buildId = ctx.debugIds?.get('buildId');
  const { errorCode, ...rest } = fields;
  return {
    id: randomUUID(),
    ...rest,
    ...(errorCode ? { errorCode } : {}),
    process,
    appVersion: ctx.appVersion,
    ...(buildId ? { buildId } : {}),
    platform,
    arch,
    environment: ctx.environment,
    occurredAt: (ctx.now?.() ?? new Date()).toISOString(),
  };
}

/** The report for an error caught while Moxxy ran, or null on an unknown system. */
export function buildErrorReport(error: RawError, process: ErrorReportProcess, ctx: ReportContext): ErrorReport | null {
  const errorType = typeof error.name === 'string' && ERROR_TYPE.test(error.name) ? error.name : 'Error';
  return report({ kind: 'error', errorType, errorCode: shortCode(error.code), frames: framesFrom(error.stack, ctx) }, process, ctx);
}

/** The report for a process that ended unexpectedly: what ended and why, nothing more. */
export function buildCrashReport(
  crash: { readonly errorType: string; readonly reason?: string },
  process: ErrorReportProcess,
  ctx: ReportContext,
): ErrorReport | null {
  const errorType = ERROR_TYPE.test(crash.errorType) ? crash.errorType : 'crash';
  return report({ kind: 'crash', errorType, errorCode: shortCode(crash.reason), frames: [] }, process, ctx);
}
