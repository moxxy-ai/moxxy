import type { ChatReplyPreview } from '@moxxy/chat-model';
import { Icon } from '@moxxy/desktop-ui';
import { SessionAvatar } from '../../shell/workspace-sidebar/SessionAvatar';
import { MarkdownBody } from '../MarkdownBody';
import { ReplyPreview } from './ReplyPreview';

export type ChatMessageTone = 'live' | 'warn' | 'done' | 'dim';

/** Keep the participant, delivery state and reply together in one bubble. */
export function ChatMessageBubble({
  direction,
  lead = 'To',
  preview,
  chatId,
  chatName,
  text,
  status,
  onEnd,
  endFailed,
  onOpenChat,
}: {
  readonly direction: 'out' | 'in';
  readonly lead?: string;
  readonly preview?: ChatReplyPreview | undefined;
  readonly chatId: string;
  readonly chatName: string;
  readonly text: string;
  readonly status?: { readonly text: string; readonly tone: ChatMessageTone };
  readonly onEnd?: (() => void) | undefined;
  readonly endFailed?: boolean | undefined;
  readonly onOpenChat: (chatId: string) => void;
}): JSX.Element {
  return (
    <div className="bubble bubble--agent chat-talk" data-direction={direction} data-testid="chat-message">
      <div className="chat-talk__head">
        <div className="chat-talk__peer">
          <SessionAvatar id={chatId} name={chatName} size="bar" />
          <span>{lead}</span>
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
        {status && (
          <span role="status" className="chat-talk__status" data-tone={status.tone} data-testid="chat-message-status">
            {status.tone === 'done' && <Icon name="check" size={14} aria-hidden />}
            {status.text}
          </span>
        )}
        {onEnd && <button type="button" className="chat-talk__end" onClick={onEnd}>End exchange</button>}
      </div>
      {endFailed && <span role="alert">Couldn’t end exchange. Try again.</span>}
      {preview && <ReplyPreview preview={preview} />}
      <MarkdownBody text={text} streaming={false} />
    </div>
  );
}
