/**
 * sharedWork.* — the window reads the workspace's shared work and acts on its
 * card: give a step to another chat, reword it, retry, stop. The coordinator
 * is read when a command comes, so it may be set up after the handlers.
 */
import type { SharedWorkCoordinator } from '../shared-work/coordinator.js';
import { handle } from './shared.js';

export function registerSharedWorkHandlers(coordinator: () => SharedWorkCoordinator | null): void {
  const must = (): SharedWorkCoordinator => {
    const current = coordinator();
    if (!current) throw new Error('Shared work is not available right now.');
    return current;
  };
  handle('sharedWork.list', async (args) => coordinator()?.list(args?.deskId) ?? []);
  handle('sharedWork.assign', async ({ workId, stepId, chatId }) => must().assign(workId, stepId, chatId));
  handle('sharedWork.editStep', async ({ workId, stepId, title }) => must().editStep(workId, stepId, title));
  handle('sharedWork.retry', async ({ workId, reviewed }) => must().retry(workId, reviewed));
  handle('sharedWork.revise', async ({ workId, proposal }) => must().revise(workId, proposal));
  handle('sharedWork.execute', async ({ workId, chatId }) => must().execute(workId, chatId));
  handle('sharedWork.stop', async ({ workId }) => must().stop(workId));
}
