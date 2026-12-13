import { Button } from '@moxxy/desktop-ui';
import { MarkdownBody } from '../MarkdownBody';
import type { useDecision } from './useDecision';
import type { WorkChatOption } from './useSharedWorkCard';

export function DecisionPanel({ model, chats, busy }: {
  readonly model: NonNullable<ReturnType<typeof useDecision>>;
  readonly chats: readonly WorkChatOption[];
  readonly busy: boolean;
}): JSX.Element {
  return (
    <div className="work-decision">
      <strong>{model.title}</strong>
      {model.positions.length > 0 && (
        <details>
          <summary>Independent positions</summary>
          {model.positions.map((s) => <p key={s.id}><strong>#{s.assignee.chatName}</strong> · {s.result?.text}</p>)}
        </details>
      )}
      {model.rounds.map((round) => (
        <section className="work-decision__round" key={round.version}>
          <div className="work-decision__head">
            <strong>Proposal v{round.version}</strong>
            <span>{round.tally}</span>
          </div>
          <MarkdownBody text={round.proposal} streaming={false} />
          {round.votes.map((vote) => (
            <div key={vote.chatId}>
              <strong>#{vote.chatName}</strong> · {vote.label}
              <div>{vote.reason}</div>
            </div>
          ))}
        </section>
      ))}
      {model.limitReached && <span>Round limit reached</span>}
      {model.handedOff && <span>Handed off for execution</span>}
      {model.draft !== null ? (
        <>
          <textarea aria-label="Proposal" maxLength={8000} rows={4} value={model.draft}
            onChange={(e) => model.setDraft(e.target.value)} />
          <div className="work-decision__actions">
            <Button disabled={busy} onClick={() => model.setDraft(null)}>Cancel</Button>
            <Button disabled={busy || !model.canSave} variant="primary" onClick={() => void model.revise()}>Ask again</Button>
          </div>
        </>
      ) : (
        <div className="work-decision__actions">
          {model.canRevise && <Button disabled={busy} onClick={model.begin}>Revise proposal</Button>}
          {model.canExecute && (
            <>
              <select className="work-step__who" aria-label="Execute in chat" value={model.executor}
                onChange={(e) => model.setExecutor(e.target.value)}>
                <option value="">Choose chat</option>
                {chats.map((chat) => <option value={chat.id} key={chat.id}>#{chat.name}</option>)}
              </select>
              <Button variant="primary" disabled={busy || !model.executor} onClick={() => void model.execute()}>
                Hand off for execution
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
