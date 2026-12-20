import type { ErrorReport } from '@moxxy/desktop-ipc-contract';
import { primaryButtonStyle, secondaryButtonStyle } from './reportButtonStyles';
import type { ReportSendStatus } from './useReportSending';

export interface ReportPreviewProps {
  readonly report: ErrorReport;
  readonly status: ReportSendStatus;
  readonly onSend: () => void;
  readonly onBack: () => void;
}

/**
 * Everything the report holds, exactly as it will be sent, with the choice to
 * send it or go back. Inline styles with fallbacks: it also renders on the
 * error screen, where the app stylesheet may have failed. Presentational.
 */
export function ReportPreview({ report, status, onSend, onBack }: ReportPreviewProps): JSX.Element {
  const failed = status === 'failed';
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <span>{report.feedback ? 'Check your note and all the details below before sending.' : 'This is everything the report holds. No chats, files or account details are in it.'}</span>
      <pre
        aria-label="Report contents"
        style={{
          margin: 0,
          padding: 12,
          maxHeight: 240,
          overflow: 'auto',
          borderRadius: 'var(--radius-block, 8px)',
          background: 'var(--color-code-bg, #0b0d12)',
          color: 'var(--color-code-text, #e2e8f0)',
          fontFamily: "'JetBrains Mono', ui-monospace, monospace",
          fontSize: 'var(--type-row, 12px)',
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-word',
        }}
      >
        {JSON.stringify(report, null, 2)}
      </pre>
      {failed ? <span role="status">Couldn't send the report. Check the connection and try again.</span> : null}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="btn-primary" style={primaryButtonStyle} disabled={status === 'sending'} onClick={onSend}>
          {failed ? 'Try again' : 'Send'}
        </button>
        <button type="button" className="btn-outline" style={secondaryButtonStyle} disabled={status === 'sending'} onClick={onBack}>
          Back
        </button>
      </div>
    </div>
  );
}
