import { BugReporter } from '../error-reports/BugReporter';
import { ErrorReportPanel } from './ErrorReportPanel';
import { useCapturedError } from './useCapturedError';
import { useReportSending } from './useReportSending';

/** Connects the error screen to the host's error reports. */
export function ErrorReportSection({ error }: { readonly error: Error }): JSX.Element | null {
  const captured = useCapturedError(error);
  const sending = useReportSending(captured?.report ?? null);
  return <><ErrorReportPanel captured={captured} sending={sending} /><BugReporter diagnostics={captured?.autoSent} /></>;
}
