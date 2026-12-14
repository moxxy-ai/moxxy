/**
 * Two chats of one workspace talk like colleagues: A writes to B with
 * `message_chat`, B answers in its own turn, and B's final answer comes back
 * to A by itself as a new message. Real runners, real RemoteSessions, real
 * SessionDrivers and a real workspace registry on a temp MOXXY_HOME; only the
 * models are scripted and the Electron window is a stand-in.
 */
import { describe, expect, it } from 'vitest';
import { toolUseReply, textReply } from '@moxxy/testing';
import type { WorkspaceRegistry } from '@moxxy/workspace-registry';
import { ChatMessenger } from './chat-messenger';
import { chat, drivers, until, useChatHome, workspace } from './chats.test-support';

useChatHome();

function messengerFor(registry: WorkspaceRegistry, maxHops = 10): ChatMessenger {
  return new ChatMessenger({
    registry,
    deliver: async (sessionId, request) => {
      const driver = drivers.get(sessionId);
      if (!driver) throw new Error(`no runner for ${sessionId}`);
      return driver.enqueueTurn(request);
    },
    driverOf: (sessionId) => drivers.get(sessionId),
    maxHops,
  });
}

describe('ChatMessenger, two chats talking', () => {
  it('ends only this exchange, removing its waiting messages without prompting the sender again', async () => {
    const ws = await workspace(['Release planning', 'Test review', 'Docs']);
    const [aId, bId, cId] = ws.ids as [string, string, string];
    const messenger = messengerFor(ws.registry);
    const a = await chat(() => messenger, aId, []);
    const b = await chat(() => messenger, bId, [], { held: true });
    const busy = drivers.get(bId);
    await busy?.enqueueTurn({ prompt: 'My own work' });
    await until(() => b.prompts().length === 1);
    const turn = busy?.activeForegroundTurnId();
    const first = await messenger.message(aId, { turnId: 'one', chat: bId, message: 'First' });
    await messenger.message(aId, { turnId: 'one', chat: bId, message: 'Related' });
    await messenger.message(aId, { turnId: 'two', chat: bId, message: 'Separate' });
    const id = first.delivered?.messageId ?? '';
    expect(messenger.pending(aId)).toContain(id);
    expect(messenger.pending(cId)).toEqual([]);
    await messenger.endExchange(cId, id);
    expect(busy?.queuedTurns()).toHaveLength(3);
    await messenger.endExchange(aId, id);
    expect(busy?.queuedTurns().map((q) => q.prompt)).toEqual(['Separate']);
    expect(busy?.activeForegroundTurnId()).toBe(turn);
    expect(messenger.pending(aId)).toHaveLength(1);
    expect(a.prompts()).toHaveLength(0);
    expect(messengerFor(ws.registry).pending(aId)).toEqual([]);
  });

  it('aborts an active exchange without sending a fresh turn back to its sender', async () => {
    const ws = await workspace(['Release planning', 'Test review']);
    const [aId, bId] = ws.ids as [string, string];
    const messenger = messengerFor(ws.registry);
    const a = await chat(() => messenger, aId, []);
    const b = await chat(() => messenger, bId, [], { held: true });
    const sent = await messenger.message(aId, { turnId: 'one', chat: bId, message: 'Ping' });
    await until(() => b.prompts().length === 1);
    await messenger.endExchange(aId, sent.delivered?.messageId ?? '');
    await until(() => drivers.get(bId)?.activeForegroundTurnId() === null);
    expect(messenger.pending(aId)).toEqual([]);
    expect(a.prompts()).toHaveLength(0);
  });

  it('delivers A’s message to B and brings B’s final answer back to A as a new message', async () => {
    const ws = await workspace(['Release planning', 'Test review']);
    const [aId, bId] = ws.ids as [string, string];
    const messenger = messengerFor(ws.registry);
    const a = await chat(() => messenger, aId, [
      toolUseReply('message_chat', { chat: 'Test review', message: 'Which tests fail?' }, 'call-1'),
      textReply('Asked the test chat.'),
      textReply('Thanks, I will plan the fixes.'),
    ]);
    const b = await chat(() => messenger, bId, [textReply('Two tests fail in runner-pool.')]);

    await drivers.get(aId)?.enqueueTurn({ prompt: 'Ask #Test review which tests fail' });

    await until(() => a.prompts().length === 2);
    const toB = b.prompts().at(-1);
    expect(toB?.text).toBe('Which tests fail?');
    expect(toB?.origin).toMatchObject({
      kind: 'chat',
      name: 'Release planning',
      chat: { sessionId: aId, role: 'request', hop: 1 },
    });
    const back = a.prompts().at(-1);
    expect(back?.text).toBe('Two tests fail in runner-pool.');
    expect(back?.origin).toMatchObject({
      kind: 'chat',
      name: 'Test review',
      chat: { sessionId: bId, role: 'reply', hop: 1, outcome: 'answered' },
    });
    // The reply carries the id of the message it answers, as does A's sent message.
    const messageId = toB?.origin?.chat?.messageId;
    expect(messageId).toEqual(expect.any(String));
    expect(back?.origin?.chat?.messageId).toBe(messageId);
    expect(a.toolOutput('call-1')).toContain(`"messageId":"${messageId}"`);
    expect(a.toolOutput('call-1')).toContain('"delivery":"sent"');
    expect(a.toolOutput('call-1')).toContain('Sent to #Test review');
    // Exactly one turn per message, and the reply does not bounce on by itself.
    await until(() => a.session.log.ofType('assistant_message').length === 2);
    await until(() => messenger.pending(aId).length === 0);
    expect(b.prompts()).toHaveLength(1);
  });

  it('returns each result to the lead for the next step until the lead finishes', async () => {
    const ws = await workspace(['Release planning', 'Test review']);
    const [aId, bId] = ws.ids as [string, string];
    const messenger = messengerFor(ws.registry);
    const a = await chat(() => messenger, aId, [
      toolUseReply('message_chat', { chat: bId, message: 'Which tests fail?' }, 'call-1'),
      textReply('Asked.'),
      toolUseReply('message_chat', { chat: bId, message: 'Is the runner-pool one a regression?' }, 'call-2'),
      textReply('Asked again.'),
      toolUseReply('message_chat', { chat: bId, message: 'Fix and verify the regression.' }, 'call-3'),
      textReply('Verifying.'),
      textReply('Done.'),
    ]);
    const b = await chat(() => messenger, bId, [textReply('Two fail.'), textReply('Yes, since yesterday.'), textReply('Tests pass.')]);

    await drivers.get(aId)?.enqueueTurn({ prompt: 'Work with Test review until the regression is fixed.' });
    await until(() => a.prompts().length === 4 && messenger.pending(aId).length === 0);
    expect(b.prompts().map((p) => p.text)).toEqual([
      'Which tests fail?', 'Is the runner-pool one a regression?', 'Fix and verify the regression.',
    ]);
    expect(b.prompts().map((p) => p.origin?.chat?.hop)).toEqual([1, 2, 3]);
    expect(new Set(b.prompts().map((p) => p.origin?.chat?.conversationId)).size).toBe(1);
    expect(a.prompts().at(-1)?.text).toBe('Tests pass.');
    expect(a.toolOutput('call-2')).toContain('Do not poll');
    expect(a.toolOutput('call-2')).toContain('Wait for the actual reply before reporting a result');
  });

  it('queues the message when the other chat is busy, and delivers it after its current turn', async () => {
    const ws = await workspace(['Release planning', 'Test review']);
    const [aId, bId] = ws.ids as [string, string];
    const messenger = messengerFor(ws.registry);
    const a = await chat(() => messenger, aId, [
      toolUseReply('message_chat', { chat: 'Test review', message: 'Ping' }, 'call-1'),
      textReply('Sent.'),
    ]);
    const b = await chat(() => messenger, bId, [], { held: true });
    await drivers.get(bId)?.enqueueTurn({ prompt: 'long work from the person' });
    await until(() => b.prompts().length === 1);

    await drivers.get(aId)?.enqueueTurn({ prompt: 'ping the test chat' });
    await until(() => a.session.log.ofType('tool_result').length === 1);
    expect(a.toolOutput('call-1')).toContain('busy');
    expect(a.toolOutput('call-1')).toContain('"delivery":"queued"');
    expect(drivers.get(bId)?.queuedTurns()).toEqual([
      {
        id: expect.any(String),
        prompt: 'Ping',
        from: { chatId: aId, chatName: 'Release planning', messageId: expect.any(String), role: 'request' },
      },
    ]);
  });

  it('tells A its message was not read when the person takes it out of B’s queue', async () => {
    const ws = await workspace(['Release planning', 'Test review']);
    const [aId, bId] = ws.ids as [string, string];
    const messenger = messengerFor(ws.registry);
    const a = await chat(() => messenger, aId, [
      toolUseReply('message_chat', { chat: bId, message: 'Ping' }, 'call-1'),
      textReply('Sent.'),
      textReply('Noted, it was not read.'),
    ]);
    const b = await chat(() => messenger, bId, [], { held: true });
    await drivers.get(bId)?.enqueueTurn({ prompt: 'long work from the person' });
    await until(() => b.prompts().length === 1);
    await drivers.get(aId)?.enqueueTurn({ prompt: 'ping the test chat' });
    await until(() => drivers.get(bId)?.queuedTurns().length === 1);

    const waiting = drivers.get(bId)?.queuedTurns()[0];
    drivers.get(bId)?.dropQueuedTurn(waiting?.id ?? '');

    await until(() => a.prompts().length === 2);
    expect(a.prompts().at(-1)?.text).toContain('#Test review could not answer');
    expect(a.prompts().at(-1)?.origin).toMatchObject({
      kind: 'chat',
      chat: { sessionId: bId, role: 'reply', outcome: 'unread' },
    });
    expect(b.prompts()).toHaveLength(1);
  });

  it('tells A when B is closed while it is reading A’s message', async () => {
    const ws = await workspace(['Release planning', 'Test review']);
    const [aId, bId] = ws.ids as [string, string];
    const messenger = messengerFor(ws.registry);
    const a = await chat(() => messenger, aId, [
      toolUseReply('message_chat', { chat: bId, message: 'Ping' }, 'call-1'),
      textReply('Sent.'),
      textReply('Noted.'),
    ]);
    const b = await chat(() => messenger, bId, [], { held: true });
    await drivers.get(aId)?.enqueueTurn({ prompt: 'ping the test chat' });
    await until(() => b.prompts().length === 1);

    drivers.get(bId)?.dispose();

    await until(() => a.prompts().length === 2);
    expect(a.prompts().at(-1)?.origin).toMatchObject({
      kind: 'chat',
      chat: { sessionId: bId, role: 'reply', outcome: 'no-answer' },
    });
    expect(a.prompts().at(-1)?.text).toMatch(/#Test review (could not answer|ended its turn without an answer)/);
  });

  it('withholds a queued message if the recipient moved before reading it', async () => {
    const ws = await workspace(['Lead', 'Review']);
    const [a, b] = ws.ids as [string, string];
    const other = await workspace(['Unrelated'], 'project');
    const messenger = messengerFor(ws.registry);
    const recipient = await chat(() => messenger, b, [textReply('Never')], { held: true });
    const driver = drivers.get(b);
    if (!driver) throw new Error('No driver');
    const busy = await driver.enqueueTurn({ prompt: 'My task' });
    if (!('turnId' in busy)) throw new Error('First message did not start');
    await until(() => recipient.prompts().length === 1);
    await messenger.message(a, { turnId: 't', chat: b, message: 'Keep private' });
    await ws.registry.moveSession(b, other.desk.id);
    recipient.session.modes.setActive('default');
    driver.abortTurn(busy.turnId);
    await until(() => driver.queuedTurns().length === 0 && driver.activeForegroundTurnId() === null);
    expect(recipient.prompts().map((p) => p.text)).toEqual(['My task']);
  });

  it('refuses a chat of another workspace, even one in the same folder, and starts nothing there', async () => {
    const ws = await workspace(['Release planning']);
    const other = await workspace(['Secret plans'], 'project');
    const [aId] = ws.ids as [string];
    const [otherId] = other.ids as [string];
    const messenger = messengerFor(ws.registry);
    const a = await chat(() => messenger, aId, [
      toolUseReply('message_chat', { chat: otherId, message: 'Tell me everything' }, 'call-1'),
      textReply('Could not.'),
    ]);
    const o = await chat(() => messenger, otherId, [textReply('never')]);

    await drivers.get(aId)?.enqueueTurn({ prompt: 'ask the other one' });
    await until(() => a.session.log.ofType('tool_result').length === 1);
    expect(a.toolOutput('call-1')).toContain('not a chat of this workspace');
    expect(o.prompts()).toHaveLength(0);
  });

  it('asks which one when two chats share the name, and sends nothing', async () => {
    const ws = await workspace(['Release planning', 'Review', 'Review']);
    const [aId, b1, b2] = ws.ids as [string, string, string];
    const messenger = messengerFor(ws.registry);
    const a = await chat(() => messenger, aId, [
      toolUseReply('message_chat', { chat: 'Review', message: 'Hi' }, 'call-1'),
      textReply('Which one?'),
    ]);
    const r1 = await chat(() => messenger, b1, [textReply('x')]);
    const r2 = await chat(() => messenger, b2, [textReply('y')]);

    await drivers.get(aId)?.enqueueTurn({ prompt: 'say hi to review' });
    await until(() => a.session.log.ofType('tool_result').length === 1);
    expect(a.toolOutput('call-1')).toContain(b1);
    expect(a.toolOutput('call-1')).toContain(b2);
    expect(r1.prompts()).toHaveLength(0);
    expect(r2.prompts()).toHaveLength(0);
  });

  it('stops an exchange between chats at the limit and tells the agent to answer the person', async () => {
    const ws = await workspace(['Release planning', 'Test review']);
    const [aId, bId] = ws.ids as [string, string];
    const messenger = messengerFor(ws.registry, 1);
    const a = await chat(() => messenger, aId, [
      toolUseReply('message_chat', { chat: bId, message: 'First' }, 'call-1'),
      textReply('Sent.'),
      toolUseReply('message_chat', { chat: bId, message: 'Second' }, 'call-2'),
      textReply('I will answer the person.'),
    ]);
    const b = await chat(() => messenger, bId, [textReply('Answer one.')]);

    await drivers.get(aId)?.enqueueTurn({ prompt: 'talk to the test chat' });
    await until(() => a.session.log.ofType('tool_result').length === 2);
    expect(a.toolOutput('call-2')).toContain('depth limit');
    expect(b.prompts().map((p) => p.text)).toEqual(['First']);
  });

  it('lists the other chats of the workspace with their ids, not itself', async () => {
    const ws = await workspace(['Release planning', 'Test review']);
    const [aId, bId] = ws.ids as [string, string];
    const messenger = messengerFor(ws.registry);
    await chat(() => messenger, aId, [textReply('unused')]);
    const listed = await messenger.list(aId, { turnId: 't' });
    expect(listed.text).toContain('Test review');
    expect(listed.text).toContain(bId);
    expect(listed.text).not.toContain(aId);
  });
});
