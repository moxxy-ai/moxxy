import { Icon } from '@moxxy/desktop-ui';
import { SessionAvatar } from '../../shell/workspace-sidebar/SessionAvatar';
import type { Peer } from './team-updates';

export interface ThreadHeader {
  readonly peers?: readonly Peer[];
  readonly duration?: string;
  readonly label: string;
  readonly expanded: boolean;
  readonly toggle: () => void;
}

export function ChatThreadHeader({ thread }: { readonly thread: ThreadHeader }): JSX.Element {
  return (
    <button type="button" className="chat-thread" aria-expanded={thread.expanded} onClick={thread.toggle}>
      {thread.peers && (
        <span className="chat-thread__people" aria-hidden>
          {thread.peers.slice(0, 4).map(({ chatId, chatName }) => (
            <SessionAvatar key={chatId} id={chatId} name={chatName} size="bar" />
          ))}
        </span>
      )}
      <span>{thread.label}</span>
      {thread.duration && <span className="chat-thread__time">{thread.duration}</span>}
      <Icon name={thread.expanded ? 'chevron-down' : 'chevron-right'} size={14} aria-hidden />
    </button>
  );
}
