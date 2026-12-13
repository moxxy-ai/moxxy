import type { ChatOption } from '@moxxy/client-core';
import { SessionAvatar } from '../../shell/workspace-sidebar/SessionAvatar';

/**
 * The # menu above the composer: the other chats of this workspace a message
 * can be written to. The textarea keeps the focus and the keys; a row is picked
 * on mouse-down so the textarea never blurs. Opened from the keyboard, so it
 * appears without animation.
 */
export function ChatMenu({
  options,
  active,
  onPick,
}: {
  readonly options: ReadonlyArray<ChatOption>;
  readonly active: number;
  readonly onPick: (index: number) => void;
}): JSX.Element {
  return (
    <div role="listbox" aria-label="Write to a chat" className="menu menu--up mention-menu">
      <div className="menu__label">Write to</div>
      {options.map((option, index) => (
        <div
          key={option.id}
          role="option"
          aria-selected={index === active}
          className="menu__row mention-menu__row chat-menu__row"
          data-active={index === active ? 'true' : undefined}
          onMouseDown={(e) => {
            e.preventDefault();
            onPick(index);
          }}
        >
          <SessionAvatar id={option.id} name={option.name} size="bar" />
          <span className="mention-menu__label">{option.name}</span>
          <span className="menu__text mention-menu__hint">
            #{option.name}
            {option.description ? ` · ${option.description}` : ''}
          </span>
        </div>
      ))}
    </div>
  );
}
