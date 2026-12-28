import { once } from 'node:events';
import { connect } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Session, silentLogger } from '@moxxy/core';
import { definePlugin, type CommandDef, type CommandOutput } from '@moxxy/sdk';
import { acceptRelease, askToEnd, tellToEnd } from './release.js';
import { connectRemoteSession, type RemoteSession } from './remote-session.js';
import { startRunnerServer } from './server.js';
import { platformSocket } from './socket-path.js';

const open: Array<{ close(): Promise<unknown> | void }> = [];

afterEach(async () => {
  for (const one of open.splice(0).reverse()) await one.close();
});

function tmpSocket(): string {
  const name = `moxxy-release-${Math.random().toString(36).slice(2, 10)}`;
  return platformSocket(name, path.join(os.tmpdir(), `${name}.sock`));
}

/** A chat's process with the app attached. Without `accepts` it is one that does not know the question. */
async function chatProcess(
  opts: { accepts?: boolean; alsoInUse?: () => string[]; commands?: ReadonlyArray<CommandDef> } = {},
) {
  const session = new Session({ cwd: process.cwd(), logger: silentLogger });
  const socketPath = tmpSocket();
  const server = await startRunnerServer(session, { socketPath });
  open.push(server);
  const end = vi.fn();
  if (opts.accepts !== false) acceptRelease(session, server, { end, ...(opts.alsoInUse ? { alsoInUse: opts.alsoInUse } : {}) });
  for (const command of opts.commands ?? []) session.commands.register(command);
  const attach = async (role: string): Promise<RemoteSession> => {
    const remote = await connectRemoteSession({ role, socketPath, replay: 'none' });
    open.push({ close: () => remote.close() });
    return remote;
  };
  return { session, server, socketPath, end, attach, app: await attach('desktop') };
}

/** Run a command of the process the way a client on `channel` does. */
function run(app: RemoteSession, name: string, channel: string, args = ''): Promise<CommandOutput> {
  const command = app.commands.get(name);
  if (!command) throw new Error(`no /${name}`);
  return Promise.resolve(command.handler({ channel, sessionId: app.id, args, session: app }));
}

const neverAnswers: CommandDef = { name: 'release-process', description: 'hangs', handler: () => new Promise(() => undefined) };

describe('asking a chat process to end itself', () => {
  it('ends one that nothing needs: it takes no more work and says so before it goes', async () => {
    const { session, end, app } = await chatProcess();

    expect(await askToEnd(app)).toEqual({ kind: 'ending' });

    expect(session.signal.aborted).toBe(true);
    await vi.waitFor(() => expect(end).toHaveBeenCalledTimes(1));
  });

  it('can ask also when it attached before the process was ready to be asked', async () => {
    const { session, server, app } = await chatProcess({ accepts: false });
    acceptRelease(session, server, { end: vi.fn() });
    await vi.waitFor(async () => expect(await askToEnd(app)).toEqual({ kind: 'ending' }));
  });

  it('leaves one that something needs alone, and says what', async () => {
    const { session, end, app } = await chatProcess();
    session.pluginHost.registerStatic(definePlugin({ name: 'jobs', hooks: { onIdleCheck: () => 'a command runs' } }));

    expect(await askToEnd(app)).toEqual({ kind: 'stays', why: 'jobs: a command runs' });

    expect(session.signal.aborted).toBe(false);
    expect(end).not.toHaveBeenCalled();
  });

  it('leaves one alone that somebody else is attached to: a terminal, a channel bot', async () => {
    const { attach, end, app } = await chatProcess();
    const terminal = await attach('tui');
    expect(await askToEnd(app)).toEqual({ kind: 'stays', why: 'another client is attached' });

    await terminal.close();
    await vi.waitFor(async () => expect(await askToEnd(app)).toEqual({ kind: 'ending' }));
    await vi.waitFor(() => expect(end).toHaveBeenCalled());
  });

  it('ends one that somebody only looks whether it is there', async () => {
    const { socketPath, app } = await chatProcess();
    const look = connect(socketPath);
    open.push({ close: () => void look.destroy() });
    await once(look, 'connect');

    expect(await askToEnd(app)).toEqual({ kind: 'ending' });
  });

  it('leaves one alone that still answers a call, such as the setup of a server', async () => {
    let finish = (_result: CommandOutput): void => undefined;
    const slow: CommandDef = {
      name: 'slow',
      description: 'takes a while',
      handler: () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    };
    const { app } = await chatProcess({ commands: [slow] });
    const running = run(app, 'slow', 'desktop');
    expect(await askToEnd(app)).toEqual({ kind: 'stays', why: 'a call is being answered' });

    finish({ kind: 'noop' });
    await running;
    expect(await askToEnd(app)).toEqual({ kind: 'ending' });
  });

  it('leaves one alone whose host needs it', async () => {
    const { app } = await chatProcess({ alsoInUse: () => ['a channel runs here'] });

    expect(await askToEnd(app)).toEqual({ kind: 'stays', why: 'a channel runs here' });
  });

  it('leaves an older one alone, which cannot say', async () => {
    const { app } = await chatProcess({ accepts: false });

    expect(await askToEnd(app)).toEqual({ kind: 'stays', why: 'its process cannot say whether it is in use' });
  });

  it('leaves one alone that gets to the question too late, because by then the chat may be open', async () => {
    const { session, end, app } = await chatProcess();

    expect(await askToEnd(app, -1)).toEqual({ kind: 'stays', why: 'asked too long ago' });

    expect(session.signal.aborted).toBe(false);
    expect(end).not.toHaveBeenCalled();
  });

  it('leaves one alone when it cannot tell until when it was asked', async () => {
    const { end, app } = await chatProcess();
    for (const args of ['', 'soon']) {
      expect(await run(app, 'release-process', 'desktop-host', args)).toEqual({ kind: 'text', text: 'asked too long ago' });
    }
    expect(end).not.toHaveBeenCalled();
  });

  it('leaves one alone that does not answer', async () => {
    const { app } = await chatProcess({ accepts: false, commands: [neverAnswers] });

    expect(await askToEnd(app, 10, 10)).toEqual({ kind: 'stays', why: 'its process did not answer' });
  });

  it('leaves one alone whose connection breaks while it is asked', async () => {
    const { app } = await chatProcess({ accepts: false, commands: [neverAnswers] });
    const asked = askToEnd(app);
    await app.close();

    expect(await asked).toEqual({ kind: 'stays', why: 'its process did not answer' });
  });

  it('leaves one alone that answers something else', async () => {
    const { app } = await chatProcess({
      accepts: false,
      commands: [{ name: 'release-process', description: 'other', handler: () => ({ kind: 'session-action', action: 'new' }) }],
    });

    expect(await askToEnd(app)).toEqual({ kind: 'stays', why: 'its process did not answer' });
  });

  it('is nothing a person or a channel is offered or can do', async () => {
    const { end, app } = await chatProcess();
    for (const channel of ['desktop', 'tui', 'telegram']) {
      expect(app.commands.listForChannel(channel).map((c) => c.name)).not.toContain('release-process');
      expect((await run(app, 'release-process', channel)).kind).toBe('error');
    }
    expect(end).not.toHaveBeenCalled();
  });
});

describe('telling a chat process to end itself', () => {
  it('ends it whatever still needs it', async () => {
    const { session, end, app } = await chatProcess({ alsoInUse: () => ['a channel runs here'] });

    expect(await tellToEnd(app)).toBe(true);

    expect(session.signal.aborted).toBe(true);
    await vi.waitFor(() => expect(end).toHaveBeenCalledTimes(1));
  });

  it('says when it was not heard: an older process, one that does not answer, a broken connection', async () => {
    const older = await chatProcess({ accepts: false });
    expect(await tellToEnd(older.app)).toBe(false);

    const busy = await chatProcess({ accepts: false, commands: [{ ...neverAnswers, name: 'end-process' }] });
    expect(await tellToEnd(busy.app, 10)).toBe(false);

    const told = tellToEnd(busy.app);
    await busy.app.close();
    expect(await told).toBe(false);
  });

  it('is nothing a person or a channel is offered or can do', async () => {
    const { end, app } = await chatProcess();
    for (const channel of ['desktop', 'tui', 'telegram']) {
      expect(app.commands.listForChannel(channel).map((c) => c.name)).not.toContain('end-process');
      expect((await run(app, 'end-process', channel)).kind).toBe('error');
    }
    expect(end).not.toHaveBeenCalled();
  });
});
