/**
 * Sends one {@link ErrorReport} to the telemetry relay (`apps/telemetry-relay`,
 * `POST /v1/errors`), which checks it again and forwards it to GlitchTip. The
 * app never talks to GlitchTip itself: GlitchTip records the address an event
 * comes from, and through the relay that is the relay's, never the person's.
 * The report is checked against the contract before it leaves.
 */

import { parseErrorReport, type ErrorReport, type ErrorReportSendResult } from '@moxxy/desktop-ipc-contract/error-report';

const SEND_TIMEOUT_MS = 15_000;

/** Send a report; nothing leaves when it does not fit the contract or the build has no relay. */
export async function sendErrorReport(
  report: ErrorReport,
  options: { readonly endpoint: string; readonly signal?: AbortSignal },
): Promise<ErrorReportSendResult> {
  const parsed = parseErrorReport(report);
  if (!parsed.ok) return 'invalid';
  if (!options.endpoint) return 'unavailable';
  try {
    const timeout = AbortSignal.timeout(SEND_TIMEOUT_MS);
    const response = await fetch(options.endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(parsed.report),
      redirect: 'error',
      signal: options.signal ? AbortSignal.any([options.signal, timeout]) : timeout,
    });
    await response.body?.cancel();
    return response.ok ? 'sent' : 'failed';
  } catch {
    return 'failed';
  }
}
