/**
 * Which chats are free as far as only the app can tell: its windows, its commands, the
 * open questions and the jobs. The pool and the chat processes are real; the date is moved.
 */
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IpcCommandName, WindowChats } from '@moxxy/desktop-ipc-contract';
import type { CommandBus } from '@moxxy/desktop-ipc-contract/bus';
import { ScheduleStore } from '@moxxy/plugin-scheduler';
import type { RemoteSession } from '@moxxy/runner';
import { openQuestionsFromEvents } from '@moxxy/sdk';
import { answerAsk, openAsk, pendingAsks } from '../ask-broker';
import { ChatProcesses, chatIds } from '../chat-process.test-support';
import { RunnerPool } from '../runner-pool';
import { IdleChats } from './idle-chats';

const [shown, idle, mini] = chatIds('shown', 'idle', 'mini');
let chats: ChatProcesses;
let pool: RunnerPool;
let idleChats: IdleChats;

const connected = (id: string) =>
  vi.waitFor(() => expect(pool.get(id)?.snapshot().phase.phase).toBe('connected'), { timeout: 15_000 });

async function open(...ids: string[]): Promise<void> {
  for (const id of ids) {
    await pool.getOrCreate(id, chats.dir);
    await connected(id);
  }
}

/** The chats with a process, besides the one that is on screen all the time. */
const withProcess = (): string[] => pool.list().flatMap(({ id }) => (id === shown ? [] : [id]));

const pass = (minutes: number): void => void vi.setSystemTime(Date.now() + minutes * 60_000);

/** The chats that still have a process once so many minutes went by and the app looked. */
async function after(minutes: number): Promise<string[]> {
  pass(minutes);
  await idleChats.look();
  return withProcess();
}

function chat(id: string): RemoteSession {
  const session = pool.get(id)?.remote();
  if (!session) throw new Error(`${id} is not connected`);
  return session;
}

async function runTurn(id: string): Promise<void> {
  for await (const _event of chat(id).runTurn('hello')) {
    /* until it is over */
  }
}

/** Resolves once the process of a chat is being asked whether it can end. */
const asked = async (): Promise<void> => {
  const release = vi.spyOn(pool, 'release');
  await vi.waitFor(() => expect(release).toHaveBeenCalled());
};

const says = (window: WindowChats['window'], shown: string | null, waiting: string[] = []): void =>
  idleChats.windowSays({ window, shown, waiting });

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  chats = new ChatProcesses();
  pool = new RunnerPool({ spareDelayMs: 60_000 });
  idleChats = new IdleChats(pool);
  idleChats.windowOpened('main');
  await open(shown);
  says('main', shown);
});

afterEach(async () => {
  await pool.stopAll();
  await chats.dispose();
  vi.useRealTimers();
});

describe('a chat nobody uses', () => {
  it('gives its process back 15 minutes after its last use, and not before', async () => {
    await open(idle);
    expect(await after(14)).toEqual([idle]);
    expect(await after(1)).toEqual([]);
    expect(chats.history(idle)).toEqual(['started', 'ended']);
  });

  it('is used by whatever happens in it', async () => {
    await open(idle);
    pass(14);
    await runTurn(idle);
    expect(await after(14)).toEqual([idle]);
    expect(await after(1)).toEqual([]);
  });

  it('is asked again only 15 minutes after it said that something works in it', async () => {
    chats.set('busy', idle);
    await open(idle);
    expect(await after(15)).toEqual([idle]);
    chats.set('busy', idle, false);
    expect(await after(14)).toEqual([idle]);
    expect(await after(1)).toEqual([]);
  });
});

describe('what a person or a window asks of a chat', () => {
  type Handler = (args: unknown) => Promise<unknown>;
  let commands: Map<string, Handler>;
  const command = (name: string, run: Handler): void => {
    const bus = { handle: (channel: IpcCommandName, fn: Handler) => commands.set(channel, fn) } as unknown as CommandBus;
    (idleChats.watch(bus).handle as (channel: string, fn: Handler) => void)(name, run);
  };
  const invoke = (name: string, args: unknown): Promise<unknown> => {
    const run = commands.get(name);
    if (!run) throw new Error(`${name} was not registered`);
    return run(args);
  };
  beforeEach(() => {
    commands = new Map();
  });

  it('is a use of it', async () => {
    command('session.setMode', async () => undefined);
    command('sessions.rename', async () => undefined);
    const [mode, name, neither] = chatIds('mode', 'name', 'neither');
    await open(mode, name, neither);
    pass(14);
    await invoke('session.setMode', { workspaceId: mode, mode: 'plan' });
    await invoke('sessions.rename', { id: name, name: 'Trip' });

    expect(await after(1)).toEqual([mode, name]);
    expect(await after(14)).toEqual([]);
  });

  it('keeps it as long as that takes, such as setting up an MCP server', async () => {
    let done = (): void => undefined;
    command('settings.mcpGenerate', () => new Promise<void>((resolve) => (done = resolve)));
    await open(idle);
    const setup = invoke('settings.mcpGenerate', { workspaceId: idle });

    expect(await after(60)).toEqual([idle]);
    done();
    await setup;
    expect(await after(14)).toEqual([idle]);
    expect(await after(1)).toEqual([]);
  });

  it('never meets a process that is just ending', async () => {
    command('session.runTurn', async () => pool.get(idle));
    await open(idle);
    chats.set('silent', idle);
    pass(15);
    const looked = idleChats.look();
    await asked();
    const sent = invoke('session.runTurn', { workspaceId: idle, prompt: 'hello' });
    chats.set('silent', idle, false);

    expect(await sent).toBeNull();
    await looked;
  });
});

describe('what the windows do', () => {
  it('keeps the chat the Mini Chat shows, and for 15 minutes after it showed another one or closed', async () => {
    await open(mini);
    const closed = idleChats.windowOpened('focus');
    says('focus', mini);
    expect(await after(60)).toEqual([mini]);

    says('focus', shown);
    expect(await after(14)).toEqual([mini]);

    says('focus', mini);
    expect(await after(60)).toEqual([mini]);
    closed();
    expect(await after(14)).toEqual([mini]);
    expect(await after(1)).toEqual([]);
  });

  it('keeps a chat as long as a message waits for it in one of them', async () => {
    await open(idle);
    says('main', shown, [idle]);
    expect(await after(60)).toEqual([idle]);

    says('main', shown);
    expect(await after(15)).toEqual([]);
  });

  it('keeps every chat while an open window has not said yet what it does', async () => {
    await open(idle);
    idleChats.windowOpened('focus');
    expect(await after(60)).toEqual([idle]);

    says('focus', null);
    expect(await after(0)).toEqual([]);
  });

  it('heard before the app noticed the window counts too', async () => {
    await open(idle);
    says('focus', idle);
    idleChats.windowOpened('focus');
    expect(await after(60)).toEqual([idle]);
  });

  it.each([
    ['shows', () => says('focus', idle)],
    ['has a message for', () => says('main', shown, [idle])],
  ])('starts a chat that gave its process back once a window %s it', async (_what, wants) => {
    await open(idle);
    expect(await after(15)).toEqual([]);

    wants();
    await connected(idle);
    expect(chats.history(idle)).toEqual(['started', 'ended', 'started']);
  });

  it('starts it also when a message comes while it gives its process back', async () => {
    await open(idle);
    chats.set('silent', idle);
    pass(15);
    const looked = idleChats.look();
    await asked();
    says('main', shown, [idle]);
    chats.set('silent', idle, false);

    await looked;
    await connected(idle);
    expect(chats.history(idle)).toEqual(['started', 'ended', 'started']);
  });
});

it('a chat that waits for the answer to a permission question keeps its process', async () => {
  await open(idle);
  const answered = openAsk({ workspaceId: idle, kind: 'permission', tool: { name: 'Write', input: {} } }, () => undefined);
  expect(await after(60)).toEqual([idle]);

  for (const { requestId } of pendingAsks()) answerAsk(requestId, { mode: 'deny' });
  await answered;
  expect(await after(0)).toEqual([]);
});

it('a chat whose agent asked the person something keeps its process until that is answered', async () => {
  chats.set('asks', idle);
  await open(idle);
  const { log, questions } = chat(idle);
  questions.attachSurface();
  const turn = runTurn(idle);
  const unanswered = () => openQuestionsFromEvents(log.ofType('plugin_event'));
  await vi.waitFor(() => expect(unanswered()).toHaveLength(1));
  expect(await after(60)).toEqual([idle]);

  for (const { questionId } of unanswered()) await questions.answer(questionId, { colour: { selected: ['blue'] } });
  await turn;
  expect(await after(14)).toEqual([idle]);
  expect(await after(1)).toEqual([]);
});

describe('a chat with a schedule of its own', () => {
  const schedule = (ownerSessionId: string) =>
    new ScheduleStore().create({ name: 'daily', prompt: 'p', cron: '0 8 * * *', ownerSessionId });

  it('keeps its process until the schedule is switched off', async () => {
    await open(idle);
    const { id } = await schedule(idle);
    expect(await after(60)).toEqual([idle]);

    await new ScheduleStore().update(id, { enabled: false });
    expect(await after(0)).toEqual([]);
  });

  it('gets a process again when it was given the schedule after it had given its own back', async () => {
    await open(idle);
    expect(await after(15)).toEqual([]);

    await schedule(idle);
    expect(await after(1)).toEqual([idle]);
    await connected(idle);
    expect(await after(60)).toEqual([idle]);
  });

  it('may be any chat as long as that cannot be read', async () => {
    await open(idle);
    writeFileSync(path.join(chats.dir, 'webhooks.json'), '{');
    pass(60);
    await expect(idleChats.look()).rejects.toThrow();
    expect(withProcess()).toEqual([idle]);
  });
});

it('ends one chat after another when all are due at once, as after a night of sleep', async () => {
  const all = chatIds('a', 'b', 'c');
  await open(...all);
  for (const id of all) chats.set('slow', id);
  pass(600);
  const looked = idleChats.look();
  // Two looks at once are one.
  expect(idleChats.look()).toBe(looked);

  for (const [i, id] of all.entries()) {
    await vi.waitFor(() => expect(withProcess()).toEqual(all.slice(i + 1)));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(withProcess()).toEqual(all.slice(i + 1));
    chats.set('slow', id, false);
  }
  await looked;
});

it('looks by itself, until it is stopped', async () => {
  vi.useRealTimers();
  const quick = new IdleChats(pool, { afterMs: 200, everyMs: 20 });
  await open(idle);
  const stop = quick.start();
  await vi.waitFor(() => expect(withProcess()).toEqual([]), { timeout: 10_000 });

  stop();
  await open(idle);
  await new Promise((resolve) => setTimeout(resolve, 500));
  expect(withProcess()).toEqual([idle]);
});
