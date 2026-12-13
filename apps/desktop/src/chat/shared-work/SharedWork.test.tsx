/**
 * A shared work drawn under the leading chat's message as a card: who does
 * which step and why, how far each is, the results and their authors, and what
 * the person can do (give a step to another chat, reword it, retry, stop).
 * The real block view, stores and hooks; only the IPC boundary is replaced.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { __resetDesksStoreForTests, __setApiOverride, desksStore, sharedWorkStore } from '@moxxy/client-core';
import type { ToolCallBlockData } from '@moxxy/chat-model';
import type { SharedWork } from '@moxxy/desktop-ipc-contract';
import type { SharedWorkDisplay } from '@moxxy/sdk';
import { BlockView } from '../blocks/BlockView';

const session = (id: string, name: string) => ({ id, name, createdAt: 1, model: null });
const DESKS = {
  activeId: 'd-1',
  desks: [
    {
      id: 'd-1',
      name: 'Project',
      cwd: '/p',
      color: '#888',
      createdAt: 1,
      activeSessionId: 'lead',
      sessions: [session('lead', 'Release planning'), session('tests', 'Test review'), session('docs', 'Docs'), session('ops', 'Ops')],
    },
  ],
};

const display: SharedWorkDisplay = {
  kind: 'shared-work',
  workId: 'w1',
  title: 'Release',
  steps: [
    { title: 'Run the tests', chatId: 'tests', chatName: 'Test review' },
    { title: 'Write the notes', chatId: 'docs', chatName: 'Docs' },
  ],
};

const WORK: SharedWork = {
  id: 'w1',
  deskId: 'd-1',
  lead: { chatId: 'lead', chatName: 'Release planning' },
  title: 'Release',
  status: 'running',
  steps: [
    {
      id: 's1',
      title: 'Run the tests',
      why: 'It knows the suite',
      assignee: { chatId: 'tests', chatName: 'Test review', by: 'person' },
      after: [],
      status: 'done',
      attempts: [],
      result: { text: 'Two tests fail.', chatId: 'tests', chatName: 'Test review', attemptId: 'a1' },
    },
    {
      id: 's2',
      title: 'Write the notes',
      why: '',
      assignee: { chatId: 'docs', chatName: 'Docs', by: 'auto' },
      after: ['s1'],
      status: 'failed',
      note: 'Ended without an answer',
      attempts: [],
    },
  ],
  contexts: [{ chatId: 'ops', chatName: 'Ops', text: 'Deploy is on Friday.' }],
  reported: false,
  createdAt: 1,
  updatedAt: 1,
};

let calls: Array<[string, unknown]>;
let known: SharedWork[];
let refuse: string | null;

beforeEach(async () => {
  calls = [];
  known = [{ ...WORK, status: 'needs-you' }];
  refuse = null;
  __setApiOverride({
    invoke: async (name: string, args: unknown) => {
      calls.push([name, args]);
      if (name === 'desks.list') return DESKS;
      if (name === 'sharedWork.list') return known;
      if (name.startsWith('sharedWork.')) {
        if (refuse) throw new Error(refuse);
        return { ...WORK, status: name === 'sharedWork.stop' ? 'stopped' : 'running', updatedAt: 2 };
      }
      return undefined;
    },
    subscribe: () => () => {},
  } as never);
  await act(async () => {
    await desksStore.refresh();
  });
});

afterEach(() => {
  cleanup();
  sharedWorkStore.reset();
  __resetDesksStoreForTests();
  __setApiOverride(null);
});

function shareWorkBlock(): ToolCallBlockData {
  return {
    id: 'call-w',
    kind: 'tool-call',
    request: { type: 'tool_call_requested', name: 'share_work', callId: 'call-w', input: {}, ts: 1 },
    outcome: { type: 'tool_result', ok: true, callId: 'call-w', output: { forModel: 'Started', display } },
  } as unknown as ToolCallBlockData;
}

async function renderCard() {
  render(<BlockView block={shareWorkBlock()} />);
  return screen.findByText('Needs you');
}

describe('the shared work card', () => {
  it('shows each step with its chat, why, status and result with its author', async () => {
    await renderCard();
    const card = screen.getByTestId('shared-work');
    expect(within(card).getByText('Release')).toBeTruthy();
    expect(within(card).getByText('1 of 2 done')).toBeTruthy();
    expect(within(card).getByText('Assigned by you and Moxxy')).toBeTruthy();
    const [first, second] = within(card).getAllByTestId('work-step');
    if (!first || !second) throw new Error('Missing steps');
    expect(within(first).getByText('Run the tests')).toBeTruthy();
    expect(within(first).getByRole('button', { name: 'Open #Test review' })).toBeTruthy();
    expect(within(first).getByText('It knows the suite')).toBeTruthy();
    expect(within(first).getByText('Two tests fail.')).toBeTruthy();
    expect(within(second).getByText('Failed: Ended without an answer')).toBeTruthy();
    expect(within(card).getByText('Deploy is on Friday.')).toBeTruthy();
  });

  it('gives a failed step to another chat of the workspace, never to the leading one', async () => {
    await renderCard();
    const [, second] = screen.getAllByTestId('work-step');
    if (!second) throw new Error('Missing second step');
    const select = within(second).getByRole('combobox', { name: 'Who does step 2' });
    const options = within(select).getAllByRole('option').map((o) => o.textContent);
    expect(options).toEqual(['#Test review', '#Docs', '#Ops']);
    await act(async () => {
      fireEvent.change(select, { target: { value: 'ops' } });
    });
    expect(calls).toContainEqual(['sharedWork.assign', { workId: 'w1', stepId: 's2', chatId: 'ops' }]);
  });

  it('rewords a step that has not run yet', async () => {
    await renderCard();
    const [, second] = screen.getAllByTestId('work-step');
    if (!second) throw new Error('Missing second step');
    fireEvent.click(within(second).getByRole('button', { name: 'Change step 2' }));
    const field = within(second).getByRole('textbox', { name: 'Step 2' });
    fireEvent.change(field, { target: { value: 'Write the release notes' } });
    await act(async () => {
      fireEvent.click(within(second).getByRole('button', { name: 'Save' }));
    });
    expect(calls).toContainEqual(['sharedWork.editStep', { workId: 'w1', stepId: 's2', title: 'Write the release notes' }]);
  });

  it('retries and stops the work, and says why when the host refuses', async () => {
    await renderCard();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    });
    expect(calls).toContainEqual(['sharedWork.retry', { workId: 'w1' }]);
    refuse = 'That shared work no longer exists.';
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    });
    expect(calls).toContainEqual(['sharedWork.stop', { workId: 'w1' }]);
    expect(screen.getByRole('alert').textContent).toContain('That shared work no longer exists.');
  });

  it('shows the plan as it left when the host does not know the work', async () => {
    known = [];
    render(<BlockView block={shareWorkBlock()} />);
    const card = await screen.findByTestId('shared-work');
    expect(within(card).getAllByTestId('work-step')).toHaveLength(2);
    expect(within(card).queryByRole('button', { name: 'Stop' })).toBeNull();
    expect(within(card).queryByRole('combobox')).toBeNull();
  });
});

describe('decisions in shared work', () => {
  function decision(agreed: boolean): SharedWork {
    const votes = [
      { chatId: 'tests', chatName: 'Test review', choice: 'accept' as const, reason: 'Green' },
      { chatId: 'docs', chatName: 'Docs', choice: agreed ? 'accept' as const : 'object' as const, reason: agreed ? 'Ready' : 'Missing notes' },
    ];
    return {
      ...WORK, status: 'done', reported: true,
      decision: {
        phase: 'complete', positions: WORK.steps,
        rounds: [{ version: 1, proposal: 'Ship **Friday**', agreed, votes, reviews: [] }],
      },
    };
  }

  it('shows the objection and sends the revised proposal without executing anything', async () => {
    known = [decision(false)];
    render(<BlockView block={shareWorkBlock()} />);
    await screen.findByText('1/2 accepted');
    expect(screen.getByText('Missing notes')).toBeTruthy();
    expect(screen.getByText('Friday').tagName).toBe('STRONG');
    expect(screen.queryByRole('button', { name: 'Hand off for execution' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Revise proposal' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Proposal' }), { target: { value: 'Ship Monday' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Ask again' })));
    expect(calls).toContainEqual(['sharedWork.revise', { workId: 'w1', proposal: 'Ship Monday' }]);
  });

  it('requires an explicit choice of executor after unanimous agreement', async () => {
    known = [decision(true)];
    render(<BlockView block={shareWorkBlock()} />);
    await screen.findByText('Agreed 2/2');
    const handoff = screen.getByRole('button', { name: 'Hand off for execution' });
    expect(handoff).toBeDisabled();
    fireEvent.change(screen.getByRole('combobox', { name: 'Execute in chat' }), { target: { value: 'docs' } });
    await act(async () => fireEvent.click(handoff));
    expect(calls).toContainEqual(['sharedWork.execute', { workId: 'w1', chatId: 'docs' }]);
  });
});

it('requires a check of interrupted changes before retrying', async () => {
  known = [{
    ...WORK, status: 'needs-you', steps: WORK.steps.map((s) => s.status === 'done' ? s : {
      ...s, status: 'stopped', attempts: [{ id: 'a', chatId: 'docs', startedAt: 1, endedAt: 2, outcome: 'interrupted' }],
    }),
  }];
  await renderCard();
  const retry = screen.getByRole('button', { name: 'Retry' });
  expect(retry).toBeDisabled();
  fireEvent.click(screen.getByRole('checkbox', { name: /checked the interrupted steps/i }));
  await act(async () => fireEvent.click(retry));
  expect(calls).toContainEqual(['sharedWork.retry', { workId: 'w1', reviewed: true }]);
});
