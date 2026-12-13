import { useState } from 'react';
import { MAX_DECISION_ROUNDS, type SharedWork } from '@moxxy/desktop-ipc-contract';
import type { SharedWorkActions } from '@moxxy/client-core';

const CHOICES = { accept: 'Accepted', object: 'Objected', 'no-data': 'Not enough data' };

export function useDecision(
  work: SharedWork | null,
  actions: SharedWorkActions,
  run: (action: () => Promise<void>) => Promise<void>,
) {
  const [draft, setDraft] = useState<string | null>(null);
  const [executor, setExecutor] = useState('');
  if (!work || !work.decision) return null;
  const decision = work.decision;
  const latest = decision.rounds.at(-1);
  const complete = decision.phase === 'complete';
  const available = complete && work.reported && !decision.executionId;
  const limited = decision.rounds.length >= MAX_DECISION_ROUNDS;
  return {
    complete,
    title: decision.phase === 'positions' ? 'Independent positions' : decision.phase === 'proposal' ? 'Drafting proposal' : 'Decision',
    positions: decision.positions ?? [],
    rounds: decision.rounds.map((round) => {
      const accepted = round.votes.filter((v) => v.choice === 'accept').length;
      const total = decision.positions?.length ?? 0;
      return {
        version: round.version,
        proposal: round.proposal,
        tally: round.agreed ? `Agreed ${accepted}/${total}` : `${accepted}/${total} accepted`,
        votes: round.votes.map((vote) => ({ ...vote, label: CHOICES[vote.choice] })),
      };
    }),
    canRevise: available && !limited,
    canExecute: available && latest?.agreed,
    handedOff: !!decision.executionId,
    limitReached: limited && complete && !latest?.agreed,
    draft,
    setDraft,
    begin: () => setDraft(latest?.proposal ?? ''),
    canSave: !!draft?.trim() && draft.trim() !== latest?.proposal,
    revise: () => run(async () => {
      if (!draft) return;
      await actions.revise(work.id, draft.trim());
      setDraft(null);
      setExecutor('');
    }),
    executor,
    setExecutor,
    execute: () => run(() => actions.execute(work.id, executor)),
  };
}
