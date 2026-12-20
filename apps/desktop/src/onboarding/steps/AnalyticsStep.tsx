import { useNotice } from '@/analytics/usePrivacyChoices';
import { AnalyticsView } from './analytics/AnalyticsView';

export function AnalyticsStep({ onDone }: { readonly onDone: () => void }): JSX.Element {
  const notice = useNotice(onDone);
  return <AnalyticsView {...notice} />;
}
