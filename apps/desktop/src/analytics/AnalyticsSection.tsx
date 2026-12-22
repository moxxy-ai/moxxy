import { Section, SettingRow, Switch } from '@/settings/settings-primitives';
import { ReadMore } from './ReadMore';

export interface AnalyticsSectionProps {
  readonly basicAnalytics: boolean;
  readonly onBasicAnalyticsChange: (on: boolean) => void;
  readonly errorDiagnostics: boolean;
  readonly onDiagnosticsChange: (on: boolean) => void;
  readonly featureUsage: boolean;
  readonly onFeatureUsageChange: (on: boolean) => void;
}

export function AnalyticsSection(props: AnalyticsSectionProps): JSX.Element {
  return (
    <Section title="Analytics" description="Everything is off until you turn it on, and each choice is separate. Chats, commands, files and account details stay private.">
      <SettingRow title="Basic analytics" detail={<>A random ID links launches, active time and task counts. Turning it off also turns off feature usage and deletes the ID. <ReadMore choice="basicAnalytics" /></>}>
        <Switch on={props.basicAnalytics} onClick={() => props.onBasicAnalyticsChange(!props.basicAnalytics)} label="Basic analytics" />
      </SettingRow>
      <SettingRow title="Feature usage" detail={<>Share which views, tools and models you use, their performance, and connection and sign-in types. Needs basic analytics. <ReadMore choice="featureUsage" /></>}>
        <Switch on={props.featureUsage} disabled={!props.basicAnalytics} onClick={() => props.onFeatureUsageChange(!props.featureUsage)} label="Feature usage" />
      </SettingRow>
      <SettingRow title="Error diagnostics" detail={<>Send errors and crashes automatically with app state and up to 50 actions from the last 5 minutes. Reports never include the analytics ID. You can still review and send a report manually when this is off. <ReadMore choice="errorDiagnostics" /></>}>
        <Switch on={props.errorDiagnostics} onClick={() => props.onDiagnosticsChange(!props.errorDiagnostics)} label="Error diagnostics" />
      </SettingRow>
    </Section>
  );
}
