import { Icon } from '@moxxy/desktop-ui';
import type { PausedMessage } from './chat-limit';
import { usePausedMessage } from './usePausedMessage';

export function PausedExchange({ message }: { readonly message: PausedMessage }): JSX.Element {
  const draft = usePausedMessage(message);
  return (
    <div className="bubble bubble--agent chat-pause">
      <div className="chat-pause__label"><Icon name="alert" size={16} aria-hidden />Needs you</div>
      <strong>Message not sent</strong>
      <p>{message.text}</p>
      <details>
        <summary>Why did this pause?</summary>
        This exchange reached its limit of {message.limit} handoffs. Earlier replies are still here.
        {draft ? ' Review the draft before starting a new exchange.' : ' Choose a chat in this workspace to continue.'}
      </details>
      {draft && <button type="button" className="chat-pause__draft" onClick={draft.prepare}>
        Draft message to #{draft.name}
      </button>}
    </div>
  );
}
