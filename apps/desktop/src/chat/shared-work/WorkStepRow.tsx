import { Button, TextInput } from '@moxxy/desktop-ui';
import { SessionAvatar } from '../../shell/workspace-sidebar/SessionAvatar';
import { useNameDraft } from '../../shell/workspace-sidebar/useNameDraft';
import { MarkdownBody } from '../MarkdownBody';
import type { WorkChatOption } from './useSharedWorkCard';
import type { WorkCardStep } from './work-card-rules';

/** One step of a shared work: what, who and why, how far it is, and what came back. */
export function WorkStepRow({
  step,
  live,
  chats,
  editing,
  busy,
  onOpenChat,
  onAssign,
  onStartEdit,
  onSaveEdit,
  onCancelEdit,
}: {
  readonly step: WorkCardStep;
  /** False when only the plan is known: nothing can be changed. */
  readonly live: boolean;
  readonly chats: ReadonlyArray<WorkChatOption>;
  readonly editing: boolean;
  readonly busy: boolean;
  readonly onOpenChat: (chatId: string, turnId?: string) => void;
  readonly onAssign: (stepId: string, chatId: string) => void;
  readonly onStartEdit: (stepId: string) => void;
  readonly onSaveEdit: (stepId: string, title: string) => void;
  readonly onCancelEdit: () => void;
}): JSX.Element {
  const changeable = live && step.open;
  return (
    <li className="work-step" data-tone={step.tone} data-testid="work-step">
      <span className="work-step__number" aria-hidden>
        {step.number}
      </span>
      <div className="work-step__body">
        {editing ? (
          <StepEditor step={step} busy={busy} onSave={onSaveEdit} onCancel={onCancelEdit} />
        ) : (
          <div className="work-step__line">
            <span className="work-step__title">{step.title}</span>
            {changeable && (
              <button
                type="button"
                className="work-step__change"
                aria-label={`Change step ${step.number}`}
                onClick={() => onStartEdit(step.id)}
              >
                Change
              </button>
            )}
          </div>
        )}
        <div className="work-step__meta">
          <SessionAvatar id={step.chatId} name={step.chatName} size="bar" />
          {changeable && chats.length > 0 ? (
            <select
              className="work-step__who"
              aria-label={`Who does step ${step.number}`}
              value={step.chatId}
              disabled={busy}
              onChange={(e) => onAssign(step.id, e.target.value)}
            >
              {chats.map((chat) => (
                <option key={chat.id} value={chat.id}>
                  #{chat.name}
                </option>
              ))}
            </select>
          ) : (
            <button
              type="button"
              className="work-step__chat"
              aria-label={`Open #${step.chatName}`}
              onClick={() => onOpenChat(step.chatId, step.result?.turnId)}
            >
              #{step.chatName}
            </button>
          )}
          {step.statusText && (
            <span className="work-step__status" data-tone={step.tone}>
              {step.statusText}
            </span>
          )}
        </div>
        {step.why && <p className="work-step__why">{step.why}</p>}
        {step.result && (
          <div className="work-step__result">
            <MarkdownBody text={step.result.text} streaming={false} />
          </div>
        )}
      </div>
    </li>
  );
}

function StepEditor({
  step,
  busy,
  onSave,
  onCancel,
}: {
  readonly step: WorkCardStep;
  readonly busy: boolean;
  readonly onSave: (stepId: string, title: string) => void;
  readonly onCancel: () => void;
}): JSX.Element {
  const draft = useNameDraft(step.title);
  return (
    <form
      className="work-step__edit"
      onSubmit={(e) => {
        e.preventDefault();
        if (draft.canSubmit) onSave(step.id, draft.trimmedName);
      }}
    >
      <TextInput
        aria-label={`Step ${step.number}`}
        value={draft.name}
        onChange={(e) => draft.setName(e.target.value)}
        autoFocus
      />
      <Button type="submit" variant="primary" disabled={!draft.canSubmit || busy}>
        Save
      </Button>
      <Button type="button" variant="secondary" onClick={onCancel}>
        Cancel
      </Button>
    </form>
  );
}
