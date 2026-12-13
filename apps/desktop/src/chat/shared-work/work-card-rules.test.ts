import { describe, expect, it } from 'vitest';
import type { SharedWork, WorkStep } from '@moxxy/desktop-ipc-contract';
import type { SharedWorkDisplay } from '@moxxy/sdk/tool-display';
import { workCardView } from './work-card-rules';

const display: SharedWorkDisplay = {
  kind: 'shared-work',
  workId: 'w1',
  title: 'Release',
  steps: [
    { title: 'Run the tests', chatId: 'tests', chatName: 'Test review' },
    { title: 'Write the notes', chatId: 'docs', chatName: 'Docs' },
  ],
};

function step(over: Partial<WorkStep> & Pick<WorkStep, 'id'>): WorkStep {
  return {
    title: `Step ${over.id}`,
    why: '',
    assignee: { chatId: 'tests', chatName: 'Test review', by: 'person' },
    after: [],
    status: 'waiting',
    attempts: [],
    ...over,
  };
}

function work(steps: WorkStep[], over: Partial<SharedWork> = {}): SharedWork {
  return {
    id: 'w1',
    deskId: 'd1',
    lead: { chatId: 'lead', chatName: 'Release planning' },
    title: 'Release',
    status: 'running',
    steps,
    contexts: [],
    reported: false,
    createdAt: 1,
    updatedAt: 1,
    ...over,
  };
}

describe('workCardView', () => {
  it('shows who does what, why, and how far each step is', () => {
    const view = workCardView(
      work([
        step({
          id: 's1',
          why: 'It knows the suite',
          status: 'done',
          result: { text: '2 fail', chatId: 'tests', chatName: 'Test review', attemptId: 'a' },
        }),
        step({ id: 's2', status: 'working', assignee: { chatId: 'docs', chatName: 'Docs', by: 'auto' } }),
        step({ id: 's3', after: ['s2'] }),
      ]),
      display,
    );
    expect(view.progressText).toBe('1 of 3 done');
    expect(view.modeText).toBe('Assigned by you and Moxxy');
    expect(view.statusText).toBe('Running');
    expect(view.steps.map((s) => [s.number, s.statusText, s.tone])).toEqual([
      [1, 'Done', 'done'],
      [2, 'Working…', 'live'],
      [3, 'Waits for step 2', 'dim'],
    ]);
    expect(view.steps[0]).toMatchObject({ why: 'It knows the suite', result: { text: '2 fail', chatName: 'Test review' } });
    expect(view.steps.map((s) => s.open)).toEqual([false, false, true]);
    expect(view).toMatchObject({ canStop: true, canRetry: false });
  });

  it('says why a step failed or stopped and offers a retry', () => {
    const view = workCardView(
      work(
        [
          step({ id: 's1', status: 'failed', note: 'Ended without an answer' }),
          step({ id: 's2', status: 'stopped', note: 'Moxxy closed while this step ran' }),
        ],
        { status: 'needs-you' },
      ),
      display,
    );
    expect(view.statusText).toBe('Needs you');
    expect(view.steps.map((s) => [s.statusText, s.tone])).toEqual([
      ['Failed: Ended without an answer', 'warn'],
      ['Stopped: Moxxy closed while this step ran', 'warn'],
    ]);
    expect(view).toMatchObject({ canRetry: true, canStop: true, modeText: 'Assigned by you' });
  });

  it('offers nothing to change once the work is done', () => {
    const done = workCardView(work([step({ id: 's1', status: 'done' })], { status: 'done', reported: true }), display);
    expect(done).toMatchObject({ statusText: 'Done', canRetry: false, canStop: false });
  });

  it('shows the plan as it left when the host does not know the work', () => {
    const view = workCardView(null, display);
    expect(view.live).toBe(false);
    expect(view.statusText).toBe('');
    expect(view.steps.map((s) => [s.title, s.chatName, s.open])).toEqual([
      ['Run the tests', 'Test review', false],
      ['Write the notes', 'Docs', false],
    ]);
    expect(view).toMatchObject({ canRetry: false, canStop: false });
  });
});

it('explains why a queued step is waiting', () => {
  const view = workCardView(work([step({ id: 's1', status: 'working', note: 'Queued · chat busy' })]), display);
  expect(view.steps[0]?.statusText).toBe('Queued · chat busy');
});
