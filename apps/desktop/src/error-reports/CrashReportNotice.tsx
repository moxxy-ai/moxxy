import type { ErrorReport } from '@moxxy/desktop-ipc-contract';
import { ReportPreview } from './ReportPreview';
import type { ReportSending } from './useReportSending';

export interface CrashReportNoticeProps {
  readonly report: ErrorReport;
  readonly sending: ReportSending;
  readonly onDismiss: () => void;
}

/**
 * The crash summary after a restart, first in the toast stack, for a person
 * who has not turned the automatic reports on. Presentational.
 */
export function CrashReportNotice({ report, sending, onDismiss }: CrashReportNoticeProps): JSX.Element {
  return (
    <section aria-label="Crash report" className="toast agent-update" data-tone="info">
      <div className="agent-update__main">
        <span className="toast__title">
          {report.process === 'runner' ? 'The agent stopped unexpectedly' : 'Moxxy closed unexpectedly'}
        </span>
        {sending.previewOpen ? (
          <ReportPreview
            report={report}
            status={sending.status}
            onSend={() => void sending.send()}
            onBack={sending.closePreview}
          />
        ) : (
          <>
            <span className="agent-update__detail" data-expanded="true">
              A short crash report is ready: what failed, the app version and your system. You can look at it before
              sending.
            </span>
            <div className="analytics-notice__actions">
              <button type="button" className="btn-primary agent-update__fix" onClick={sending.openPreview}>
                Review report
              </button>
              <button type="button" className="btn-outline agent-update__fix" onClick={onDismiss}>
                Dismiss
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
