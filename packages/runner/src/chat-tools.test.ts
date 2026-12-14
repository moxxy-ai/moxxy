/**
 * Talking to other chats: the runner offers `list_chats` and `message_chat`
 * once a client that can deliver between chats (the desktop) is attached, and
 * hands every call to that client. A turn can also carry where it came from
 * (`origin`), so a message from another chat is recorded as such. Real runner
 * and RemoteSession; only the model is scripted.
 */
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Session, autoAllowResolver, silentLogger } from '@moxxy/core';
import { definePlugin, defineProvider } from '@moxxy/sdk';
import { defaultModePlugin } from '@moxxy/mode-default';
import { FakeProvider, textReply, toolUseReply } from '@moxxy/testing';
import { connectRemoteSession, type RemoteSession } from './remote-session.js';
import { startRunnerServer, type RunnerServer } from './server.js';
import { platformSocket } from './socket-path.js';

const servers: RunnerServer[] = [];
const remotes: RemoteSession[] = [];

afterEach(async () => {
  await Promise.all(remotes.splice(0).map((r) => r.close()));
  await Promise.all(servers.splice(0).map((s) => s.close()));
});

async function serve(provider: FakeProvider): Promise<{ session: Session; socketPath: string }> {
  const session = new Session({ cwd: process.cwd(), logger: silentLogger, permissionResolver: autoAllowResolver });
  session.pluginHost.registerStatic(defaultModePlugin);
  session.pluginHost.registerStatic(
    definePlugin({
      name: 'chat-tools-test',
      providers: [defineProvider({ name: provider.name, models: [...provider.models], createClient: () => provider })],
    }),
  );
  session.providers.setActive(provider.name);
  const name = `moxxy-chat-tools-${Math.random().toString(36).slice(2, 10)}`;
  const socketPath = platformSocket(name, path.join(os.tmpdir(), `${name}.sock`));
  servers.push(await startRunnerServer(session, { socketPath }));
  return { session, socketPath };
}

async function connect(socketPath: string): Promise<RemoteSession> {
  const remote = await connectRemoteSession({ socketPath, role: 'chat-tools-test' });
  remotes.push(remote);
  return remote;
}

async function runToEnd(remote: RemoteSession, prompt: string, opts = {}): Promise<void> {
  for await (const _e of remote.runTurn(prompt, opts)) void _e;
}

async function until(predicate: () => boolean): Promise<void> {
  const deadline = Date.now() + 3000;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
}

describe('chat tools on the runner', () => {
  it('offers no chat tools until a client that delivers between chats attaches', async () => {
    const { session, socketPath } = await serve(new FakeProvider({ script: [textReply('ok')] }));
    const remote = await connect(socketPath);
    expect(session.tools.has('message_chat')).toBe(false);
    expect(session.tools.has('list_chats')).toBe(false);

    remote.setChatsResolver({ list: async () => ({ text: '' }), message: async () => ({ text: '' }) });
    await until(() => session.tools.has('message_chat'));
    expect(session.tools.has('list_chats')).toBe(true);
    const description = session.tools.list().find((tool) => tool.name === 'message_chat')?.description;
    expect(description).toContain('earlier discussion');
    expect(description).toContain('review each result');
  });

  it('hands message_chat to the client that runs the turn and gives the model its answer', async () => {
    const provider = new FakeProvider({
      script: [
        toolUseReply('message_chat', { chat: 'Test review', message: 'Which tests fail?' }, 'call-1'),
        textReply('Asked.'),
      ],
    });
    const { session, socketPath } = await serve(provider);
    const remote = await connect(socketPath);
    const asked: Array<{ turnId: string; chat: string; message: string }> = [];
    remote.setChatsResolver({
      list: async () => ({ text: 'none' }),
      message: async (request) => {
        asked.push(request);
        return { text: 'Sent to #Test review. Its answer comes back as a new message.' };
      },
    });
    await until(() => session.tools.has('message_chat'));

    await runToEnd(remote, 'ask the test chat');

    expect(asked).toEqual([{ turnId: expect.any(String), chat: 'Test review', message: 'Which tests fail?' }]);
    const result = session.log.ofType('tool_result').find((e) => e.callId === 'call-1');
    expect(JSON.stringify(result?.output)).toContain('Sent to #Test review');
  });

  it('keeps a delivered message as a chat message every surface can draw, the model reading only the text', async () => {
    const provider = new FakeProvider({
      script: [toolUseReply('message_chat', { chat: 'Test review', message: 'Which tests fail?' }, 'call-1'), textReply('Asked.')],
    });
    const { session, socketPath } = await serve(provider);
    const remote = await connect(socketPath);
    remote.setChatsResolver({
      list: async () => ({ text: '' }),
      message: async () => ({
        text: 'Sent to #Test review.',
        delivered: { messageId: 'm-1', chatId: 's-b', chatName: 'Test review', queued: true },
      }),
    });
    await until(() => session.tools.has('message_chat'));

    await runToEnd(remote, 'ask the test chat');

    const result = session.log.ofType('tool_result').find((e) => e.callId === 'call-1');
    expect(result?.output).toEqual({
      forModel: 'Sent to #Test review.',
      display: {
        kind: 'chat-message',
        messageId: 'm-1',
        chatId: 's-b',
        chatName: 'Test review',
        message: 'Which tests fail?',
        delivery: 'queued',
      },
    });
    // The model reads the text, never the display.
    expect(JSON.stringify(provider.received.at(-1)?.messages)).toContain('Sent to #Test review.');
    expect(JSON.stringify(provider.received.at(-1)?.messages)).not.toContain('chat-message');
  });

  it('uses only the current question and offers no tools during a decision', async () => {
    const provider = new FakeProvider({ script: [textReply('Private answer'), textReply('ACCEPT: Reviewed')] });
    const { session, socketPath } = await serve(provider);
    const remote = await connect(socketPath);
    await runToEnd(remote, 'Private history');
    remote.setChatsResolver({ list: async () => ({ text: '' }), message: async () => ({ text: '' }) });
    await until(() => session.tools.has('share_work'));
    await runToEnd(remote, 'Review Friday', { origin: { kind: 'work', workId: 'w1', name: 'Release', analysis: true } });
    const request = provider.received.at(-1);
    expect(JSON.stringify(request?.messages)).not.toContain('Private');
    expect(JSON.stringify(request?.messages)).toContain('Review Friday');
    expect(request?.tools ?? []).toHaveLength(0);
    expect(request?.analysisOnly).toBe(true);
    expect(session.log.ofType('assistant_message').at(-1)?.content).toBe('ACCEPT: Reviewed');
    expect(session.log.ofType('user_prompt').at(-1)?.origin).toMatchObject({ analysis: true });
  });

  it('hands share_work to the client and keeps the started work for every surface to draw', async () => {
    const steps = [
      { title: 'Run the tests', chat: 'Test review', chosenByPerson: true },
      { title: 'Write the notes', why: 'It writes our docs', after: [1] },
    ];
    const provider = new FakeProvider({
      script: [toolUseReply('share_work', { title: 'Release', steps }, 'call-w'), textReply('Started.')],
    });
    const { session, socketPath } = await serve(provider);
    const remote = await connect(socketPath);
    const asked: unknown[] = [];
    remote.setChatsResolver({
      list: async () => ({ text: '' }),
      message: async () => ({ text: '' }),
      shareWork: async (request) => {
        asked.push(request);
        return {
          text: 'Started the shared work "Release".',
          work: {
            workId: 'w-1',
            title: 'Release',
            steps: [
              { title: 'Run the tests', chatId: 's-b', chatName: 'Test review' },
              { title: 'Write the notes', chatId: 's-c', chatName: 'Docs' },
            ],
          },
        };
      },
    });
    await until(() => session.tools.has('share_work'));

    await runToEnd(remote, 'split the release');

    expect(asked).toEqual([{ turnId: expect.any(String), title: 'Release', steps }]);
    const result = session.log.ofType('tool_result').find((e) => e.callId === 'call-w');
    expect(result?.output).toEqual({
      forModel: 'Started the shared work "Release".',
      display: {
        kind: 'shared-work',
        workId: 'w-1',
        title: 'Release',
        steps: [
          { title: 'Run the tests', chatId: 's-b', chatName: 'Test review' },
          { title: 'Write the notes', chatId: 's-c', chatName: 'Docs' },
        ],
      },
    });
  });

  it('tells the model when the client cannot share work', async () => {
    const provider = new FakeProvider({
      script: [toolUseReply('share_work', { title: 'R', steps: [{ title: 'A' }] }, 'call-w'), textReply('ok')],
    });
    const { session, socketPath } = await serve(provider);
    const remote = await connect(socketPath);
    remote.setChatsResolver({ list: async () => ({ text: '' }), message: async () => ({ text: '' }) });
    await until(() => session.tools.has('share_work'));

    await runToEnd(remote, 'split it');

    const result = session.log.ofType('tool_result').find((e) => e.callId === 'call-w');
    expect(JSON.stringify(result?.output)).toContain('cannot share work');
  });

  it('hands list_chats to the client and returns its list', async () => {
    const provider = new FakeProvider({ script: [toolUseReply('list_chats', {}, 'call-l'), textReply('ok')] });
    const { session, socketPath } = await serve(provider);
    const remote = await connect(socketPath);
    remote.setChatsResolver({
      list: async () => ({ text: '- Test review (id s-b), free' }),
      message: async () => ({ text: '' }),
    });
    await until(() => session.tools.has('list_chats'));
    await runToEnd(remote, 'who is here?');
    const result = session.log.ofType('tool_result').find((e) => e.callId === 'call-l');
    expect(JSON.stringify(result?.output)).toContain('Test review (id s-b)');
  });

  it('records where a turn came from when the client says', async () => {
    const { session, socketPath } = await serve(new FakeProvider({ script: [textReply('ok')] }));
    const remote = await connect(socketPath);
    const origin = {
      kind: 'chat' as const,
      name: 'Release planning',
      chat: { sessionId: 's-a', role: 'request' as const, conversationId: 'c-1', hop: 1, messageId: 'm-1' },
    };
    await runToEnd(remote, 'Which tests fail?', { origin });
    expect(session.log.ofType('user_prompt').at(-1)?.origin).toEqual(origin);
  });

  it('records the chats the person pointed to in a message', async () => {
    const { session, socketPath } = await serve(new FakeProvider({ script: [textReply('ok')] }));
    const remote = await connect(socketPath);
    const chats = [{ sessionId: 's-b', name: 'Test review' }];
    await runToEnd(remote, 'Ask #Test review which tests fail', { chats });
    expect(session.log.ofType('user_prompt').at(-1)?.chats).toEqual(chats);
  });

  it('records the parts of other chats the person took into a message', async () => {
    const { session, socketPath } = await serve(new FakeProvider({ script: [textReply('ok')] }));
    const remote = await connect(socketPath);
    const contexts = [{ sessionId: 's-ops', name: 'Ops', turnId: 't-src', text: 'Deploy is on Friday.' }];
    await runToEnd(remote, 'Plan around this', { contexts });
    expect(session.log.ofType('user_prompt').at(-1)?.contexts).toEqual(contexts);
  });

  it('records how the other chat answered when the reply says', async () => {
    const { session, socketPath } = await serve(new FakeProvider({ script: [textReply('ok')] }));
    const remote = await connect(socketPath);
    const origin = {
      kind: 'chat' as const,
      name: 'Test review',
      chat: { sessionId: 's-b', role: 'reply' as const, conversationId: 'c-1', hop: 1, messageId: 'm-1', outcome: 'unread' as const },
    };
    await runToEnd(remote, '#Test review could not answer', { origin });
    expect(session.log.ofType('user_prompt').at(-1)?.origin).toEqual(origin);
  });
});

it('projects only the assigned task into its own model context and keeps personal history separate', async () => {
  const provider = new FakeProvider({ script: [textReply('Private reply'), textReply('Work reply'), textReply('Back')] });
  const { session, socketPath } = await serve(provider);
  const remote = await connect(socketPath);
  await runToEnd(remote, 'Private history');
  await runToEnd(remote, 'Shared step', { origin: {
    kind: 'chat', name: 'Lead', workId: 'work',
    chat: { sessionId: 'lead', messageId: 'msg', hop: 1, role: 'request', conversationId: 'work' },
  } });
  await runToEnd(remote, 'Continue my conversation');
  const task = JSON.stringify(provider.received[1]?.messages);
  expect(task).toContain('Shared step');
  expect(task).not.toContain('Private');
  const personal = JSON.stringify(provider.received[2]?.messages);
  expect(personal).toContain('Private reply');
  expect(personal).not.toContain('Work reply');
  expect(session.log.ofType('assistant_message')).toHaveLength(3);
});
