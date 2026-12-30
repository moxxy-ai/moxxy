/**
 * The first screen of a first run: one question, how to start. A plan already
 * signed in on this computer is offered first, lit, as one press into the chat.
 * Presentational: {@link useStartStep} decides what each answer means now.
 */

import { MoxxyMark } from '@/components/MoxxyMark';
import { Button } from '@moxxy/desktop-ui';
import { ChoiceRow } from '../../chrome';
import type { StartOption, StartProvider } from '../../start-options';

const FREE_LINE = "It costs nothing, and there's nothing to sign up for.";

export function ChooseView({
  ready,
  free,
  busy,
  error,
  notice,
  onChoose,
  onPlans,
  onApiKey,
  onSkip,
}: {
  readonly ready: StartOption | null;
  readonly free: StartOption;
  readonly busy: StartProvider | null;
  readonly error: string | null;
  readonly notice?: string | null;
  readonly onChoose: (provider: StartProvider) => void;
  readonly onPlans: () => void;
  readonly onApiKey: () => void;
  readonly onSkip: () => void;
}): JSX.Element {
  const freeIdle = free.state === 'ready' || free.state === 'checking';
  return (
    <div className="onboard-start">
      <header className="onboard-start__head">
        <MoxxyMark size={56} />
        <h2 className="onboard-start__title">Hi, I&rsquo;m Moxxy.</h2>
        <p className="onboard-start__sub">How would you like to begin? You can always change your mind.</p>
      </header>
      {notice && (
        <p role="status" className="onboard-start__notice">
          {notice}
        </p>
      )}
      <div className="onboard-choices">
        {ready && (
          <ChoiceRow
            lit
            title={`Continue with ${ready.name}`}
            detail={ready.detail}
            busy={busy === ready.provider}
            disabled={busy !== null}
            onPress={() => onChoose(ready.provider)}
          />
        )}
        <ChoiceRow
          title="Use an existing account"
          detail="Claude, ChatGPT or Google. Free Google accounts work too."
          disabled={busy !== null}
          onPress={onPlans}
        />
        <ChoiceRow
          title="Start with a free model"
          detail={freeIdle ? FREE_LINE : free.detail}
          busy={busy === free.provider}
          disabled={busy !== null}
          progress={free.progress}
          onPress={() => onChoose(free.provider)}
        />
      </div>
      {error && (
        <p role="alert" className="onboard-error">
          {error}
        </p>
      )}
      <footer className="onboard-start__foot">
        <button type="button" className="onboard-link" onClick={onApiKey}>
          I have an API key
        </button>
        <Button variant="ghost" size="lg" onClick={onSkip}>
          Skip for now
        </Button>
      </footer>
    </div>
  );
}
