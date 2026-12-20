import { BugReporter } from '../error-reports/BugReporter';
import { AnalyticsSection } from './AnalyticsSection';
import { changePrivacy, usePrivacyChoices } from './usePrivacyChoices';

/** Settings → Analytics, wired to the stored choices. */
export function AnalyticsTab(): JSX.Element {
  const choices = usePrivacyChoices();
  if (!choices) return <></>;
  return (
    <>
      <AnalyticsSection
        errorDiagnostics={choices.errorDiagnostics}
        onDiagnosticsChange={(errorDiagnostics) => changePrivacy({ errorDiagnostics })}
        basicAnalytics={choices.basicAnalytics}
        featureUsage={choices.featureUsage}
        onBasicAnalyticsChange={(on) => changePrivacy({ basicAnalytics: on })}
        onFeatureUsageChange={(on) => changePrivacy({ featureUsage: on })}
      />
      <BugReporter key={String(choices.errorDiagnostics)} diagnostics={choices.errorDiagnostics} area="analytics" />
    </>
  );
}
