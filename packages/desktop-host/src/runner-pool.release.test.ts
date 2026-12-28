/** A chat gives its process back: the pool, supervisors and chat processes are real. */
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConnectionPhase } from '@moxxy/desktop-ipc-contract';
import { platformSocket, type RemoteSession } from '@moxxy/runner';
import { asToolCallId, assertDefined } from '@moxxy/sdk';
import { ChatProcesses, chatIds, isAlive } from './chat-process.test-support';
import { RunnerPool, UNBOUND_ID } from './runner-pool';

const [shown, idle, removed] = chatIds('shown', 'idle', 'removed');
let chats: ChatProcesses;
let pool: RunnerPool;
/** Every phase the windows were told about per chat, `gone` once the pool no longer knows it. */
let told: Map<string, Array<ConnectionPhase['phase'] | 'gone'>>;

const phase = (id: string) => pool.get(id)?.snapshot().phase.phase;
const connected = (id: string) => vi.waitFor(() => expect(phase(id)).toBe('connected'), { timeout: 15_000 });

async function open(id: string): Promise<RemoteSession> {
  await pool.getOrCreate(id, chats.dir);
  await connected(id);
  const session = pool.get(id)?.remote();
  assertDefined(session, 'a connected chat has a session');
  return session;
}

beforeEach(async () => {
  chats = new ChatProcesses();
  pool = new RunnerPool({ spareDelayMs: 60_000 });
  told = new Map();
  pool.on('change', (id: string) => told.set(id, [...(told.get(id) ?? []), phase(id) ?? 'gone']));
  await open(shown);
});

afterEach(async () => {
  await pool.stopAll();
  await chats.dispose();
});

describe('a chat whose process nothing needs', () => {
  it('gives it back with everything it started, and is then like a chat never opened', async () => {
    await open(idle);
    const { process, helper } = chats.pids(idle);

    expect(await pool.release(idle)).toEqual({ kind: 'ending' });

    expect(isAlive(process)).toBe(false);
    await vi.waitFor(() => expect(isAlive(helper)).toBe(false));
    expect(pool.get(idle)).toBeNull();
    expect(pool.list().map(({ id }) => id)).toEqual([shown]);
    expect(told.get(idle)).toEqual(['resolving-cli', 'spawning', 'attaching', 'connected', 'gone']);
    expect(isAlive(chats.pids(shown).process)).toBe(true);
  });

  it('ends itself: nobody has to end it', async () => {
    await open(idle);
    await pool.release(idle);
    // Only an ending of its own gets this far on every system: Windows cannot ask a process to end.
    expect(chats.history(idle)).toEqual(['started', 'ended']);
  });

  it('comes back in the mode it worked in, from the first moment it is there', async () => {
    const first = await open(idle);
    first.modes.setActive('plan');
    await vi.waitFor(() => expect(first.getInfo().activeMode).toBe('plan'));
    await pool.release(idle);

    const modes: Array<string | null> = [];
    pool.on('change', () => {
      const now = pool.get(idle)?.snapshot().phase;
      if (now?.phase === 'connected') modes.push(now.activeMode);
    });
    const back = await open(idle);

    expect(modes).toEqual(['plan']);
    expect(back.getInfo().activeMode).toBe('plan');
  });
});

/** A chat's file knows only a connection that was used: an app restart would lose this choice. */
it('a chat comes back on the connection picked for it, also one no message has used yet', async () => {
  const first = await open(idle);
  await first.setActiveProvider('two');
  await pool.release(idle);

  const connections: Array<string | null> = [];
  pool.on('change', () => {
    const now = pool.get(idle)?.snapshot().phase;
    if (now?.phase === 'connected') connections.push(now.activeProvider);
  });
  await open(idle);

  expect(connections).toEqual(['two']);
});

describe('what the person allowed for a conversation', () => {
  const write = { callId: asToolCallId('c'), name: 'Write', input: {} };
  const allowed = () => pool.get(idle)?.grants.covers(write);
  beforeEach(async () => {
    await open(idle);
    pool.get(idle)?.grants.remember(write, { mode: 'allow_session' }, { sessionId: idle });
    await pool.release(idle);
    await open(idle);
  });

  it('is still allowed after the chat gave its process back', () => {
    expect(allowed()).toBe(true);
  });

  it('is not allowed in a new one', async () => {
    await pool.get(idle)?.resetSession();
    expect(allowed()).toBe(false);
  });
});

describe('a chat that keeps its process', () => {
  const stays = async (id: string, why: string) => {
    const before = chats.pids(id).process;
    expect(await pool.release(id)).toEqual({ kind: 'stays', why });
    expect(isAlive(before)).toBe(true);
    expect(phase(id)).toBe('connected');
    expect(chats.history(id)).toEqual(['started']);
  };

  it('one in which something still works', async () => {
    chats.set('busy', idle);
    await open(idle);
    await stays(idle, 'stand-in: work goes on');
  });

  it('one whose process is from before chats could be asked', async () => {
    chats.set('old', idle);
    await open(idle);
    await stays(idle, 'its process cannot say whether it is in use');
  });

  it('the one on screen, without even asking it', async () => {
    await stays(shown, 'it is the open chat');
  });

  it('the one terminals find by its address, as they may come at any time', async () => {
    process.env.MOXXY_RUNNER_SOCKET = platformSocket(path.basename(chats.dir), path.join(chats.dir, 'shared.sock'));
    await pool.getOrCreate(UNBOUND_ID, null);
    await connected(UNBOUND_ID);
    await stays(UNBOUND_ID, 'terminals attach to it');
  });

  it('one the pool does not know: it has no process', async () => {
    expect(await pool.release('never-opened')).toEqual({ kind: 'stays', why: 'it has no process' });
  });
});

describe('a chat wanted again while it gives its process back', () => {
  it('waits for the answer of the one it has when it is opened meanwhile', async () => {
    await open(idle);
    chats.set('silent', idle);
    const released = pool.release(idle);
    const opened = pool.getOrCreate(idle, chats.dir);
    chats.set('silent', idle, false);

    expect(await released).toEqual({ kind: 'ending' });
    pool.setActive(idle);
    expect(pool.active()).toBe(await opened);
    await connected(idle);
    expect(chats.history(idle)).toEqual(['started', 'ended', 'started']);
  });

  it('never has two processes at once, however long the old one takes to end', async () => {
    chats.set('slow', idle);
    await open(idle);
    const old = chats.pids(idle).process;
    const released = pool.release(idle);
    await vi.waitFor(() => expect(pool.get(idle)).toBeNull());

    await pool.getOrCreate(idle, chats.dir);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(isAlive(old)).toBe(true);
    expect(chats.history(idle)).toEqual(['started']);

    chats.set('slow', idle, false);
    await released;
    await connected(idle);
    expect(chats.history(idle)).toEqual(['started', 'ended', 'started']);
  });

  it('gets a new process at once when it became the open chat meanwhile', async () => {
    await open(idle);
    chats.set('silent', idle);
    const released = pool.release(idle);
    await pool.remove(shown);
    expect(pool.activeWorkspaceId()).toBe(idle);
    chats.set('silent', idle, false);

    await released;
    await connected(idle);
    expect(pool.activeWorkspaceId()).toBe(idle);
    expect(chats.history(idle)).toEqual(['started', 'ended', 'started']);
  });
});

describe('a chat brought back without being opened', () => {
  it('gets a new process in its folder, and the open chat stays open', async () => {
    await open(idle);
    await pool.release(idle);

    await pool.bringBack(idle);
    await connected(idle);

    expect(chats.history(idle)).toEqual(['started', 'ended', 'started']);
    expect(pool.get(idle)?.getCwd()).toBe(chats.dir);
    expect(pool.activeWorkspaceId()).toBe(shown);
  });

  it('waits when it is wanted while it gives its process back', async () => {
    await open(idle);
    chats.set('silent', idle);
    const released = pool.release(idle);
    const back = pool.bringBack(idle);
    chats.set('silent', idle, false);

    await Promise.all([released, back]);
    await connected(idle);
    expect(chats.history(idle)).toEqual(['started', 'ended', 'started']);
  });

  it('is only ever one that gave its process back', async () => {
    await open(idle);
    await open(removed);
    await pool.release(removed);
    await pool.remove(removed);

    for (const id of [idle, 'never-opened', removed]) await pool.bringBack(id);

    expect(pool.list().map(({ id }) => id)).toEqual([shown, idle]);
    expect(chats.history(idle)).toEqual(['started']);
  });
});

describe('a process the app ends', () => {
  const supervisor = () => {
    const found = pool.get(idle);
    assertDefined(found, 'the chat is open');
    return found;
  };

  it.each([
    ['removing the chat', () => pool.remove(idle)],
    ['quitting the app', () => pool.stopAll()],
    ['restarting it', () => supervisor().restart()],
    ['a new conversation', () => supervisor().resetSession()],
    ['another folder', () => supervisor().setCwd(path.join(chats.dir, '..'))],
  ])('%s: ends itself with all that it started, also where a signal would end it at once', async (_what, ends) => {
    chats.set('killed', idle);
    chats.set('busy', idle);
    await open(idle);
    const { process, helper } = chats.pids(idle);

    await ends();

    expect(isAlive(process)).toBe(false);
    expect(chats.history(idle).slice(0, 2)).toEqual(['started', 'ended']);
    await vi.waitFor(() => expect(isAlive(helper)).toBe(false));
  });

  it('is ended all the same when it is from before it could be told', async () => {
    chats.set('killed', idle);
    chats.set('old', idle);
    await open(idle);
    const { process } = chats.pids(idle);

    await pool.remove(idle);

    expect(isAlive(process)).toBe(false);
    expect(chats.history(idle)).toEqual(['started']);
  });
});

describe('whoever ends chats for good', () => {
  it.each([
    ['removing the chat', () => pool.remove(idle)],
    ['quitting the app', () => pool.stopAll()],
  ])('%s waits for a process that is still ending', async (_what, ends) => {
    chats.set('slow', idle);
    await open(idle);
    const old = chats.pids(idle).process;
    void pool.release(idle);
    await vi.waitFor(() => expect(pool.get(idle)).toBeNull());

    setTimeout(() => chats.set('slow', idle, false), 200);
    await ends();
    expect(isAlive(old)).toBe(false);
  });
});
