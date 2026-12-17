import { answerPrivacyNotice } from '@/analytics/usePrivacyChoices';
import { AnalyticsView } from './analytics/AnalyticsView';

/**
 * The last step of a first run: answer the analytics question and enter the
 * app. The answer is stored by the host; the app opens at once either way.
 */
export function AnalyticsStep({ onDone }: { readonly onDone: () => void }): JSX.Element {
  const answer = (basicAnalytics: boolean): void => {
    answerPrivacyNotice(basicAnalytics);
    onDone();
  };
  return <AnalyticsView onEnable={() => answer(true)} onDecline={() => answer(false)} />;
}
