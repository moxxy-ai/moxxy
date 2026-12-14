import type { ChatReplyPreview } from '@moxxy/chat-model';

/** Plain text keeps links and other controls out of the excerpt. */
export function ReplyPreview({ preview }: { readonly preview: ChatReplyPreview }): JSX.Element {
  return (
    <blockquote className="chat-reply" aria-label="In reply to">
      {preview.role === 'request' && <strong>Reply to #{preview.chatName}</strong>}
      <span>{preview.text}</span>
    </blockquote>
  );
}
