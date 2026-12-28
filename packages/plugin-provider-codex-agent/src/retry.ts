import type { TurnActivityPhase } from '@moxxy/sdk';

/** Codex's codes for a request whose connection failed; each carries the HTTP status, `null` when none came. */
const CONNECTION_FAILURES = ['httpConnectionFailed', 'responseStreamConnectionFailed', 'responseStreamDisconnected'];

/** The stage a turn is in while Codex tries a failed request again; without an HTTP status it never reached the model. */
export function retryPhase(errorInfo: unknown): TurnActivityPhase {
  if (typeof errorInfo !== 'object' || errorInfo === null) return 'retrying';
  const lost = Object.entries(errorInfo).some(
    ([code, details]) => CONNECTION_FAILURES.includes(code) && (details as { httpStatusCode?: unknown } | null)?.httpStatusCode === null,
  );
  return lost ? 'reconnecting' : 'retrying';
}
