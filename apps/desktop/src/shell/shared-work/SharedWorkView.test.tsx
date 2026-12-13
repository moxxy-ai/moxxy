/**
 * The workspace's Shared work view: every work of the workspace, grouped as
 * running, needing the person, and finished, each as its full card. The real
 * stores and cards; only the IPC boundary is replaced.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { __resetDesksStoreForTests, __setApiOverride, desksStore, sharedWorkStore } from '@moxxy/client-core';
import type { SharedWork } from '@moxxy/desktop-ipc-contract';
import { SharedWorkViewHost } from './SharedWorkViewHost';
import { closeSharedWorkView, openSharedWorkView, sharedWorkViewDeskId } from './shared-work-view';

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
      sessions: [
        { id: 'lead', name: 'Release planning', createdAt: 1 },
        { id: 'tests', name: 'Test review', createdAt: 1 },
      ],
    },
  ],
};

function work(id: string, title: string, status: SharedWork['status'], createdAt: number): SharedWork {
  return {
    id,
    deskId: 'd-1',
    lead: { chatId: 'lead', chatName: 'Release planning' },
    title,
    status,
    steps: [
      {
        id: `${id}-s1`,
        title: 'Run the tests',
        why: '',
        assignee: { chatId: 'tests', chatName: 'Test review', by: 'auto' },
        after: [],
        status: status === 'done' ? 'done' : 'working',
        attempts: [],
      },
    ],
    contexts: [],
    reported: status === 'done',
    createdAt,
    updatedAt: createdAt,
  };
}

let works: SharedWork[];
let calls: Array<[string, unknown]>;

beforeEach(async () => {
  calls = [];
  works = [
    work('w1', 'Release', 'running', 3),
    work('w2', 'Hotfix', 'needs-you', 2),
    work('w3', 'Docs pass', 'done', 1),
  ];
  __setApiOverride({
    invoke: async (name: string, args: unknown) => {
      calls.push([name, args]);
      if (name === 'desks.list') return DESKS;
      if (name === 'sharedWork.list') return works;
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
  closeSharedWorkView();
  sharedWorkStore.reset();
  __resetDesksStoreForTests();
  __setApiOverride(null);
});

describe('the Shared work view', () => {
  it('shows nothing until it is opened for a workspace', () => {
    render(<SharedWorkViewHost />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('groups the workspace’s works as running, needing you and finished', async () => {
    render(<SharedWorkViewHost />);
    act(() => openSharedWorkView('d-1'));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText('Hotfix');
    expect(calls).toContainEqual(['sharedWork.list', { deskId: 'd-1' }]);
    const groups = within(dialog).getAllByTestId('shared-work-group');
    expect(groups.map((g) => [g.getAttribute('data-group'), within(g).getAllByTestId('shared-work').length])).toEqual([
      ['running', 1],
      ['needs-you', 1],
      ['finished', 1],
    ]);
    if (!groups[1]) throw new Error('Missing group');
    expect(within(groups[1]).getByText('Hotfix')).toBeTruthy();
  });

  it('opens the leading chat of a work and closes', async () => {
    render(<SharedWorkViewHost />);
    act(() => openSharedWorkView('d-1'));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText('Release');
    await act(async () => {
      const [button] = within(dialog).getAllByRole('button', { name: 'Open #Release planning' });
      if (!button) throw new Error('Missing chat button');
      fireEvent.click(button);
    });
    expect(calls).toContainEqual(['sessions.setActive', { id: 'lead' }]);
    expect(sharedWorkViewDeskId()).toBeNull();
  });

  it('says how to start one when the workspace has none', async () => {
    works = [];
    render(<SharedWorkViewHost />);
    act(() => openSharedWorkView('d-1'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/No shared work in this workspace yet/)).toBeTruthy();
  });
});
