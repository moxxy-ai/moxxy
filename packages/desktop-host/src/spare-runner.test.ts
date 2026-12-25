import { existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { removeDir } from '@moxxy/vitest-preset/fs';

vi.mock('@moxxy/runner', async (importActual) => ({
  ...(await importActual<typeof import('@moxxy/runner')>()),
  connectRemoteSession: vi.fn(),
}));

import { connectRemoteSession, platformSocket, type RemoteSession } from '@moxxy/runner';
import { setRunnerExtraEnv } from './runner-env';
import { RunnerPool } from './runner-pool';
import { RunnerSupervisor } from './runner-supervisor';
import { SpareRunner } from './spare-runner';

/**
 * A stand-in CLI run as a real process. It writes one line per step to
 * `log`: how it was started, which chat it was given, when it ended. The file
 * `standby-mode` changes how `standby` behaves.
 */
const CLI = `
const fs = require('node:fs'), net = require('node:net'), path = require('node:path');
const dir = __dirname, command = process.argv[2];
const log = (...line) => fs.appendFileSync(path.join(dir, 'log'), [process.pid, ...line].join(' ') + '\\n');
const serve = (how, env) => net.createServer((c) => c.on('error', () => {})).listen(env.MOXXY_RUNNER_SOCKET, () => log(how, env.MOXXY_SESSION_ID, process.cwd()));
const mode = fs.existsSync(path.join(dir, 'standby-mode')) ? fs.readFileSync(path.join(dir, 'standby-mode'), 'utf8') : '';
log('started', command);
if (command === 'serve') serve('serve', process.env);
else if (mode === 'unknown') process.exit(2);
else {
  let text = '';
  process.stdin.on('data', (d) => {
    text += d;
    if (!text.endsWith('\\n')) return;
    if (mode === 'outdated') process.exit(75);
    if (mode === 'crashes') process.exit(1);
    if (mode === 'is killed') return process.kill(process.pid, 'SIGKILL');
    if (mode === 'hangs') return log('hangs');
    const chat = JSON.parse(text); text = 'taken';
    if (chat.cwd) process.chdir(chat.cwd);
    serve('spare', chat.env);
  });
  process.stdin.on('end', () => { if (text !== 'taken') process.exit(0); });
}
`;

const originalEnv = { ...process.env };
const originalCwd = process.cwd();
let tmp: string;
let stops: Array<() => Promise<void>>;

beforeEach(() => {
  tmp = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'spare-')));
  process.env = { ...originalEnv, MOXXY_HOME: tmp, MOXXY_CLI_ENTRY: path.join(tmp, 'cli.cjs') };
  writeFileSync(path.join(tmp, 'cli.cjs'), CLI);
  writeFileSync(path.join(tmp, 'log'), '');
  process.chdir(tmp);
  stops = [];
  vi.mocked(connectRemoteSession).mockImplementation(async () => openSession());
});

afterEach(async () => {
  await Promise.all(stops.map((stop) => stop()));
  process.chdir(originalCwd);
  process.env = originalEnv;
  vi.mocked(connectRemoteSession).mockReset();
  await removeDir(tmp);
});

function openSession(): RemoteSession {
  let closed = (): void => undefined;
  return {
    getInfo: () => ({ sessionId: 's', activeProvider: null, activeMode: null }),
    onClose: (handler: () => void) => { closed = handler; },
    close: async () => closed(),
  } as unknown as RemoteSession;
}

const lines = (): string[][] =>
  readFileSync(path.join(tmp, 'log'), 'utf8').split('\n').filter(Boolean).map((line) => line.split(' '));
const started = (command: string): string[] => lines().filter((l) => l[1] === 'started' && l[2] === command).map((l) => l[0]!);
const socket = (name: string): string => platformSocket(`spare-test-${process.pid}-${name}`, path.join(tmp, `${name}.sock`));

const alive = (pid: string): boolean => {
  try { process.kill(Number(pid), 0); return true; } catch { return false; }
};

async function until(what: string, condition: () => boolean, timeoutMs = 10_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`not within ${timeoutMs} ms: ${what}\n${lines().map((l) => l.join(' ')).join('\n')}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

function newSpare(): SpareRunner {
  const spare = new SpareRunner({ delayMs: 0 });
  stops.push(() => spare.stop());
  return spare;
}

/** A spare that has started and waits. */
async function readySpare(): Promise<{ spare: SpareRunner; pid: string }> {
  const spare = newSpare();
  spare.prepare();
  await until('a spare', () => started('standby').length === 1);
  return { spare, pid: started('standby')[0]! };
}

function chat(id: string, spare: SpareRunner): RunnerSupervisor {
  const supervisor = new RunnerSupervisor(socket(id), id, { spare });
  stops.push(() => supervisor.stop());
  return supervisor;
}

const connected = (supervisor: RunnerSupervisor) => (): boolean => supervisor.snapshot().phase.phase === 'connected';

describe('SpareRunner', () => {
  it('keeps one process however often it is asked for, and ends it on stop', async () => {
    const { spare, pid } = await readySpare();
    spare.prepare();
    spare.prepare();
    await new Promise((r) => setTimeout(r, 200));
    expect(started('standby')).toEqual([pid]);

    await spare.stop();
    await until('the spare to end', () => !alive(pid));
    spare.prepare();
    await new Promise((r) => setTimeout(r, 200));
    expect(started('standby')).toEqual([pid]);
  });

  it('starts nothing when it is stopped before its turn', async () => {
    const spare = new SpareRunner({ delayMs: 50 });
    spare.prepare();
    await spare.stop();
    await new Promise((r) => setTimeout(r, 250));

    expect(lines()).toEqual([]);
  });

  it('does not try again with a CLI that cannot do this', async () => {
    writeFileSync(path.join(tmp, 'standby-mode'), 'unknown');
    const { spare, pid } = await readySpare();
    await until('the refusal', () => !alive(pid));
    await new Promise((r) => setTimeout(r, 100));
    spare.prepare();
    await new Promise((r) => setTimeout(r, 200));

    expect(started('standby')).toEqual([pid]);
  });
});

describe('a chat with a spare process', () => {
  it('starts in that process, in its own folder and under its own id', async () => {
    const { spare, pid } = await readySpare();
    const supervisor = chat('chat-1', spare);
    const work = realpathSync(mkdtempSync(path.join(tmp, 'work-')));
    await supervisor.setCwd(work);

    void supervisor.run();
    await until('the chat', connected(supervisor));

    expect(lines().at(-1)).toEqual([pid, 'spare', 'chat-1', work]);
    expect(started('serve')).toEqual([]);

    await supervisor.stop();
    await until('the process of the closed chat to end', () => !alive(pid));
  });

  it('leaves the second of two quick chats to a normal start', async () => {
    const { spare } = await readySpare();
    const [first, second] = [chat('chat-1', spare), chat('chat-2', spare)];
    void first.run();
    void second.run();
    await until('both chats', () => connected(first)() && connected(second)());

    expect(lines().filter((l) => l[1] === 'spare').map((l) => l[2])).toEqual(['chat-1']);
    expect(lines().filter((l) => l[1] === 'serve').map((l) => l[2])).toEqual(['chat-2']);
  });

  it.each(['outdated', 'crashes', 'is killed'])('starts normally at once when the spare %s as the chat takes it', async (mode) => {
    writeFileSync(path.join(tmp, 'standby-mode'), mode);
    const { spare, pid } = await readySpare();
    const supervisor = chat('chat-1', spare);
    const phases: string[] = [];
    supervisor.on('change', (snapshot) => phases.push(snapshot.phase.phase));

    void supervisor.run();
    await until('the chat', connected(supervisor));

    expect(phases).not.toContain('reconnecting');
    expect(started('serve')).toHaveLength(1);
    expect(alive(pid)).toBe(false);
  });

  it('starts with the CLI in place now when it is restarted before the spare is up', async () => {
    writeFileSync(path.join(tmp, 'standby-mode'), 'hangs');
    const { spare } = await readySpare();
    const supervisor = chat('chat-1', spare);
    void supervisor.run();
    await until('the spare to take the chat', () => lines().some((l) => l[1] === 'hangs'));

    writeFileSync(path.join(tmp, 'updated.cjs'), CLI.replace("serve('serve'", "serve('updated'"));
    process.env.MOXXY_CLI_ENTRY = path.join(tmp, 'updated.cjs');
    await supervisor.restart();
    await until('the chat', connected(supervisor));

    expect(started('serve')).toHaveLength(1);
    expect(lines().at(-1)?.[1]).toBe('updated');
  });

  it('starts normally when the app would now start it differently', async () => {
    const { spare, pid } = await readySpare();
    setRunnerExtraEnv({ MOXXY_SPARE_TEST: 'a new address' });
    const supervisor = chat('chat-1', spare);
    void supervisor.run();
    await until('the chat', connected(supervisor));

    expect(started('serve')).toHaveLength(1);
    await until('the old spare to end', () => !alive(pid));
  });

  it('goes back to normal starts after the first one', async () => {
    const { spare } = await readySpare();
    const supervisor = chat('chat-1', spare);
    void supervisor.run();
    await until('the chat', connected(supervisor));
    spare.prepare();
    await until('another spare', () => started('standby').length === 2);

    await supervisor.restart();
    await until('the restarted chat', () => started('serve').length === 1 && connected(supervisor)());

    expect(alive(started('standby')[1]!)).toBe(true);
  });
});

describe('RunnerPool', () => {
  it('prepares a spare once a chat is open, gives it to the next one, and leaves nothing running', async () => {
    const pool = new RunnerPool({ spareDelayMs: 0 });
    stops.push(() => pool.stopAll());
    const first = await pool.getOrCreate('chat-1', tmp);
    expect(started('standby')).toEqual([]);
    await until('the first chat and a spare', () => connected(first)() && started('standby').length === 1);

    const second = await pool.getOrCreate('chat-2', tmp);
    await until('the second chat and a new spare', () => connected(second)() && started('standby').length === 2);
    expect(lines().filter((l) => l[1] === 'spare').map((l) => l[2])).toEqual(['chat-2']);

    await pool.stopAll();
    const pids = lines().filter((l) => l[1] === 'started').map((l) => l[0]!);
    expect(pids).toHaveLength(3);
    await until('every process to end', () => pids.every((pid) => !alive(pid)));
    expect(existsSync(path.join(tmp, 'log'))).toBe(true);
  });
});
