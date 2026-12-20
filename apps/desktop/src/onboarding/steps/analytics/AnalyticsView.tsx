/**
 * The analytics question of a first run, after the model is chosen: what the
 * essential data is, what is never sent, and a plain yes or no. Presentational:
 * {@link AnalyticsStep} decides what each answer does.
 */

import { MoxxyMark } from '@/components/MoxxyMark';
import { Button } from '@moxxy/desktop-ui';
import { PrimaryButton } from '../../chrome';

export function AnalyticsView({
  onEnable,
  onDecline,
}: {
  readonly onEnable: () => void;
  readonly onDecline: () => void;
}): JSX.Element {
  return (
    <div className="onboard-start">
      <header className="onboard-start__head">
        <MoxxyMark size={56} />
        <h2 className="onboard-start__title">Help make Moxxy better</h2>
        <p className="onboard-start__sub">Share basic data and error reports? It stays off unless you turn it on.</p>
      </header>
      <ul className="onboard-analytics__list">
        <li>
          <strong>Basic data:</strong> that Moxxy started, which days it was used and how many tasks finished.
        </li>
        <li>
          <strong>Automatic error reports</strong> include the error type, code locations in Moxxy, version and system.
        </li>
        <li>
          <strong>Never your chats</strong>, prompts, files, file names, paths, logs or account details.
        </li>
      </ul>
      <p className="onboard-start__notice">
        Optional data, like which features you use, can be turned on later. Change everything in Settings → Analytics.
      </p>
      <footer className="onboard-start__foot">
        <Button variant="ghost" size="lg" onClick={onDecline}>
          Continue without analytics
        </Button>
        <PrimaryButton onClick={onEnable}>Turn on and continue</PrimaryButton>
      </footer>
    </div>
  );
}
