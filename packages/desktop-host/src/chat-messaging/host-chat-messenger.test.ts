/**
 * The chat messenger as the desktop app wires it: a message to a chat whose
 * runner is not running starts that runner first (in the chat's own folder),
 * the message runs on that chat's own model, and the runner's chat tools reach
 * the messenger through the resolver every driver gets. Real chats from
 * chats.test-support; the runner pool is the one stand-in, because the real
 * pool spawns child processes.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { textReply, toolUseReply } from '@moxxy/testing';
import { cwdForSession } from '../desks';
import { publishDriver, unpublishDriver } from '../ipc/shared';
import { setSessionModel } from '../session-models';
import path from 'node:path';
import { SharedWorkStore } from '../shared-work/store';
import {
  chatsResolverFor,
  createHostChatMessenger,
  createHostSharedWork,
  setChatMessenger,
  setSharedWork,
} from './host-chat-messenger';
import { chat, drivers, testHome, until, useChatHome, workspace } from './chats.test-support';

useChatHome();

function publish(id: string) {
  const driver = drivers.get(id);
  if (!driver) throw new Error('Missing driver');
  publishDriver(id, driver);
}

afterEach(() => {
  for (const id of drivers.keys()) unpublishDriver(id);
  setChatMessenger(null);
  setSharedWork(null);
});

describe('createHostChatMessenger', () => {
  it('starts the other chat’s runner when it has none and runs the message on that chat’s model', async () => {
    const ws = await workspace(['Release planning', 'Test review']);
    const [aId, bId] = ws.ids as [string, string];
    const started: Array<{ id: string; cwd: string | null }> = [];
    let b: Awaited<ReturnType<typeof chat>> | undefined;
    const messenger = createHostChatMessenger({
      desks: ws.registry,
      pool: {
        getOrCreate: async (id, cwd) => {
          started.push({ id, cwd });
          if (id === bId && !b) {
            b = await chat(() => messenger, bId, [textReply('Two tests fail.')]);
            publish(bId);
          }
        },
      },
    });
    setSessionModel(bId, 'fake-other-model');
    const a = await chat(() => messenger, aId, [
      toolUseReply('message_chat', { chat: 'Test review', message: 'Which tests fail?' }, 'call-1'),
      textReply('Asked.'),
      textReply('Thanks.'),
    ]);
    publish(aId);

    await drivers.get(aId)?.enqueueTurn({ prompt: 'ask the test chat' });

    await until(() => a.prompts().length === 2);
    // B's runner is started for the message; the answer back makes sure A's is up too.
    expect(started).toEqual([
      { id: bId, cwd: cwdForSession(ws.desk, bId) },
      { id: aId, cwd: cwdForSession(ws.desk, aId) },
    ]);
    expect(b?.prompts().map((p) => p.text)).toEqual(['Which tests fail?']);
    expect(b?.requestedModels()).toEqual(['fake-other-model']);
    expect(a.prompts().at(-1)?.text).toBe('Two tests fail.');
  });

  it('answers the chat tools only once the app has set its messenger', async () => {
    const ws = await workspace(['Release planning', 'Test review']);
    const [aId] = ws.ids as [string, string];
    const resolver = chatsResolverFor(aId);
    expect((await resolver.list({ turnId: 't' })).text).toContain('not available');

    setChatMessenger(createHostChatMessenger({ desks: ws.registry, pool: { getOrCreate: async () => undefined } }));
    expect((await resolver.list({ turnId: 't' })).text).toContain('Test review');
  });
});

describe('createHostSharedWork', () => {
  it('starts shared work only once the app has set it, and tells the window of every change', async () => {
    const ws = await workspace(['Release planning', 'Test review']);
    const [aId, bId] = ws.ids as [string, string];
    const resolver = chatsResolverFor(aId);
    const request = { turnId: 't', title: 'Release', steps: [{ title: 'Run the tests', chat: bId }] };
    expect((await resolver.shareWork?.(request))?.text).toContain('not available');

    const changed: string[] = [];
    const pool = { getOrCreate: async () => undefined };
    const messenger = createHostChatMessenger({ desks: ws.registry, pool });
    const work = createHostSharedWork({
      desks: ws.registry,
      pool,
      store: new SharedWorkStore(path.join(testHome(), 'desktop', 'shared-work.json')),
      onChange: (w) => changed.push(w.status),
    });
    setSharedWork(work);
    const a = await chat(() => messenger, aId, [textReply('Summary')]);
    publish(aId);
    const b = await chat(() => messenger, bId, [textReply('Tests pass.')]);
    publish(bId);

    const answer = await resolver.shareWork?.(request);

    if (!answer) throw new Error('Missing response');
    expect(answer.work?.steps).toEqual([{ title: 'Run the tests', chatId: bId, chatName: 'Test review' }]);
    await until(() => changed.at(-1) === 'done');
    expect(b.prompts()).toHaveLength(1);
    expect(a.prompts()[0]?.text).toContain('Tests pass.');
    expect(changed[0]).toBe('running');
    work.dispose();
  });
});
