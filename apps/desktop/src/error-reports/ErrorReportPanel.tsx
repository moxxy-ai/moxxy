import type { CapturedError } from '@moxxy/desktop-ipc-contract';
import { ReportPreview } from './ReportPreview';
import { secondaryButtonStyle } from './reportButtonStyles';
import type { ReportSending } from './useReportSending';

export interface ErrorReportPanelProps {
  readonly captured: CapturedError | null;
  readonly sending: ReportSending;
}

/** The report part of the error screen. Presentational. */
export function ErrorReportPanel({ captured, sending }: ErrorReportPanelProps): JSX.Element | null {
  if (!captured?.report) return null;
  if (captured.autoSent) return <span role="status">An error report was sent automatically.</span>;
  if (!captured.canSend) return null;
  if (sending.status === 'sent') return <span role="status">Report sent. Thank you.</span>;
  if (sending.previewOpen) {
    return (
      <ReportPreview
        report={captured.report}
        status={sending.status}
        onSend={() => void sending.send()}
        onBack={sending.closePreview}
      />
    );
  }
  return (
    <div>
      <button type="button" className="btn-outline" style={secondaryButtonStyle} onClick={sending.openPreview}>
        Send report
      </button>
    </div>
  );
}
