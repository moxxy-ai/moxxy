import { Icon } from '@moxxy/desktop-ui';
import { useOpenChat } from '../chat-talk/useOpenChat';
import type { PromptPart } from './prompt-mentions';

export function PromptText({ parts }: { readonly parts: readonly PromptPart[] }): JSX.Element {
  const open = useOpenChat();
  return <>{parts.map((part) => {
    if (typeof part === 'string') return part;
    if (part.kind === 'chat') return (
      <button key={part.start} type="button" className="prompt-mention" aria-label={`Open ${part.text}`}
        onClick={() => open(part.chat.sessionId)}>
        <Icon name="chat" size={13} />
        <span>{part.text}</span>
      </button>
    );
    return (
      <span key={part.start} className="prompt-mention" title={part.text}>
        <Icon name={part.icon} size={13} />
        <span>{part.label}</span>
      </span>
    );
  })}</>;
}
