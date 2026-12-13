import {
  MAX_DECISION_ROUNDS,
  type DecisionVote,
  type SharedWork,
  type WorkDecision,
  type WorkStep,
} from '@moxxy/desktop-ipc-contract';

/** Only a single, explicit verdict with a reason can count as approval. */
export function voteOf(text: string): Pick<DecisionVote, 'choice' | 'reason'> {
  const match = /^(ACCEPT|OBJECT|NO_DATA):[ \t]*(.+)$/u.exec(text.trim());
  const reason = match && match[2]?.trim();
  if (!match || !reason) return { choice: 'no-data', reason: text.trim() || 'No response' };
  const choice = match[1] === 'ACCEPT' ? 'accept' : match[1] === 'OBJECT' ? 'object' : 'no-data';
  return { choice, reason };
}

function step(id: string, title: string, assignee: WorkStep['assignee']): WorkStep {
  return { id, title, assignee, why: '', attempts: [], after: [], status: 'waiting' };
}

function newRound(work: SharedWork, decision: WorkDecision, text: string): SharedWork {
  const proposal = text.trim();
  if (!proposal || proposal.length > 8000) throw new Error('Use a proposal of 1 to 8,000 characters.');
  if (decision.rounds.length >= MAX_DECISION_ROUNDS) throw new Error('Decision round limit reached.');
  if (decision.rounds.at(-1)?.proposal === proposal) throw new Error('Change the proposal before asking again.');
  const version = decision.rounds.length + 1;
  const round = { version, proposal, reviews: [], votes: [], agreed: false };
  const steps = (decision.positions ?? []).map((position, index) =>
    step(`vote-${version}-${index}`, `Evaluate only the following proposal.\nProposal v${version}:\n${proposal}\nEnd of proposal.`, position.assignee),
  );
  return {
    ...work, reported: false, status: 'running', steps,
    decision: { ...decision, phase: 'voting', rounds: [...decision.rounds, round] },
  };
}

export function reviseDecision(work: SharedWork, text: string): SharedWork {
  const decision = work.decision;
  if (!decision || decision.phase !== 'complete' || !work.reported || decision.executionId) {
    throw new Error('This decision cannot be revised right now.');
  }
  return newRound(work, decision, text);
}

/** Run only after every step in the current batch settled. Keep older votes with their own proposal. */
export function advanceDecision(work: SharedWork): SharedWork {
  const d = work.decision;
  if (!d || d.phase === 'complete' || work.steps.some((s) => s.status !== 'done')) return work;
  if (d.phase === 'positions') {
    const positions = work.steps.map((s) => `#${s.assignee.chatName}: ${s.result?.text ?? 'No response'}`).join('\n');
    const title = 'Draft a concrete proposal based on the independent positions below. Reply only with the proposal (max 8000 characters).\n' + positions;
    return {
      ...work,
      decision: { ...d, positions: work.steps, phase: 'proposal' },
      steps: [step('proposal', title, { ...work.lead, by: 'lead' })],
    };
  }
  if (d.phase === 'proposal') {
    const [draft] = work.steps;
    if (!draft?.result) throw new Error('No proposal received.');
    return newRound(work, { ...d, draft }, draft.result.text);
  }
  const round = d.rounds.at(-1);
  if (!round) throw new Error('No proposal to evaluate.');
  const votes = work.steps.map(({ assignee, result }) => ({
    chatId: assignee.chatId, chatName: assignee.chatName, ...voteOf(result?.text ?? ''),
  }));
  const agreed = votes.length > 0 && votes.every((v) => v.choice === 'accept');
  const current = { ...round, reviews: work.steps, votes, agreed };
  return {
    ...work,
    decision: { ...d, phase: 'complete', rounds: [...d.rounds.slice(0, -1), current] },
  };
}

export function decisionReport(work: SharedWork): string {
  const d = work.decision;
  const current = d?.rounds.at(-1);
  if (!d || !current) throw new Error('No decision to report.');
  const approvals = current.votes.filter((v) => v.choice === 'accept').length;
  return [
    `Proposal v${current.version}: ${current.proposal}`,
    `${current.agreed ? 'Agreed' : 'Not agreed'} (${approvals}/${d.positions?.length ?? 0}).`,
    ...current.votes.map((v) => `#${v.chatName} — ${v.choice}: ${v.reason}`),
    ...(!current.agreed && current.version === MAX_DECISION_ROUNDS ? ['Round limit reached.'] : []),
    'Report this decision and any outstanding objections. Do not execute it.',
  ].join('\n');
}
