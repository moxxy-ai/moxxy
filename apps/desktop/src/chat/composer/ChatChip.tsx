import { Icon } from '@moxxy/desktop-ui';
import { SessionAvatar } from '../../shell/workspace-sidebar/SessionAvatar';

/** A chat joined to the message being written, above the field: its avatar, `#name`, and × to drop it. */
export function ChatChip({
  id,
  name,
  onRemove,
}: {
  readonly id: string;
  readonly name: string;
  readonly onRemove: () => void;
}): JSX.Element {
  return (
    <span className="chat-chip" data-testid="chat-chip">
      <SessionAvatar id={id} name={name} size="bar" />
      <span className="chat-chip__name">#{name}</span>
      <button type="button" className="chat-chip__remove" aria-label={`Remove #${name}`} onClick={onRemove}>
        <Icon name="x" size={12} />
      </button>
    </span>
  );
}
