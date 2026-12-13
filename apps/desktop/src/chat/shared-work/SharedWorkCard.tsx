import { Button, Icon } from '@moxxy/desktop-ui';
import { SessionAvatar } from '../../shell/workspace-sidebar/SessionAvatar';
import type { SharedWorkCard as Card } from './useSharedWorkCard';
import { DecisionPanel } from './DecisionPanel';
import { WorkStepRow } from './WorkStepRow';

/**
 * A shared work as a card, in the look of the agent's "Steps": the work and
 * how far it is, then each step with its chat, why, status and result, the
 * material the person gave, and Retry / Stop.
 */
export function SharedWorkCard({ card }: { readonly card: Card }): JSX.Element {
  const { view } = card;
  return (
    <section className="work-card" data-testid="shared-work" aria-label={`Shared work ${view.title}`}>
      <header className="work-card__head">
        <Icon name="grid" size={13} />
        <span className="work-card__kind">Shared work</span>
        <span className="work-card__title">{view.title}</span>
        <span className="work-card__count">{view.progressText}</span>
      </header>
      {view.live && (
        <div className="work-card__sub">
          <span className="work-card__status" data-tone={view.tone}>
            {view.statusText}
          </span>
          <span className="work-card__mode">{view.modeText}</span>
        </div>
      )}
      {card.decision && <DecisionPanel model={card.decision} chats={card.chats} busy={card.busy} />}
      {!card.decision?.complete && <ol className="work-card__steps">
        {view.steps.map((step) => (
          <WorkStepRow
            key={step.id}
            step={step}
            live={view.live}
            chats={card.chats}
            editing={card.editing === step.id}
            busy={card.busy}
            onOpenChat={card.openChat}
            onAssign={(stepId, chatId) => void card.assign(stepId, chatId)}
            onStartEdit={card.startEdit}
            onSaveEdit={(stepId, title) => void card.saveEdit(stepId, title)}
            onCancelEdit={card.cancelEdit}
          />
        ))}
      </ol>}
      {view.contexts.length > 0 && (
        <div className="work-card__material">
          <span className="work-card__label">Material</span>
          {view.contexts.map((context, index) => (
            <blockquote key={index} className="work-card__quote">
              <span className="work-card__from">
                <SessionAvatar id={context.chatId} name={context.chatName} size="bar" />
                From #{context.chatName}
              </span>
              <span>{context.text}</span>
            </blockquote>
          ))}
        </div>
      )}
      {card.error && (
        <p className="work-card__error" role="alert">
          {card.error}
        </p>
      )}
      {(view.canRetry || view.canStop) && (
        <footer className="work-card__actions">
          {view.canRetry && (
            <Button variant="secondary" disabled={card.busy} onClick={() => void card.retry()}>
              Retry
            </Button>
          )}
          {view.canStop && (
            <Button variant="secondary" disabled={card.busy} onClick={() => void card.stop()}>
              Stop
            </Button>
          )}
        </footer>
      )}
    </section>
  );
}
