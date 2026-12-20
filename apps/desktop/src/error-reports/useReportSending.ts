import { useCallback, useState } from 'react';
import type { ErrorReport } from '@moxxy/desktop-ipc-contract';
import { hostCall } from './hostCall';

export type ReportSendStatus = 'idle' | 'sending' | 'sent' | 'failed';

export interface ReportSending {
  readonly previewOpen: boolean;
  readonly status: ReportSendStatus;
  readonly openPreview: () => void;
  readonly closePreview: () => void;
  /** Sends the report the person is looking at; again after a failure. */
  readonly send: () => Promise<void>;
}

/**
 * Review, then send: a report leaves only after the person opened its
 * preview and confirmed it. A failure keeps everything as it was so the same
 * report (same id, so GlitchTip keeps one copy) can be sent again.
 */
export function useReportSending(report: ErrorReport | null, onSent?: () => void): ReportSending {
  const [previewOpen, setPreviewOpen] = useState(false);
  const [status, setStatus] = useState<ReportSendStatus>('idle');

  const send = useCallback(async (): Promise<void> => {
    if (!report) return;
    setStatus('sending');
    const result = await hostCall((host) => host.invoke('errorReport.send', { report }));
    if (result === 'sent') {
      setStatus('sent');
      onSent?.();
    } else {
      setStatus('failed');
    }
  }, [report, onSent]);

  return {
    previewOpen,
    status,
    openPreview: useCallback(() => setPreviewOpen(true), []),
    closePreview: useCallback(() => setPreviewOpen(false), []),
    send,
  };
}
