import { Section, SettingRow, Switch } from '@/settings/settings-primitives';

export interface AnalyticsSectionProps {
  readonly basicAnalytics: boolean;
  readonly featureUsage: boolean;
  readonly onBasicAnalyticsChange: (on: boolean) => void;
  readonly onFeatureUsageChange: (on: boolean) => void;
}

function GroupHeading({ title, detail }: { readonly title: string; readonly detail: string }): JSX.Element {
  return (
    <div style={{ marginTop: 'var(--space-8)' }}>
      <h3 style={{ margin: 0, fontSize: 'var(--type-ui)', fontWeight: 600 }}>{title}</h3>
      <div style={{ fontSize: 'var(--type-meta)', color: 'var(--color-text-muted)' }}>{detail}</div>
    </div>
  );
}

/** Settings → Analytics: the essential data first, the optional data below. Presentational. */
export function AnalyticsSection({
  basicAnalytics,
  featureUsage,
  onBasicAnalyticsChange,
  onFeatureUsageChange,
}: AnalyticsSectionProps): JSX.Element {
  return (
    <Section
      title="Analytics"
      description="Everything here is off until you turn it on. Moxxy never sends your chats, prompts, files, file names, paths, tool results, logs or account details."
    >
      <div style={{ display: 'grid', gap: 8 }}>
        <GroupHeading title="Essential" detail="Recommended. What we need to keep Moxxy working well." />
        <SettingRow
          title="Basic data and error reports"
          detail="Counts that this installation started, which days it was used and how many tasks you started finished, and sends a report when Moxxy crashes: the error, the Moxxy version and your system. Sent with a random id made when you turn this on. Turning it off deletes the id and anything not sent yet."
        >
          <Switch
            on={basicAnalytics}
            onClick={() => onBasicAnalyticsChange(!basicAnalytics)}
            label="Basic data and error reports"
          />
        </SettingRow>
        <GroupHeading title="Optional" detail="Not needed, but it shows us which features to improve." />
        <SettingRow
          title="Feature usage"
          detail="Also counts when you use voice, attach a file or run a workflow yourself. Needs the essential data."
        >
          <Switch
            on={featureUsage}
            disabled={!basicAnalytics}
            onClick={() => onFeatureUsageChange(!featureUsage)}
            label="Feature usage"
          />
        </SettingRow>
      </div>
    </Section>
  );
}
