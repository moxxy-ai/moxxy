import { describe, expect, it } from 'vitest';
import type { SharedWork, WorkStep } from '@moxxy/desktop-ipc-contract';
import { advanceDecision, decisionReport, reviseDecision, voteOf } from './decision';

const voters = ['A', 'B', 'C'];
const positions: WorkStep[] = voters.map((id) => ({
  id, title: 'Review', why: '', assignee: { chatId: id, chatName: id, by: 'person' },
  attempts: [], after: [], status: 'done',
  result: { chatId: id, chatName: id, attemptId: id, text: 'Position ' + id },
}));
const work: SharedWork = {
  id: 'w', deskId: 'desk', lead: { chatId: 'lead', chatName: 'Lead' },
  status: 'running', title: 'Release', createdAt: 1, updatedAt: 1, contexts: [],
  steps: positions, reported: false, decision: { phase: 'positions', rounds: [] },
};

function answer(batch: SharedWork, texts: string[]): SharedWork {
  return {
    ...batch,
    steps: batch.steps.map((s, i) => ({
      ...s, status: 'done', result: { ...s.assignee, attemptId: s.id, text: texts[i] ?? '' },
    })),
  };
}

describe('deciding together', () => {
  it('gets a proposal after independent positions and counts only the current version', () => {
    const draft = advanceDecision(work);
    expect(draft.steps.map((s) => s.assignee.chatId)).toEqual(['lead']);
    expect(draft.steps[0]?.title).toContain('Position B');
    const vote = advanceDecision(answer(draft, ['Ship Friday']));
    expect(vote.steps.map((s) => s.assignee.chatId)).toEqual(voters);
    expect(vote.steps.every((s) => s.title.includes('Ship Friday'))).toBe(true);
    const first = advanceDecision(answer(vote, ['ACCEPT: Ready', 'OBJECT: Too late', 'NO_DATA: Missing tests']));
    expect(first.decision?.rounds[0]?.votes.map((v) => v.choice)).toEqual(['accept', 'object', 'no-data']);
    expect(decisionReport(first)).toContain('1/3');
    expect(decisionReport(first)).toContain('Too late');
    const second = reviseDecision({ ...first, reported: true, status: 'done' }, 'Ship Monday');
    expect(second.reported).toBe(false);
    expect(second.steps.some((s) => s.result)).toBe(false);
    expect(second.steps[0]?.id).not.toEqual(vote.steps[0]?.id);
    expect(decisionReport(second)).toContain('0/3');
    const final = advanceDecision(answer(second, voters.map(() => 'ACCEPT: Reviewed')));
    expect(decisionReport(final)).toContain('3/3');
    expect(final.decision?.rounds[0]?.votes[1]?.choice).toBe('object');
    expect(final.decision?.rounds[1]?.agreed).toBe(true);
  });

  it('never counts ambiguous answers, missing replies or votes without reasons as agreement', () => {
    for (const text of ['YES', 'I think ACCEPT: yes', 'ACCEPT:', '', 'ACCEPT: yes\nOBJECT: no']) {
      expect(voteOf(text).choice).toBe('no-data');
    }
    const draft = advanceDecision(work);
    let next = advanceDecision(answer(draft, ['Ship Friday']));
    for (let n = 1; n <= 3; n++) {
      const current = advanceDecision(answer(next, ['ACCEPT: Ready', 'OBJECT: Risk', '']));
      expect(current.decision?.rounds.at(-1)?.agreed).toBe(false);
      const done = { ...current, status: 'done' as const, reported: true };
      if (n < 3) next = reviseDecision(done, 'Option ' + n);
      else {
        expect(() => reviseDecision(done, 'One more')).toThrow(/limit/i);
        expect(decisionReport(done)).toContain('Risk');
      }
    }
  });
});
