import { Section, SettingRow, Switch } from '@/settings/settings-primitives';

export interface AnalyticsSectionProps {
  readonly errorDiagnostics: boolean;
  readonly onDiagnosticsChange: (on: boolean) => void;
  readonly basicAnalytics: boolean;
  readonly featureUsage: boolean;
  readonly onBasicAnalyticsChange: (on: boolean) => void;
  readonly onFeatureUsageChange: (on: boolean) => void;
}

export function AnalyticsSection(props: AnalyticsSectionProps): JSX.Element {
  return (
    <Section title="Analytics" description="Everything here is off until you turn it on. Chats, commands, files and account details stay private.">
      <SettingRow title="Basic analytics" detail="A random ID links launches, active time and task counts. Turning this off clears the ID and queued analytics.">
        <Switch on={props.basicAnalytics} onClick={() => props.onBasicAnalyticsChange(!props.basicAnalytics)} label="Basic analytics" />
      </SettingRow>
      <SettingRow title="Feature usage" detail="Share which views, tools and models you use, their performance, and connection and sign-in types. Requires basic analytics.">
        <Switch on={props.featureUsage} disabled={!props.basicAnalytics} onClick={() => props.onFeatureUsageChange(!props.featureUsage)} label="Feature usage" />
      </SettingRow>
      <SettingRow title="Error diagnostics" detail="Send errors and crashes automatically with app state and up to 50 actions from the last 5 minutes. Reports never include the analytics ID. You can still review and send a report manually when this is off.">
        <Switch on={props.errorDiagnostics} onClick={() => props.onDiagnosticsChange(!props.errorDiagnostics)} label="Error diagnostics" />
      </SettingRow>
    </Section>
  );
}
