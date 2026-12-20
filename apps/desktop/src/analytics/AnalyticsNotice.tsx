import { Icon } from '@moxxy/desktop-ui';

export interface AnalyticsNoticeProps {
  /** How this keyboard writes the palette shortcut: `⌘K` or `Ctrl+K`. */
  readonly paletteShortcut: string;
  readonly onEnable: () => void;
  readonly onDecline: () => void;
}

/**
 * The one-time analytics question for an installation that skipped it in
 * onboarding (it was updated, not set up), first in the toast stack. Closing
 * it is the same as continuing without analytics. Presentational.
 */
export function AnalyticsNotice({ paletteShortcut, onEnable, onDecline }: AnalyticsNoticeProps): JSX.Element {
  return (
    <section aria-label="Analytics" className="toast agent-update" data-tone="info">
      <div className="agent-update__main">
        <span className="toast__title">Help improve Moxxy?</span>
        <span className="agent-update__detail" data-expanded="true">
          Share launch, active day and task counts plus automatic error reports? Your chats, files and account details
          stay out of these reports. Sharing is off by default. Change it any time in Settings → Analytics ({paletteShortcut}).
        </span>
        <div className="analytics-notice__actions">
          <button type="button" className="btn-primary agent-update__fix" onClick={onEnable}>
            Turn on
          </button>
          <button type="button" className="btn-outline agent-update__fix" onClick={onDecline}>
            Continue without
          </button>
        </div>
      </div>
      <button type="button" aria-label="Close" className="toast__dismiss agent-update__close" onClick={onDecline}>
        <Icon name="x" size={12} />
      </button>
    </section>
  );
}
