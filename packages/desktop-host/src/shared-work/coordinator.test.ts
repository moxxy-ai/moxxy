/**
 * Shared work on real chats: the leading chat calls `share_work`, each step
 * reaches its chat as a message once the steps it needs are done, and when
 * every step is done the leading chat gets the results in one message. Real
 * runners, RemoteSessions, SessionDrivers, workspace registry and store file
 * on a temp MOXXY_HOME; only the models are scripted.
 */
import path from 'node:path';
import { writeFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { textReply, toolUseReply } from '@moxxy/testing';
import { assignmentModeOf, type SharedWork } from '@moxxy/desktop-ipc-contract';
import type { WorkspaceRegistry } from '@moxxy/workspace-registry';
import { ChatMessenger } from '../chat-messaging/chat-messenger';
import { chat, drivers, testHome, until, useChatHome, workspace } from '../chat-messaging/chats.test-support';
import type { TurnRequest } from '../turn-queue';
import { SharedWorkCoordinator } from './coordinator';
import { SharedWorkStore } from './store';

useChatHome();

async function deliver(sessionId: string, request: TurnRequest) {
  const driver = drivers.get(sessionId);
  if (!driver) throw new Error(`no runner for ${sessionId}`);
  return driver.enqueueTurn(request);
}

function setup(registry: WorkspaceRegistry) {
  const changes: SharedWork[] = [];
  const store = new SharedWorkStore(path.join(testHome(), 'desktop', 'shared-work.json'));
  const make = () =>
    new SharedWorkCoordinator({
      registry,
      deliver,
      driverOf: (id) => drivers.get(id),
      store,
      onChange: (work) => changes.push(work),
    });
  const messenger = new ChatMessenger({ registry, deliver, driverOf: (id) => drivers.get(id) });
  return { make, messenger, changes, store };
}

const MODES = [
  {
    mode: 'manual',
    steps: [
      { title: 'Run the tests', chat: 'Test review', chosenByPerson: true },
      { title: 'Write the notes', chat: 'Docs', chosenByPerson: true, after: [1] },
    ],
    by: ['person', 'person'],
  },
  {
    mode: 'mixed',
    steps: [
      { title: 'Run the tests', chat: 'Test review', chosenByPerson: true },
      { title: 'Write the notes', after: [1] },
    ],
    by: ['person', 'auto'],
  },
  {
    mode: 'auto',
    steps: [{ title: 'Run the tests' }, { title: 'Write the notes', after: [1] }],
    by: ['auto', 'auto'],
  },
] as const;

describe('SharedWorkCoordinator, from the plan to the result', () => {
  for (const { mode, steps, by } of MODES) {
    it(`runs a ${mode} work on three chats and gives the leading chat every result`, async () => {
      const ws = await workspace(['Release planning', 'Test review', 'Docs']);
      const [leadId, testsId, docsId] = ws.ids as [string, string, string];
      const { make, messenger } = setup(ws.registry);
      const coordinator = make();
      const lead = await chat(
        () => messenger,
        leadId,
        [toolUseReply('share_work', { title: 'Release', steps }, 'call-w'), textReply('Started.'), textReply('All done.')],
        { work: () => coordinator },
      );
      const tests = await chat(() => messenger, testsId, [textReply('2 tests fail in runner-pool.')]);
      const docs = await chat(() => messenger, docsId, [textReply('Notes written.')]);

      await drivers.get(leadId)?.enqueueTurn({
        prompt: 'Prepare the release with #Test review and #Docs',
        chats: [
          { sessionId: testsId, name: 'Test review' },
          { sessionId: docsId, name: 'Docs' },
        ],
      });

      await until(() => lead.prompts().length === 2 && coordinator.list()[0]?.status === 'done');
      const [work] = coordinator.list(ws.desk.id);
      if (!work) throw new Error('Missing work');
      expect(work.status).toBe('done');
      expect(assignmentModeOf(work)).toBe(mode);
      expect(work?.steps.map((s) => [s.assignee.chatId, s.assignee.by])).toEqual([
        [testsId, by[0]],
        [docsId, by[1]],
      ]);
      expect(work?.steps.map((s) => s.result?.text)).toEqual(['2 tests fail in runner-pool.', 'Notes written.']);
      // Each chat did its step in its own turn, as a message from the leading chat.
      expect(tests.prompts()).toHaveLength(1);
      expect(tests.prompts()[0]?.origin).toMatchObject({
        kind: 'chat',
        name: 'Release planning',
        workId: work?.id,
        chat: { sessionId: leadId, role: 'request' },
      });
      // The second step got the first one's result.
      expect(docs.prompts()[0]?.text).toContain('2 tests fail in runner-pool.');
      // The leading chat got every result in one message, marked as the work's.
      const report = lead.prompts()[1];
      expect(report?.origin).toMatchObject({ kind: 'work', name: 'Release', workId: work?.id });
      expect(report?.text).toContain('1. Run the tests (#Test review):\n2 tests fail in runner-pool.');
      expect(report?.text).toContain('2. Write the notes (#Docs):\nNotes written.');
      expect(lead.toolOutput('call-w')).toContain('"kind":"shared-work"');
    });
  }

  it('gives every step the context the person took from another chat, without a turn in that chat', async () => {
    const ws = await workspace(['Release planning', 'Test review', 'Ops']);
    const [leadId, testsId, opsId] = ws.ids as [string, string, string];
    const { make, messenger } = setup(ws.registry);
    const coordinator = make();
    await chat(
      () => messenger,
      leadId,
      [toolUseReply('share_work', { title: 'R', steps: [{ title: 'Plan the tests', chat: testsId }] }, 'call-w'), textReply('ok'), textReply('done')],
      { work: () => coordinator },
    );
    const tests = await chat(() => messenger, testsId, [textReply('Planned.')]);
    const ops = await chat(() => messenger, opsId, []);

    await drivers.get(leadId)?.enqueueTurn({
      prompt: 'Plan the tests around the deploy',
      contexts: [{ sessionId: opsId, name: 'Ops', text: 'Deploy is on Friday.' }],
    });

    await until(() => coordinator.list()[0]?.status === 'done');
    expect(coordinator.list(ws.desk.id)[0]?.contexts).toEqual([{ chatId: opsId, chatName: 'Ops', text: 'Deploy is on Friday.' }]);
    expect(tests.prompts()[0]?.text).toContain('From #Ops:\nDeploy is on Friday.');
    expect(ops.prompts()).toHaveLength(0);
  });

  it('refuses a plan with no chat to give steps to, and starts nothing', async () => {
    const ws = await workspace(['Release planning', 'Test review']);
    const [leadId] = ws.ids as [string, string];
    const { make, messenger } = setup(ws.registry);
    const coordinator = make();
    const lead = await chat(
      () => messenger,
      leadId,
      [toolUseReply('share_work', { title: 'R', steps: [{ title: 'A' }] }, 'call-w'), textReply('ok')],
      { work: () => coordinator },
    );
    await drivers.get(leadId)?.enqueueTurn({ prompt: 'split it' });
    await until(() => lead.session.log.ofType('tool_result').length === 1);
    expect(lead.toolOutput('call-w')).toContain('No chat takes part');
    expect(coordinator.list(ws.desk.id)).toEqual([]);
  });
});

describe('shared work delivery', () => {
  it('does not publish a work if its first disk write failed', async () => {
    const ws = await workspace(['Lead', 'Docs']);
    const [lead, docs] = ws.ids as [string, string];
    await writeFile(path.join(testHome(), 'desktop', 'shared-work.json.blocked'), 'file');
    const blocked = new SharedWorkCoordinator({
      registry: ws.registry, deliver, driverOf: (id) => drivers.get(id),
      store: new SharedWorkStore(path.join(testHome(), 'desktop', 'shared-work.json.blocked', 'data.json')),
    });
    await expect(blocked.start(lead, { title: 'Release', turnId: 't', steps: [{ title: 'Step', chat: docs }] })).rejects.toThrow();
    expect(blocked.list()).toEqual([]);
  });

  it('refuses a queued step after its chat moves out of the workspace', async () => {
    const ws = await workspace(['Lead', 'Docs']);
    const [lead, docs] = ws.ids as [string, string];
    const other = await workspace(['Unrelated'], 'project');
    const { make, messenger } = setup(ws.registry);
    const coordinator = make();
    const target = await chat(() => messenger, docs, [textReply('Never')], { held: true });
    const driver = drivers.get(docs);
    if (!driver) throw new Error('No driver');
    const busy = await driver.enqueueTurn({ prompt: 'My task' });
    if (!('turnId' in busy)) throw new Error('First message did not start');
    await until(() => target.prompts().length === 1);
    await coordinator.start(lead, { title: 'Release', turnId: 't', steps: [{ title: 'Private step', chat: docs }] });
    await until(() => driver.queuedTurns().length === 1);
    expect.soft(coordinator.list()[0]?.steps[0]?.note).toMatch(/busy/i);
    await ws.registry.moveSession(docs, other.desk.id);
    target.session.modes.setActive('default');
    driver.abortTurn(busy.turnId);
    await until(() => driver.queuedTurns().length === 0 && driver.activeForegroundTurnId() === null);
    expect(target.prompts().map((p) => p.text)).toEqual(['My task']);
    await until(() => coordinator.list()[0]?.status === 'needs-you');
    expect(coordinator.list()[0]?.steps[0]?.note).toMatch(/workspace/i);
  });

  it('keeps the result and retries only the report if the lead drops it from its queue', async () => {
    const ws = await workspace(['Lead', 'Docs']);
    const [lead, docs] = ws.ids as [string, string];
    const { make, messenger } = setup(ws.registry);
    const coordinator = make();
    await chat(() => messenger, lead, [], { held: true });
    const author = await chat(() => messenger, docs, [textReply('Done')]);
    const driver = drivers.get(lead);
    if (!driver) throw new Error('No driver');
    await driver.enqueueTurn({ prompt: 'My own task' });
    await coordinator.start(lead, { title: 'Release', turnId: 't', steps: [{ title: 'Write', chat: docs }] });
    await until(() => driver.queuedTurns().length === 1);
    expect(coordinator.list()[0]?.reported).toBe(false);
    driver.dropQueuedTurn(driver.queuedTurns()[0]?.id ?? '');
    await until(() => coordinator.list()[0]?.status === 'needs-you');
    const work = coordinator.list()[0];
    if (!work) throw new Error('No work');
    expect(work.steps[0]?.result).toMatchObject({ turnId: author.prompts()[0]?.turnId });
    await coordinator.retry(work.id);
    await until(() => driver.queuedTurns().length === 1);
    expect(author.prompts()).toHaveLength(1);
    await coordinator.stop(work.id);
    expect(driver.queuedTurns()).toHaveLength(0);
    expect(driver.activeForegroundTurnId()).not.toBeNull();
  });
});

describe('SharedWorkCoordinator, Stop', () => {
  it('stops only the turns of this work: other messages of the same chats go on', async () => {
    const ws = await workspace(['Release planning', 'Test review', 'Docs']);
    const [leadId, testsId, docsId] = ws.ids as [string, string, string];
    const { make, messenger } = setup(ws.registry);
    const coordinator = make();
    const steps = [
      { title: 'Run the tests', chat: testsId },
      { title: 'Check the docs', chat: docsId },
    ];
    await chat(() => messenger, leadId, [toolUseReply('share_work', { title: 'R', steps }, 'call-w'), textReply('ok')], {
      work: () => coordinator,
    });
    const tests = await chat(() => messenger, testsId, [], { held: true });
    const docs = await chat(() => messenger, docsId, [], { held: true });
    // Docs is busy with the person's own work, so its step waits in its queue.
    await drivers.get(docsId)?.enqueueTurn({ prompt: 'my own docs work' });
    await until(() => docs.prompts().length === 1);

    await drivers.get(leadId)?.enqueueTurn({ prompt: 'go' });
    await until(() => tests.prompts().length === 1 && drivers.get(docsId)?.queuedTurns().length === 1);
    await drivers.get(testsId)?.enqueueTurn({ prompt: 'my own test question' });
    const [work] = coordinator.list(ws.desk.id);

    if (!work) throw new Error('Missing work');
    await coordinator.stop(work.id);

    // The step running in Test review stopped, so the person's message there runs now.
    await until(() => tests.prompts().length === 2);
    expect(tests.prompts()[1]?.text).toBe('my own test question');
    // The step waiting in Docs left its queue; the person's own turn there still runs.
    expect(drivers.get(docsId)?.queuedTurns()).toEqual([]);
    expect(drivers.get(docsId)?.activeForegroundTurnId()).not.toBeNull();
    expect(docs.prompts()).toHaveLength(1);
    expect(coordinator.list(ws.desk.id)[0]).toMatchObject({ status: 'stopped' });
    expect(coordinator.list(ws.desk.id)[0]?.steps.map((s) => s.status)).toEqual(['stopped', 'stopped']);
  });
});

describe('SharedWorkCoordinator, across a restart', () => {
  it('waits with a step until the steps it needs are done, keeps results over a restart and retries only what did not finish', async () => {
    const ws = await workspace(['Release planning', 'Test review', 'Docs']);
    const [leadId, testsId, docsId] = ws.ids as [string, string, string];
    const { make, messenger } = setup(ws.registry);
    let coordinator = make();
    const steps = [
      { title: 'Run the tests', chat: testsId },
      { title: 'Write the notes', chat: docsId, after: [1] },
      { title: 'Check the docs', chat: docsId, after: [2] },
    ];
    const lead = await chat(
      () => messenger,
      leadId,
      [toolUseReply('share_work', { title: 'R', steps }, 'call-w'), textReply('ok'), textReply('Done.')],
      { work: () => coordinator },
    );
    const tests = await chat(() => messenger, testsId, [textReply('Tests pass.')]);
    const docs = await chat(() => messenger, docsId, [textReply('Docs checked.'), textReply('Docs checked.')], {
      held: true,
    });

    await drivers.get(leadId)?.enqueueTurn({ prompt: 'go' });
    await until(() => docs.prompts().length === 1);
    expect(tests.prompts()).toHaveLength(1);
    expect(docs.prompts()[0]?.text).toContain('Your step (2 of 3): Write the notes');
    expect(docs.prompts()[0]?.text).toContain('Tests pass.');

    // Moxxy closes while Docs works on step 2; its turn dies with it.
    const workId = coordinator.list(ws.desk.id)[0]?.id;
    if (!workId) throw new Error('Missing work');
    coordinator.dispose();
    const running = drivers.get(docsId)?.activeForegroundTurnId();
    drivers.get(docsId)?.abortTurn(running ?? '');
    await until(() => drivers.get(docsId)?.activeForegroundTurnId() === null);

    coordinator = make();
    await coordinator.load();
    const after = coordinator.get(workId);
    expect(after?.status).toBe('needs-you');
    expect(after?.steps.map((s) => s.status)).toEqual(['done', 'stopped', 'waiting']);
    expect(after?.steps[0]?.result?.text).toBe('Tests pass.');
    expect(after?.steps[1]?.note).toBe('Moxxy closed while this step ran');

    docs.session.modes.setActive('default');
    await expect(coordinator.retry(workId)).rejects.toThrow(/check/i);
    await coordinator.retry(workId, true);

    await until(() => lead.prompts().length === 2 && coordinator.list()[0]?.status === 'done');
    expect(tests.prompts()).toHaveLength(1);
    expect(coordinator.get(workId)?.status).toBe('done');
    expect(coordinator.get(workId)?.steps[1]?.attempts.map((a) => a.outcome)).toEqual(['interrupted', 'answered']);
  });
});

describe('a decision led by a chat', () => {
  it('collects independent positions and fresh votes, then hands off once under normal permissions', async () => {
    const ws = await workspace(['Lead', 'Docs', 'Tests']);
    const [lead, docs, tests] = ws.ids as [string, string, string];
    const { make, messenger } = setup(ws.registry);
    const coordinator = make();
    const steps = [{ chat: docs, title: 'Review docs' }, { chat: tests, title: 'Review tests' }];
    const source = await chat(() => messenger, lead, [
      toolUseReply('share_work', { title: 'Release', steps, outcome: 'decision' }, 'call-w'),
      textReply('Started'), textReply('Ship Friday'), textReply('Not agreed'), textReply('Unanimous'), textReply('Executed'),
    ], { work: () => coordinator });
    const doc = await chat(() => messenger, docs, [
      textReply('Docs ready'), textReply('ACCEPT: Ready'), textReply('ACCEPT: Still ready'), textReply('Shipped'),
    ]);
    const test = await chat(() => messenger, tests, [
      textReply('Tests pending'), textReply('OBJECT: Tests missing'), textReply('ACCEPT: Tests now done'),
    ]);
    await drivers.get(lead)?.enqueueTurn({ prompt: 'Decide when to ship' });
    await until(() => coordinator.list()[0]?.status === 'done');
    const [first] = coordinator.list();
    if (!first) throw new Error('Missing work');
    expect(first.decision?.rounds[0]?.agreed).toBe(false);
    expect(doc.prompts()[0]?.origin).toMatchObject({ analysis: true });
    expect(test.prompts()[0]?.text).not.toContain('Docs ready');
    expect(source.prompts().at(-1)?.text).toContain('Tests missing');
    expect(source.prompts()[1]?.origin).toMatchObject({ kind: 'work', analysis: true });
    expect(doc.prompts()[1]?.text).toContain('Proposal v1:\nShip Friday');
    await expect(coordinator.execute(first.id, docs)).rejects.toThrow(/agreement/i);
    await coordinator.revise(first.id, 'Ship Monday');
    await until(() => coordinator.get(first.id)?.status === 'done');
    const revised = coordinator.get(first.id);
    if (!revised) throw new Error('Missing decision');
    expect(revised.decision?.rounds.map((r) => r.agreed)).toEqual([false, true]);
    expect(doc.prompts()[2]?.text).toContain('Ship Monday');
    const result = await coordinator.execute(first.id, docs);
    await until(() => coordinator.get(result.id)?.status === 'done');
    await expect(coordinator.execute(first.id, docs)).rejects.toThrow(/already/i);
    expect(doc.prompts()).toHaveLength(4);
    const execution = doc.prompts()[3];
    if (!execution) throw new Error('Missing execution');
    expect(execution.origin?.analysis).not.toBe(true);
    expect(doc.prompts()[3]?.text).toContain('Ship Monday');
    expect(test.prompts()).toHaveLength(3);
  });
});

it('counts a missing vote as no data, keeps the objection and reports to the lead', async () => {
  const ws = await workspace(['Lead', 'Docs', 'Tests']);
  const [lead, docs, tests] = ws.ids as [string, string, string];
  const { make, messenger } = setup(ws.registry);
  const coordinator = make();
  const author = await chat(() => messenger, lead, [textReply('Ship Friday'), textReply('No agreement')]);
  await chat(() => messenger, docs, [textReply('Ready'), textReply('')]);
  await chat(() => messenger, tests, [textReply('Tests pending'), textReply('OBJECT: Tests missing')]);
  await coordinator.start(lead, {
    turnId: 't', title: 'Release', outcome: 'decision',
    steps: [{ chat: docs, title: 'Docs' }, { chat: tests, title: 'Tests' }],
  });
  await until(() => coordinator.list()[0]?.status !== 'running');
  const [work] = coordinator.list();
  expect(work?.status).toBe('done');
  const decision = work?.decision;
  expect(decision?.rounds[0]?.votes.map((v) => v.choice)).toEqual(['no-data', 'object']);
  expect(author.prompts().at(-1)?.text).toContain('Tests missing');
});

it('expires queued analysis without cancelling an unrelated turn in the same chat', async () => {
  const ws = await workspace(['Lead', 'Docs']);
  const [lead, docs] = ws.ids as [string, string];
  const { messenger, store } = setup(ws.registry);
  const coordinator = new SharedWorkCoordinator({
    registry: ws.registry, deliver, driverOf: (id) => drivers.get(id), store, decisionStepTimeoutMs: 120,
  });
  const doc = await chat(() => messenger, docs, [], { held: true });
  const driver = drivers.get(docs);
  if (!driver) throw new Error('No driver');
  const running = await driver.enqueueTurn({ prompt: 'Other work' });
  if (!('turnId' in running)) throw new Error('Missing turn');
  await until(() => doc.prompts().length === 1);
  await coordinator.start(lead, { title: 'Release', turnId: 't', outcome: 'decision', steps: [{ title: 'Review', chat: docs }] });
  await until(() => coordinator.list()[0]?.status === 'needs-you', 1500);
  expect(driver.queuedTurns()).toHaveLength(0);
  expect(driver.activeForegroundTurnId()).toBe(running.turnId);
  expect(coordinator.list()[0]?.steps[0]?.note).toContain('Time limit');
});

it('surfaces the provider limit when a reviewer could not answer', async () => {
  const ws = await workspace(['Lead', 'Docs']);
  const [lead, docs] = ws.ids as [string, string];
  const { make, messenger } = setup(ws.registry);
  const coordinator = make();
  await chat(() => messenger, docs, [[{ type: 'error', retryable: false, message: 'Free usage limit reached' }]]);
  await coordinator.start(lead, { title: 'Release', turnId: 't', outcome: 'decision', steps: [{ title: 'Review', chat: docs }] });
  await until(() => coordinator.list()[0]?.status === 'needs-you');
  expect(coordinator.list()[0]?.steps[0]?.note).toContain('Free usage limit reached');
});

it('serializes steps sharing a working directory and releases the next one after Stop', async () => {
  const ws = await workspace(['Lead', 'Docs', 'Tests']);
  const [lead, docs, tests] = ws.ids as [string, string, string];
  const { make, messenger } = setup(ws.registry);
  const coordinator = make();
  const first = await chat(() => messenger, docs, [], { held: true });
  const second = await chat(() => messenger, tests, [textReply('Finished')]);
  await chat(() => messenger, lead, [textReply('Report')]);
  const start = (chatId: string) => coordinator.start(lead, {
    turnId: 't', title: 'Release', steps: [{ title: 'Update the release', chat: chatId }],
  });
  const a = await start(docs);
  await until(() => first.prompts().length === 1);
  const b = await start(tests);
  if (!a.work || !b.work) throw new Error('Missing work');
  const id = b.work.workId;
  await until(() => !!coordinator.get(id)?.steps[0]?.note || second.prompts().length > 0);
  expect(second.prompts()).toHaveLength(0);
  expect(coordinator.get(id)?.steps[0]?.note).toMatch(/folder/i);
  await coordinator.stop(a.work.workId);
  await until(() => coordinator.get(id)?.status === 'done');
  expect(second.prompts()).toHaveLength(1);
});
