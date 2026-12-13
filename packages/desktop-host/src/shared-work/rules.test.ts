import { describe, expect, it } from 'vitest';
import type { SharedWork } from '@moxxy/desktop-ipc-contract';
import {
  assignStep,
  editStep,
  planWork,
  readySteps,
  recoverAfterRestart,
  reportPrompt,
  retryWork,
  settleStep,
  startAttempt,
  stepPrompt,
  stopWork,
  type PlanContext,
} from './rules';

const chats = [
  { id: 'lead', name: 'Release planning' },
  { id: 'tests', name: 'Test review' },
  { id: 'docs', name: 'Docs' },
  { id: 'ops', name: 'Ops' },
];

function context(overrides: Partial<PlanContext> = {}): PlanContext {
  let n = 0;
  return {
    deskId: 'desk',
    lead: { chatId: 'lead', chatName: 'Release planning' },
    chats,
    mentioned: [],
    contexts: [],
    now: 100,
    newId: () => `id-${++n}`,
    ...overrides,
  };
}

function planned(input: Parameters<typeof planWork>[0], ctx = context()): SharedWork {
  const result = planWork(input, ctx);
  if ('refusal' in result) throw new Error(result.refusal);
  return result.work;
}

describe('planWork', () => {
  it('gives a step to the chat the person pointed to as chosen by the person', () => {
    const work = planned(
      { title: 'Release', steps: [{ title: 'Run the tests', chat: 'Test review', chosenByPerson: true }] },
      context({ mentioned: [{ sessionId: 'tests', name: 'Test review' }] }),
    );
    expect(work.steps[0]?.assignee).toEqual({ chatId: 'tests', chatName: 'Test review', by: 'person' });
    expect(work.status).toBe('running');
    expect(work.lead).toEqual({ chatId: 'lead', chatName: 'Release planning' });
  });

  it('does not take the person’s choice on the lead’s word alone: the chat must be one the person pointed to', () => {
    const work = planned({ title: 'Release', steps: [{ title: 'Run the tests', chat: 'tests', chosenByPerson: true }] });
    expect(work.steps[0]?.assignee.by).toBe('lead');
  });

  it('spreads steps without a chat over the chats taking part, fewest steps first', () => {
    const work = planned(
      {
        title: 'Release',
        steps: [{ title: 'A', chat: 'docs' }, { title: 'B' }, { title: 'C' }, { title: 'D' }],
      },
      context({ mentioned: [{ sessionId: 'tests', name: 'Test review' }] }),
    );
    expect(work.steps.map((s) => [s.assignee.chatId, s.assignee.by])).toEqual([
      ['docs', 'lead'],
      ['tests', 'auto'],
      ['tests', 'auto'],
      ['docs', 'auto'],
    ]);
  });

  it('refuses steps without a chat when no chat takes part', () => {
    expect(planWork({ title: 'Release', steps: [{ title: 'A' }] }, context())).toEqual({
      refusal: expect.stringContaining('No chat takes part'),
    });
  });

  it('refuses a chat outside the workspace and the leading chat itself', () => {
    expect(planWork({ title: 'R', steps: [{ title: 'A', chat: 'Nowhere' }] }, context())).toEqual({
      refusal: expect.stringContaining('not a chat of this workspace'),
    });
    expect(planWork({ title: 'R', steps: [{ title: 'A', chat: 'lead' }] }, context())).toEqual({
      refusal: expect.stringContaining('That is this chat'),
    });
  });

  it('lets a step wait only for steps before it', () => {
    const work = planned({
      title: 'R',
      steps: [
        { title: 'A', chat: 'tests' },
        { title: 'B', chat: 'docs', after: [1] },
      ],
    });
    expect(work.steps[1]?.after).toEqual([work.steps[0]?.id]);
    expect(planWork({ title: 'R', steps: [{ title: 'A', chat: 'tests', after: [1] }] }, context())).toEqual({
      refusal: expect.stringContaining('only wait for steps before it'),
    });
  });

  it('keeps the material the person gave', () => {
    const contexts = [{ chatId: 'ops', chatName: 'Ops', text: 'Deploy is on Friday.' }];
    expect(planned({ title: 'R', steps: [{ title: 'A', chat: 'tests' }] }, context({ contexts })).contexts).toEqual(
      contexts,
    );
  });
});

describe('running a work', () => {
  const twoSteps = () =>
    planned({
      title: 'Release',
      steps: [
        { title: 'Run the tests', chat: 'tests', why: 'It knows the suite' },
        { title: 'Write the notes', chat: 'docs', after: [1] },
      ],
    });

  it('sends a step only once the steps it needs are done', () => {
    let work = twoSteps();
    const [first, second] = work.steps.map((s) => s.id) as [string, string];
    expect(readySteps(work).map((s) => s.id)).toEqual([first]);
    work = startAttempt(work, first, 'a1', 'tests', 200);
    expect(readySteps(work)).toEqual([]);
    work = settleStep(work, first, 'a1', { answer: '2 tests fail', error: null }, 300);
    expect(work.steps[0]).toMatchObject({
      status: 'done',
      result: { text: '2 tests fail', chatId: 'tests', chatName: 'Test review', attemptId: 'a1' },
    });
    expect(readySteps(work).map((s) => s.id)).toEqual([second]);
  });

  it('ignores a late answer of an older attempt, so a retry never doubles a step', () => {
    let work = twoSteps();
    const first = work.steps[0]?.id as string;
    work = startAttempt(work, first, 'a1', 'tests', 200);
    work = settleStep(work, first, 'a1', { answer: null, error: 'boom' }, 250);
    expect(work.steps[0]?.status).toBe('failed');
    expect(work.status).toBe('needs-you');
    work = retryWork(work);
    work = startAttempt(work, first, 'a2', 'tests', 260);
    expect(settleStep(work, first, 'a1', { answer: 'late', error: null }, 270)).toBe(work);
    work = settleStep(work, first, 'a2', { answer: 'ok', error: null }, 280);
    expect(work.steps[0]?.attempts.map((a) => [a.id, a.outcome])).toEqual([
      ['a1', 'failed'],
      ['a2', 'answered'],
    ]);
    // A done step is not sent again by another retry.
    expect(retryWork(work).steps[0]?.status).toBe('done');
  });

  it('marks a step failed when its message was never read or no answer came', () => {
    let work = twoSteps();
    const first = work.steps[0]?.id as string;
    work = startAttempt(work, first, 'a1', 'tests', 200);
    const unread = settleStep(work, first, 'a1', { answer: null, error: 'the chat was deleted', unread: true }, 210);
    expect(unread.steps[0]).toMatchObject({ status: 'failed', note: 'Not read: the chat was deleted' });
    const silent = settleStep(work, first, 'a1', { answer: null, error: null }, 210);
    expect(silent.steps[0]).toMatchObject({ status: 'failed', note: 'Ended without an answer' });
  });

  it('stops only the steps not done yet, and keeps the results', () => {
    let work = twoSteps();
    const [first, second] = work.steps.map((s) => s.id) as [string, string];
    work = startAttempt(work, first, 'a1', 'tests', 200);
    work = settleStep(work, first, 'a1', { answer: 'ok', error: null }, 210);
    work = startAttempt(work, second, 'a2', 'docs', 220);
    work = stopWork(work, 230);
    expect(work.status).toBe('stopped');
    expect(work.steps.map((s) => s.status)).toEqual(['done', 'stopped']);
    expect(work.steps[1]?.attempts[0]).toMatchObject({ outcome: 'stopped', endedAt: 230 });
    expect(readySteps(work)).toEqual([]);
    expect(retryWork(work).status).toBe('running');
  });

  it('after a restart, a step that was running is stopped and its done results stay', () => {
    let work = twoSteps();
    const [first, second] = work.steps.map((s) => s.id) as [string, string];
    work = startAttempt(work, first, 'a1', 'tests', 200);
    work = settleStep(work, first, 'a1', { answer: 'ok', error: null }, 210);
    work = startAttempt(work, second, 'a2', 'docs', 220);
    const after = recoverAfterRestart(work, 500);
    expect(after.status).toBe('needs-you');
    expect(after.steps[0]?.result?.text).toBe('ok');
    expect(after.steps[1]).toMatchObject({ status: 'stopped', note: 'Moxxy closed while this step ran' });
    expect(after.steps[1]?.attempts[0]?.outcome).toBe('interrupted');
  });

  it('lets the person give a step not started yet to another chat, or reword it', () => {
    const work = twoSteps();
    const second = work.steps[1]?.id as string;
    const moved = assignStep(work, second, { chatId: 'ops', chatName: 'Ops' });
    if ('refusal' in moved) throw new Error(moved.refusal);
    expect(moved.work.steps[1]?.assignee).toEqual({ chatId: 'ops', chatName: 'Ops', by: 'person' });
    const reworded = editStep(moved.work, second, 'Write the release notes');
    if ('refusal' in reworded) throw new Error(reworded.refusal);
    expect(reworded.work.steps[1]?.title).toBe('Write the release notes');

    const first = work.steps[0]?.id as string;
    const running = startAttempt(work, first, 'a1', 'tests', 200);
    expect(assignStep(running, first, { chatId: 'ops', chatName: 'Ops' })).toEqual({
      refusal: expect.stringContaining('already'),
    });
  });
});

describe('the messages of a work', () => {
  it('tells a chat its step, why it, and the results and material it builds on', () => {
    let work = planned(
      {
        title: 'Release',
        steps: [
          { title: 'Run the tests', chat: 'tests' },
          { title: 'Write the notes', chat: 'docs', why: 'It writes our docs', after: [1] },
        ],
      },
      context({ contexts: [{ chatId: 'ops', chatName: 'Ops', text: 'Deploy is on Friday.' }] }),
    );
    const first = work.steps[0]?.id as string;
    work = startAttempt(work, first, 'a1', 'tests', 200);
    work = settleStep(work, first, 'a1', { answer: '2 tests fail', error: null }, 210);
    const step = work.steps[1];
    if (!step) throw new Error('Missing second step');
    const prompt = stepPrompt(work, step);
    expect(prompt).toContain('shared work "Release"');
    expect(prompt).toContain('#Release planning');
    expect(prompt).toContain('Your step (2 of 2): Write the notes');
    expect(prompt).toContain('Why you: It writes our docs');
    expect(prompt).toContain('Step 1 "Run the tests" by #Test review:\n2 tests fail');
    expect(prompt).toContain('From #Ops:\nDeploy is on Friday.');
  });

  it('gives the leading chat every step’s result with its author', () => {
    let work = planned({ title: 'Release', steps: [{ title: 'Run the tests', chat: 'tests' }] });
    const first = work.steps[0]?.id as string;
    work = startAttempt(work, first, 'a1', 'tests', 200);
    work = settleStep(work, first, 'a1', { answer: '2 tests fail', error: null }, 210);
    expect(reportPrompt(work)).toContain('1. Run the tests (#Test review):\n2 tests fail');
  });
});
