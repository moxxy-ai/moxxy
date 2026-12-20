import { chordLabel } from '@/hotkeys/chordLabel';
import { AnalyticsNotice } from './AnalyticsNotice';
import { useNotice, usePrivacyChoices } from './usePrivacyChoices';

/** Shows the analytics question until it has been answered. */
export function AnalyticsNoticeHost(): JSX.Element | null {
  const notice = useNotice();
  const choices = usePrivacyChoices();
  if (!choices || choices.noticeAnswered) return null;
  return (
    <AnalyticsNotice
      paletteShortcut={chordLabel('mod+k')}
      {...notice}
    />
  );
}
