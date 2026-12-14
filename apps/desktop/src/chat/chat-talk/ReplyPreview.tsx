import type { ChatReplyPreview } from '@moxxy/chat-model';
import { Icon } from '@moxxy/desktop-ui';
import { useChatTalk } from './ChatTalkContext';

/** The original stays plain text, including when expanded. */
export function ReplyPreview({ preview }: { readonly preview: ChatReplyPreview }): JSX.Element {
  const { name } = useChatTalk();
  return (
    <blockquote className="chat-reply" aria-label="In reply to">
      <details>
        <summary>
          <strong>{preview.role === 'request' ? `Reply to #${preview.chatName}` : name}</strong>
          <span>{preview.text}</span>
          <Icon name="chevron-down" size={14} aria-hidden />
        </summary>
      </details>
    </blockquote>
  );
}
