import { useEffect, useState } from 'react';
import { api } from '@moxxy/client-core';
import type { IpcEvents } from '@moxxy/desktop-ipc-contract';
import { pushToast } from '../notices/toast-store';
import { ReportPreview } from './ReportPreview';
import { primaryButtonStyle, secondaryButtonStyle } from './reportButtonStyles';
import { useReportSending } from './useReportSending';

type SendFailure = IpcEvents['chat.sendFailed'];

const guidance: Record<SendFailure['reason'], string> = {
  workspace: 'Choose a workspace and try again.',
  disconnected: 'This chat lost its connection. Reopen the chat and try again.',
  auth: 'Check your model connection in Settings and try again.',
  network: 'Check your internet connection and try again.',
  timeout: 'The connection timed out. Try again in a moment.',
  denied: 'Permission was denied. Check your permissions and try again.',
  other: 'Please try again in a moment.',
};

function useSendFailure() {
  const [notice, setNotice] = useState<SendFailure | null>(null);
  useEffect(() => api().subscribe('chat.sendFailed', setNotice), []);
  return notice && {
    notice,
    onDismiss: () => setNotice((current) => current === notice ? null : current),
  };
}

export function SendFailureNoticeHost(): JSX.Element | null {
  const failure = useSendFailure();
  return failure && <SendFailureNotice key={failure.notice.report?.id} {...failure} />;
}

function useSendFailureReport(notice: SendFailure, onDismiss: () => void) {
  return useReportSending(notice.report, () => {
    onDismiss();
    pushToast({ id: 'chat-report-sent', tone: 'success', title: 'Error report sent' });
  });
}

export function SendFailureNotice({ notice, onDismiss }: {
  readonly notice: SendFailure;
  readonly onDismiss: () => void;
}): JSX.Element {
  const sending = useSendFailureReport(notice, onDismiss);
  const reviewing = sending.previewOpen && notice.report;
  return (
    <section className="toast agent-update send-failure" data-tone="error" role="alert">
      <span className="toast__dot" aria-hidden />
      <div className="agent-update__main">
        <span className="toast__title">{reviewing ? 'Review error report' : 'Message not sent'}</span>
        {reviewing ? (
          <ReportPreview report={reviewing} status={sending.status} onSend={sending.send} onBack={sending.closePreview} />
        ) : (
          <>
            <span className="agent-update__detail" data-expanded="true">{guidance[notice.reason]}</span>
            {notice.report && <span className="send-failure__question">Send an error report to Moxxy?</span>}
            <div className="analytics-notice__actions">
              <button type="button" className="btn-outline" style={secondaryButtonStyle} onClick={onDismiss}>
                Dismiss
              </button>
              {notice.report && (
                <button type="button" className="btn-primary" style={primaryButtonStyle} onClick={sending.openPreview}>
                  Send report
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
