/**
 * sharedWork.* handlers on a fake CommandBus over a real coordinator, store
 * file and workspace registry. Delivery is the one stand-in: it refuses, as
 * when a chat's runner cannot start, so no runner is needed.
 */
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ ipcMain: { handle: () => undefined } }));

import type { CommandBus } from '@moxxy/desktop-ipc-contract/bus';
import type { IpcCommandName, SharedWork } from '@moxxy/desktop-ipc-contract';
import { testHome, until, useChatHome, workspace } from '../chat-messaging/chats.test-support';
import { SharedWorkCoordinator } from '../shared-work/coordinator';
import { SharedWorkStore } from '../shared-work/store';
import { setActiveBus } from './shared';
import { registerSharedWorkHandlers } from './shared-work';

useChatHome();

type Handler = (args?: unknown) => Promise<unknown>;

function registered(coordinator: () => SharedWorkCoordinator | null): Map<string, Handler> {
  const handlers = new Map<string, Handler>();
  setActiveBus({
    handle: (channel: IpcCommandName, fn: Handler) => handlers.set(channel, fn),
  } as unknown as CommandBus);
  registerSharedWorkHandlers(coordinator);
  return handlers;
}

async function started() {
  const ws = await workspace(['Release planning', 'Test review', 'Docs']);
  const [leadId, testsId, docsId] = ws.ids as [string, string, string];
  const coordinator = new SharedWorkCoordinator({
    registry: ws.registry,
    deliver: async () => {
      throw new Error('that chat did not start in time');
    },
    driverOf: () => undefined,
    store: new SharedWorkStore(path.join(testHome(), 'desktop', 'shared-work.json')),
  });
  await coordinator.start(leadId, {
    turnId: 't',
    title: 'Release',
    steps: [
      { title: 'Run the tests', chat: testsId },
      { title: 'Write the notes', chat: docsId, after: [1] },
    ],
  });
  await until(() => coordinator.list()[0]?.status === 'needs-you');
  return { ws, coordinator, testsId, docsId };
}

describe('sharedWork handlers', () => {
  it('lists a workspace’s works, and none before shared work is set up', async () => {
    expect(await registered(() => null).get('sharedWork.list')?.()).toEqual([]);
    const { ws, coordinator } = await started();
    const handlers = registered(() => coordinator);
    expect(((await handlers.get('sharedWork.list')?.({ deskId: ws.desk.id })) as SharedWork[]).map((w) => w.title)).toEqual([
      'Release',
    ]);
    expect(await handlers.get('sharedWork.list')?.({ deskId: 'another' })).toEqual([]);
  });

  it('gives a step to another chat, rewords it, retries and stops the work', async () => {
    const { coordinator, testsId } = await started();
    const handlers = registered(() => coordinator);
    const work = coordinator.list()[0];
    if (!work || !work.steps[0] || !work.steps[1]) throw new Error('Missing steps');
    const second = work.steps[1].id;

    const moved = (await handlers.get('sharedWork.assign')?.({ workId: work.id, stepId: second, chatId: testsId })) as SharedWork;
    expect(moved.steps[1]?.assignee).toMatchObject({ chatId: testsId, by: 'person' });
    const reworded = (await handlers.get('sharedWork.editStep')?.({
      workId: work.id,
      stepId: second,
      title: 'Write the release notes',
    })) as SharedWork;
    expect(reworded.steps[1]?.title).toBe('Write the release notes');

    const retried = (await handlers.get('sharedWork.retry')?.({ workId: work.id })) as SharedWork;
    expect(retried.steps[0]?.attempts.length).toBeGreaterThanOrEqual(1);
    await until(() => coordinator.get(work.id)?.steps[0]?.attempts.length === 2);

    const stopped = (await handlers.get('sharedWork.stop')?.({ workId: work.id })) as SharedWork;
    expect(stopped.status).toBe('stopped');
  });

  it('says plainly when a change is not possible', async () => {
    const { coordinator, ws } = await started();
    const handlers = registered(() => coordinator);
    const work = coordinator.list()[0];
    if (!work || !work.steps[0] || !work.steps[1]) throw new Error('Missing steps');
    await expect(
      handlers.get('sharedWork.assign')?.({ workId: work.id, stepId: work.steps[0].id, chatId: ws.ids[0] }),
    ).rejects.toThrow('Pick another chat of this workspace.');
    await expect(registered(() => null).get('sharedWork.stop')?.({ workId: work.id })).rejects.toThrow(
      'Shared work is not available right now.',
    );
  });
});

it('prevents ordinary shared work from being handed off or voted on', async () => {
  const { coordinator, testsId } = await started();
  const handlers = registered(() => coordinator);
  const workId = coordinator.list()[0]?.id;
  await expect(handlers.get('sharedWork.revise')?.({ workId, proposal: 'Monday' })).rejects.toThrow(/decision/i);
  await expect(handlers.get('sharedWork.execute')?.({ workId, chatId: testsId })).rejects.toThrow(/agreement/i);
});
