import { NoticeChoices, type NoticeProps } from '@/analytics/NoticeChoices';
import { MoxxyMark } from '@/components/MoxxyMark';
import { Button } from '@moxxy/desktop-ui';
import { PrimaryButton } from '../../chrome';

export function AnalyticsView({ onEnable, onDecline, ...draft }: NoticeProps): JSX.Element {
  return (
    <div className="onboard-start">
      <header className="onboard-start__head">
        <MoxxyMark size={56} />
        <h2 className="onboard-start__title">Help make Moxxy better</h2>
        <p className="onboard-start__sub">Choose what to share. You can change this in Settings → Analytics.</p>
      </header>
      <NoticeChoices {...draft} />
      <footer className="onboard-start__foot">
        <Button variant="ghost" size="lg" onClick={onDecline}>
          Continue without analytics
        </Button>
        <PrimaryButton onClick={onEnable}>Save and continue</PrimaryButton>
      </footer>
    </div>
  );
}
