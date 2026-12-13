import type { UserPromptEvent } from '@moxxy/sdk';
import { Icon } from '@moxxy/desktop-ui';
import { SessionAvatar } from '../../shell/workspace-sidebar/SessionAvatar';
import { useOpenChat } from './useOpenChat';

export function ChatSources({ chats, contexts }: Pick<UserPromptEvent, 'chats' | 'contexts'>): JSX.Element {
  const open = useOpenChat();
  return (
    <div className="chat-sources">
      {chats?.map((chat) => (
        <button type="button" className="chat-chip" key={chat.sessionId} aria-label={`Open #${chat.name}`}
          onClick={() => open(chat.sessionId)}>
          <SessionAvatar id={chat.sessionId} name={chat.name} size="bar" />
          <span className="chat-chip__name">#{chat.name}</span>
        </button>
      ))}
      {contexts?.map((part, index) => (
        <button type="button" className="chat-chip" key={index} aria-label={`Show source in #${part.name}`}
          title={part.text} onClick={() => open(part.sessionId, part.turnId)}>
          <Icon name="attach" size={12} />
          <span className="chat-chip__name">#{part.name} · {part.text}</span>
        </button>
      ))}
    </div>
  );
}
