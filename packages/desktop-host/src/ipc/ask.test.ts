import { expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ ipcMain: { handle: () => undefined } }));

import type { AskRequest, IpcCommandName } from '@moxxy/desktop-ipc-contract';
import type { CommandBus } from '@moxxy/desktop-ipc-contract/bus';
import { openAsk } from '../ask-broker';
import { registerAskHandlers } from './ask';
import { setActiveBus } from './shared';

it('tells a window that opens later what still waits for an answer, and nothing that was answered', async () => {
  const handlers = new Map<IpcCommandName, (args?: unknown) => Promise<unknown>>();
  setActiveBus({ handle: (channel, handler) => handlers.set(channel, handler as never) } as CommandBus);
  registerAskHandlers();
  const pending = () => handlers.get('ask.pending')!();

  const asked: AskRequest[] = [];
  const ask = (name: string) =>
    openAsk({ workspaceId: 'chat-1', kind: 'permission', tool: { name, input: {} } }, (channel, payload) => {
      if (channel === 'ask.request') asked.push(payload as AskRequest);
    });
  const [first, second] = [ask('Write'), ask('Bash')];
  expect(asked.map((a) => a.tool?.name)).toEqual(['Write', 'Bash']);
  expect(await pending()).toEqual(asked);

  await handlers.get('ask.respond')!({ requestId: asked[0]!.requestId, response: { mode: 'allow' } });
  await expect(first).resolves.toEqual({ mode: 'allow' });
  expect(await pending()).toEqual([asked[1]]);

  await handlers.get('ask.respond')!({ requestId: asked[1]!.requestId, response: { mode: 'deny' } });
  await second;
  expect(await pending()).toEqual([]);
});
