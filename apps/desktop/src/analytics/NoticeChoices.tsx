import type { useNotice } from './usePrivacyChoices';

export type NoticeProps = ReturnType<typeof useNotice>;

export function NoticeChoices({ values, change }: Pick<NoticeProps, 'values' | 'change'>): JSX.Element {
  return (
    <ul className="privacy-choices">
      {([
        ['basicAnalytics', 'Basic analytics', 'Launches, active time and task counts linked by a random ID.'],
        ['featureUsage', 'Feature usage', 'Views, tools, models, connection and sign-in types, and speed. Requires basic analytics.'],
        ['errorDiagnostics', 'Error diagnostics', 'Automatic error reports with app state and up to 5 minutes of recent actions.'],
      ] as const).map(([key, label, detail]) => (
        <li key={key}>
          <label>
            <input type="checkbox" aria-label={label} checked={values[key]}
              disabled={key === 'featureUsage' && !values.basicAnalytics}
              onChange={(event) => change(key, event.currentTarget.checked)} />
            <span><strong>{label}</strong> {detail}</span>
          </label>
        </li>
      ))}
      <li>Never your chats, files, commands or account details.</li>
    </ul>
  );
}
