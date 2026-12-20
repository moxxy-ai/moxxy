import { failureKey } from '@moxxy/desktop-ipc-contract/error-report';
import { createEventEnvelope, getEnvelopeEndpointWithUrlEncodedAuth, makeDsn, serializeEnvelope } from '@sentry/core';

// Only the envelope helpers of `@sentry/core`: no Sentry client, nothing
// collected on the side, so an event holds the report's fields and no more.
const sdk = { name: 'moxxy.telemetry-relay', version: '1.0.0' };
const userAgent = 'MoxxyTelemetryRelay/1.0';
const osNames = { darwin: 'macOS', win32: 'Windows', linux: 'Linux' };

/** The release name source maps are uploaded under. */
export const releaseName = (appVersion) => `moxxy-desktop@${appVersion}`;

/** The Sentry event for a checked report: a field-by-field copy, nothing added. */
export function toSentryEvent(report) {
  const frames = [...report.frames].reverse().map((frame) => ({
    filename: frame.file,
    abs_path: frame.file,
    ...(frame.function ? { function: frame.function } : {}),
    lineno: frame.line,
    ...(frame.column ? { colno: frame.column } : {}),
    in_app: true,
  }));
  const images = new Map();
  for (const { file, debugId } of report.frames) {
    if (debugId) images.set(file, { type: 'sourcemap', code_file: file, debug_id: debugId });
  }
  const crash = report.kind === 'crash';
  const { diagnostic, feedback } = report;
  const failure = diagnostic?.failure;
  const time = Date.parse(report.occurredAt) / 1000;
  const location = report.frames[0];
  return {
    event_id: report.id.replace(/-/g, ''),
    timestamp: time,
    platform: 'javascript',
    level: crash ? 'fatal' : 'error',
    release: releaseName(report.appVersion),
    ...(report.buildId ? { dist: report.buildId } : {}),
    ...(images.size ? { debug_meta: { images: [...images.values()] } } : {}),
    environment: report.environment,
    tags: {
      process: report.process, kind: report.kind,
      ...(diagnostic ? { category: diagnostic.category } : {}),
      ...(failure ? { cause: failure.cause } : {}),
      ...(failure?.syscall ? { syscall: failure.syscall } : {}),
      ...(failure?.code ? { code: failure.code } : {}),
    },
    contexts: {
      os: { name: osNames[report.platform] }, device: { arch: report.arch },
      ...(diagnostic ? { desktop: diagnostic.state } : {}),
      ...(failure ? { failure } : {}),
      ...(feedback ? { feedback } : {}),
    },
    ...(diagnostic ? {
      fingerprint: [report.process, report.errorCode ?? report.errorType,
        location?.function ?? location?.file ?? diagnostic.state.view, feedback?.symptom ?? '',
        ...(failure ? [failureKey(failure)] : [])],
      breadcrumbs: diagnostic.steps.map(({ action, ageMs, ...data }) => ({
        category: 'desktop', message: action, timestamp: time - ageMs / 1000, data,
      })),
    } : {}),
    exception: {
      values: [{
        type: report.errorType,
        value: report.errorCode ?? report.errorType,
        mechanism: { type: crash ? 'crash' : 'generic', handled: !crash },
        ...(frames.length > 0 ? { stacktrace: { frames } } : {}),
      }],
    },
  };
}

/**
 * Sends checked reports to one GlitchTip project. The request leaves from the
 * relay with none of the desktop's headers, so the address GlitchTip records
 * is the relay's, never the person's.
 */
export function createGlitchTipSender(dsnText, request = fetch) {
  const dsn = makeDsn(dsnText);
  if (!dsn) throw new Error('GLITCHTIP_DSN is not a DSN.');
  const url = getEnvelopeEndpointWithUrlEncodedAuth(dsn, undefined, sdk);
  return async (report) => {
    const response = await request(url, {
      method: 'POST',
      headers: { 'content-type': 'application/x-sentry-envelope', 'user-agent': userAgent },
      body: serializeEnvelope(createEventEnvelope(toSentryEvent(report), dsn, { sdk })),
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    await response.body?.cancel();
    if (!response.ok) throw new Error('GlitchTip refused the report');
  };
}
