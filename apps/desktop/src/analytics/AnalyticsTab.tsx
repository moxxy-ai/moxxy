import { AnalyticsSection } from './AnalyticsSection';
import { changePrivacy, usePrivacyChoices } from './usePrivacyChoices';

/** Settings → Analytics, wired to the stored choices. */
export function AnalyticsTab(): JSX.Element {
  const choices = usePrivacyChoices();
  return (
    <AnalyticsSection
      basicAnalytics={choices?.basicAnalytics ?? false}
      featureUsage={choices?.featureUsage ?? false}
      onBasicAnalyticsChange={(on) => changePrivacy({ basicAnalytics: on })}
      onFeatureUsageChange={(on) => changePrivacy({ featureUsage: on })}
    />
  );
}
