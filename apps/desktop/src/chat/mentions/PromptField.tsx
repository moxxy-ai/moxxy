import type { RefObject, TextareaHTMLAttributes } from 'react';
import { Icon } from '@moxxy/desktop-ui';
import type { MentionedChat, SkillInfo } from '@moxxy/sdk';
import { useAutoGrow } from '../composer/useAutoGrow';
import { useDraftMentions } from './useDraftMentions';

interface PromptFieldProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  readonly inputRef: RefObject<HTMLTextAreaElement>;
  readonly value: string;
  readonly chats?: readonly MentionedChat[];
  readonly skills?: readonly SkillInfo[];
  readonly maxHeight: number;
}

const NO_CHATS: readonly MentionedChat[] = [];

export function PromptField({ inputRef, value, chats = NO_CHATS, skills, maxHeight, ...props }: PromptFieldProps): JSX.Element {
  useAutoGrow(inputRef, value, maxHeight);
  const { active, layer, parts, setComposing } = useDraftMentions(inputRef, value, chats, skills);
  return (
    <div className="cmdbar__editor">
      {active && <DraftMentions layer={layer} parts={parts} />}
      <textarea {...props} ref={inputRef} value={value} rows={1} className="cmdbar__ta"
        onCompositionStart={() => setComposing(true)}
        onCompositionEnd={() => setComposing(false)} />
    </div>
  );
}

function DraftMentions({ layer, parts }: Pick<ReturnType<typeof useDraftMentions>, 'layer' | 'parts'>): JSX.Element {
  return (
    <div ref={layer} className="draft-mentions" aria-hidden="true" data-testid="draft-mentions">
      {parts.map((part) => {
        if (typeof part === 'string') return part;
        return (
          <mark key={part.start} data-start={part.start}>
            {part.text}
            <span className="draft-mentions__label" data-label={part.label}>
              {part.kind === 'skill' && <Icon name={part.icon} size={13} />}
            </span>
          </mark>
        );
      })}
    </div>
  );
}
