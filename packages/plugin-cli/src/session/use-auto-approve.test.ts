/**
 * The terminal shows and flips the conversation's own auto-approve, not a flag
 * of its window. The sessions and the screen are real; where a runner sits
 * between the two, the test stands in for what the runner tells its client.
 */
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { EventLog, Session, silentLogger } from '@moxxy/core';
import { asToolCallId, type ClientSession, type SessionInfo } from '@moxxy/sdk';
import { createInteractivePermissionResolver } from '../resolver.js';
import { InteractiveSession } from './BootShell.js';
import type { InteractiveSessionProps } from './props.js';
import { openTerminal, type TestTerminal } from './terminal.test-support.js';

const SIGN = 'AUTO-APPROVE';
const ON = 'auto-approve ON — tool calls in this conversation run without asking until you turn it off';
const OFF = 'auto-approve OFF — action approvals will resume';
const ASKS = 'Run this command?';
const command = { callId: asToolCallId('call-1'), name: 'Bash', input: { command: 'pnpm build' } };
const models = [{ id: 'small', contextWindow: 1_000, supportsTools: true, supportsStreaming: true }];

const sessions: Session[] = [];
let terminal: TestTerminal;

/** A conversation on an agent connection, whose agent its owner may have set up to never ask. */
function conversation(opts: { neverAsks?: boolean; log?: EventLog; turn?: Promise<void> } = {}): Session {
  const session = new Session({ cwd: '/work/acme', logger: silentLogger, ...(opts.log ? { log: opts.log } : {}) });
  sessions.push(session);
  session.modes.register({
    name: 'default',
    run: async function* () {
      await opts.turn;
    },
  });
  session.providers.register({
    name: 'agent',
    models,
    createClient: () => ({ name: 'agent', models, stream: async function* () {} }) as never,
    ownAutoApprove: async () => opts.neverAsks,
  });
  session.providers.setActive('agent');
  return session;
}

/** The conversation as a client of its runner sees it. */
const through = (session: Session, runner: Partial<ClientSession>): Session =>
  Object.assign(Object.create(session) as Session, runner);

/** Opens the conversation and waits until the person can write. */
async function open(session: ClientSession, props: Partial<InteractiveSessionProps> = {}): Promise<void> {
  terminal = openTerminal(
    React.createElement(InteractiveSession, {
      session,
      registerInteractiveResolver: (prompt) =>
        session.setPermissionResolver(createInteractivePermissionResolver({ name: 'tui', prompt })),
      ...props,
    }),
  );
  await terminal.shown('ask about this workspace');
}

afterEach(async () => {
  terminal.close();
  await Promise.all(sessions.splice(0).map((session) => session.close()));
});

describe("auto-approve in the terminal is the conversation's own", () => {
  it('shows that the agent was set up to never ask, and the first /auto-approve makes it ask', async () => {
    const session = conversation({ neverAsks: true });
    await open(session);
    await terminal.shown(SIGN);

    await terminal.enter('/auto-approve');

    await terminal.shown(OFF);
    expect(terminal.screen()).not.toContain(SIGN);
    expect(session.getInfo().autoApprove).toBe(false);
    const asked = session.resolver.check(command, { sessionId: session.id });
    await terminal.shown(ASKS);
    terminal.press('n');
    await expect(asked).resolves.toMatchObject({ mode: 'deny' });
  });

  it('switches it on for the conversation, so every client of it runs tools without asking', async () => {
    const session = conversation();
    await open(session);

    await terminal.enter('/auto-approve');

    await terminal.shown(ON);
    expect(terminal.screen()).toContain(SIGN);
    expect(session.getInfo()).toMatchObject({ autoApprove: true, autoApproveFromAgent: false });
    await expect(session.resolver.check(command, { sessionId: session.id })).resolves.toMatchObject({ mode: 'allow' });
  });

  it('follows a switch made in another client, also while a turn runs', async () => {
    const turn = Promise.withResolvers<void>();
    const session = conversation({ turn: turn.promise });
    await open(session);
    await terminal.enter('tidy up the imports');
    await terminal.shown('add a follow-up');

    await session.setAutoApprove(true);
    await terminal.shown(SIGN);

    await session.setAutoApprove(false);
    await terminal.gone(SIGN);
    turn.resolve();
  });

  it('leaves what the person is writing alone when it changes', async () => {
    const session = conversation();
    await open(session);
    await terminal.type('fix the login');

    await session.setAutoApprove(true);
    await terminal.shown(SIGN);
    expect(terminal.screen()).toContain('fix the login');

    await session.setAutoApprove(false);
    await terminal.gone(SIGN);
    expect(terminal.screen()).toContain('fix the login');
  });

  it('shows what a resumed conversation recorded', async () => {
    const before = conversation();
    await before.setAutoApprove(true);

    await open(conversation({ log: new EventLog(before.log.slice()) }), { resumed: true });

    await terminal.shown(SIGN);
  });

  it('shows the switch of the conversation the person goes to, never the one they left', async () => {
    const left = conversation();
    await left.setAutoApprove(true);
    const fresh = conversation();
    const goesTo = [fresh, conversation({ neverAsks: true })];
    for (const session of [left, fresh]) {
      session.commands.register({
        name: 'new',
        description: 'Start a fresh run',
        handler: () => ({ kind: 'session-action', action: 'new' }),
      });
    }
    await open(left, { switchSession: async () => goesTo.shift() ?? left });
    await terminal.shown(SIGN);

    await terminal.enter('/new');
    await terminal.gone(SIGN);
    expect(left.getInfo().autoApprove).toBe(true);

    await terminal.enter('/new');
    await terminal.shown(SIGN);
  });

  it('shows it on the welcome of a first run', async () => {
    await open(conversation({ neverAsks: true }), { firstRun: true });

    await terminal.shown(SIGN);
    expect(terminal.screen()).toContain('Ready to work.');
  });

  it('still asks about a call that only the person may answer', async () => {
    const session = conversation({ neverAsks: true });
    await open(session);
    await terminal.shown(SIGN);

    const asked = session.resolver.check(command, { sessionId: session.id, askPerson: true });

    await terminal.shown(ASKS);
    terminal.press('n');
    await expect(asked).resolves.toMatchObject({ mode: 'deny' });
  });

  it('says that a switch did not go through, and shows what is still in force', async () => {
    const session = conversation({ neverAsks: true });
    await open(through(session, { setAutoApprove: () => Promise.reject(new Error('connection closed')) }));
    await terminal.shown(SIGN);

    await terminal.enter('/auto-approve');

    await terminal.shown('failed to switch auto-approve: connection closed');
    expect(terminal.screen()).toContain(SIGN);
    expect(terminal.screen()).not.toContain(OFF);
  });
});

describe('auto-approve in a terminal attached to a runner', () => {
  it('shows the state once the runner reports it, which is after the event', async () => {
    const session = conversation();
    let info = session.getInfo();
    const told = new Set<(info: SessionInfo) => void>();
    await open(
      through(session, {
        getInfo: () => info,
        onInfoChanged: (listener) => {
          told.add(listener);
          return () => told.delete(listener);
        },
      }),
    );
    await session.setAutoApprove(true);
    expect(terminal.screen()).not.toContain(SIGN);

    info = session.getInfo();
    for (const tell of told) tell(info);

    await terminal.shown(SIGN);
  });

  it.each<[string, (session: Session) => Partial<ClientSession>]>([
    [
      'report it',
      (session) => {
        const { autoApprove: _unknown, ...info } = session.getInfo();
        return { getInfo: () => info, setAutoApprove: () => Promise.reject(new Error('not supported by this runner')) };
      },
    ],
    ['switch it', () => ({ setAutoApprove: undefined })],
  ])('keeps a flag of this window when the runner is too old to %s', async (_what, runner) => {
    const session = conversation();
    const client = through(session, runner(session));
    await open(client);

    await terminal.enter('/auto-approve');
    await terminal.shown(ON);
    expect(terminal.screen()).toContain(SIGN);
    expect(session.getInfo().autoApprove).toBe(false);
    await expect(client.resolver.check(command, { sessionId: client.id })).resolves.toMatchObject({ mode: 'allow' });

    await terminal.enter('/auto-approve');
    await terminal.shown(OFF);
    expect(terminal.screen()).not.toContain(SIGN);
    const asked = client.resolver.check(command, { sessionId: client.id });
    await terminal.shown(ASKS);
    terminal.press('n');
    await expect(asked).resolves.toMatchObject({ mode: 'deny' });
  });
});
