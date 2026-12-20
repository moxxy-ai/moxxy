/**
 * errorReport.* — reports to GlitchTip from the window: a caught error, the
 * person's confirmed send, and the crash from the last run. The rules live in
 * `../telemetry/error-reports`.
 */

import {
  captureError,
  dismissPendingCrash,
  pendingCrashForReview,
  sendReport,
} from '../telemetry/error-reports';
import { handle } from './shared';

export function registerErrorReportHandlers(): void {
  handle('errorReport.capture', ({ process, error }) => captureError(error, process));
  handle('errorReport.send', ({ report }) => sendReport(report));
  handle('errorReport.pendingCrash', async () => pendingCrashForReview());
  handle('errorReport.dismissCrash', () => dismissPendingCrash());
}
