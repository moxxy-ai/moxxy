import { SessionAvatar } from '../../shell/workspace-sidebar/SessionAvatar';
import { MarkdownBody } from '../MarkdownBody';

export type ChatMessageTone = 'live' | 'warn' | 'done' | 'dim';

/**
 * One message between two chats of a workspace, drawn as on a messenger: the
 * other chat's avatar and name over the bubble, and under an outgoing one, how
 * far it has got. `out` is what this chat sent; `in` what the other chat wrote
 * (`answer` when it answers this chat's message, `step` when it is a step of a
 * shared work the other chat leads).
 */
export function ChatMessageBubble({
  direction,
  answer = false,
  step = false,
  chatId,
  chatName,
  text,
  status,
  onEnd,
  endFailed,
  onOpenChat,
}: {
  readonly direction: 'out' | 'in';
  readonly answer?: boolean;
  /** A step of a shared work the other chat leads. */
  readonly step?: boolean;
  readonly chatId: string;
  readonly chatName: string;
  readonly text: string;
  readonly status?: { readonly text: string; readonly tone: ChatMessageTone };
  readonly onEnd?: (() => void) | undefined;
  readonly endFailed?: boolean | undefined;
  readonly onOpenChat: (chatId: string) => void;
}): JSX.Element {
  const lead = direction === 'out' ? 'To' : answer ? 'Answer from' : step ? 'Step from' : 'From';
  return (
    <div className="chat-talk" data-direction={direction} data-testid="chat-message">
      <div className="chat-talk__head">
        <SessionAvatar id={chatId} name={chatName} size="bar" />
        <span className="chat-talk__lead">{lead}</span>
        <button
          type="button"
          className="chat-talk__name"
          aria-label={`Open #${chatName}`}
          title={`Open #${chatName}`}
          onClick={() => onOpenChat(chatId)}
        >
          #{chatName}
        </button>
      </div>
      <div className="bubble bubble--agent chat-talk__bubble">
        <MarkdownBody text={text} streaming={false} />
      </div>
      {status && (
        <div className="chat-talk__head">
          <span className="chat-talk__status" data-tone={status.tone} data-testid="chat-message-status">
            {status.text}
          </span>
          {onEnd && <button type="button" className="chat-talk__name" onClick={onEnd}>End exchange</button>}
          {endFailed && <span role="alert">Couldn’t end exchange. Try again.</span>}
        </div>
      )}
    </div>
  );
}
