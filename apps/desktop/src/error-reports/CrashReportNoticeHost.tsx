import { CrashReportNotice } from './CrashReportNotice';
import { usePendingCrashReport } from './usePendingCrashReport';
import { useReportSending } from './useReportSending';

/** Shows the last run's crash until it is sent or dismissed. */
export function CrashReportNoticeHost(): JSX.Element | null {
  const { report, dismiss, clear } = usePendingCrashReport();
  const sending = useReportSending(report, clear);
  if (!report) return null;
  return <CrashReportNotice report={report} sending={sending} onDismiss={dismiss} />;
}
