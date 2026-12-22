import { Switch } from '@/settings/settings-primitives';
import { CHOICE_DETAILS, CHOICE_ORDER } from './analytics-details';
import { ReadMore } from './ReadMore';
import type { useNotice } from './usePrivacyChoices';

export type NoticeProps = ReturnType<typeof useNotice>;

export function NoticeChoices({ values, change }: Pick<NoticeProps, 'values' | 'change'>): JSX.Element {
  return (
    <ul className="privacy-choices">
      {CHOICE_ORDER.map((key) => {
        const { label, summary } = CHOICE_DETAILS[key];
        return (
          <li key={key} className="privacy-choice">
            <span className="privacy-choice__text">
              <strong>{label}</strong> {summary} <ReadMore choice={key} />
            </span>
            <span className="privacy-choice__control">
              <Switch on={values[key]} disabled={key === 'featureUsage' && !values.basicAnalytics}
                onClick={() => change(key, !values[key])} label={label} />
            </span>
          </li>
        );
      })}
      <li>Everything is off until you turn it on. Never your chats, files, commands or account details.</li>
    </ul>
  );
}
