import { spawn, type SpawnOptions } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { platformSocket } from '@moxxy/runner';
import { removeDir } from '@moxxy/vitest-preset/fs';

// The real one, which a test can make refuse once.
vi.mock('node:child_process', async (importActual) => {
  const actual = await importActual<typeof import('node:child_process')>();
  return { ...actual, spawn: vi.fn(actual.spawn) };
});

import { setRunnerExtraEnv } from './runner-env';
import { RunnerPool } from './runner-pool';
import { RunnerSupervisor } from './runner-supervisor';
import { SpareRunner } from './spare-runner';

/**
 * A stand-in CLI run as a real process. It writes one line per step to
 * `log`: how it was started, which chat it was given, when it ended. The file
 * `standby-mode` changes how `standby` behaves, and nothing answers a chat that
 * attaches while the file `held` is there.
 */
const CLI = `
const fs = require('node:fs'), net = require('node:net'), path = require('node:path');
const dir = __dirname, command = process.argv[2];
const log = (...line) => fs.appendFileSync(path.join(dir, 'log'), [process.pid, ...line].join(' ') + '\\n');
const mode = command === 'standby' && fs.existsSync(path.join(dir, 'standby-mode')) ? fs.readFileSync(path.join(dir, 'standby-mode'), 'utf8') : '';
const endSlowly = (last) => process.on('SIGTERM', () => { log('leaving'); last(); setTimeout(process.exit, 200, 0); });
const serve = (how, env) => net.createServer((client) => {
  client.on('error', () => {});
  client.on('data', (request) => {
    const { id, method } = JSON.parse(request);
    if (method !== 'attach') return;
    const answer = (body) => client.write(JSON.stringify({ id, ...body }) + '\\n');
    const accept = () => fs.existsSync(path.join(dir, 'held')) ? setTimeout(accept, 10) : answer({ result: { info: { sessionId: 's' } } });
    if (mode === 'ends as the chat attaches') process.exit(1);
    if (mode === 'never answers the chat') return log('asked');
    if (mode === 'answers only when it is ended') return endSlowly(accept);
    if (mode === 'refuses the chat') { endSlowly(() => {}); return answer({ error: { message: 'no' } }); }
    accept();
  });
}).listen(env.MOXXY_RUNNER_SOCKET, () => log(how, env.MOXXY_SESSION_ID, process.cwd()));
log('started', command);
if (command === 'serve') serve('serve', process.env);
else if (mode === 'unknown') process.exit(2);
else {
  let text = '';
  process.stdin.on('data', (d) => {
    text += d;
    if (!text.endsWith('\\n')) return;
    const chat = JSON.parse(text); text = 'taken';
    if (mode === 'has loaded older code') process.exit(75);
    if (mode === 'crashes') process.exit(1);
    if (mode === 'is killed') return process.kill(process.pid, 'SIGKILL');
    if (mode === 'never opens its socket') { log('hangs'); return setInterval(() => {}, 1_000); }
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
});

afterEach(async () => {
  await Promise.all(stops.map((stop) => stop()));
  vi.restoreAllMocks();
  process.chdir(originalCwd);
  process.env = originalEnv;
  await removeDir(tmp);
});

const lines = (): string[][] =>
  readFileSync(path.join(tmp, 'log'), 'utf8').split('\n').filter(Boolean).map((line) => line.split(' '));
const started = (command: string): string[] => lines().filter((l) => l[1] === 'started' && l[2] === command).map((l) => l[0]!);
const running = (): string[] => lines().filter((l) => l[1] === 'started').map((l) => l[0]!).filter(alive);
const spareThat = (mode: string): void => writeFileSync(path.join(tmp, 'standby-mode'), mode);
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

function chat(id: string, spare: SpareRunner, spareHandoverMs?: number): RunnerSupervisor {
  const supervisor = new RunnerSupervisor(socket(id), id, { spare, spareHandoverMs });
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
    spareThat('unknown');
    const { spare, pid } = await readySpare();
    await until('the refusal', () => !alive(pid));
    await new Promise((r) => setTimeout(r, 100));
    spare.prepare();
    await new Promise((r) => setTimeout(r, 200));

    expect(started('standby')).toEqual([pid]);
  });

  // Node throws some refusals (out of memory) and reports others as an event (too many open files).
  it.each([
    ['throws', () => { throw new Error('spawn ENOMEM'); }],
    ['reports', (_command: string, args: readonly string[], options: SpawnOptions) => spawn(path.join(tmp, 'missing'), args, options)],
  ])('logs a start the system refuses and tries again when next asked (Node %s it)', async (_how, refuse) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.mocked(spawn).mockImplementationOnce(refuse as typeof spawn);
    const spare = newSpare();
    spare.prepare();
    await until('the refusal in the log', () => warn.mock.calls.length > 0);
    expect(String(warn.mock.calls[0])).toMatch(/prepare.*spawn/);

    spare.prepare();
    await until('a spare', () => started('standby').length === 1);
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

  it.each([
    'has loaded older code',
    'crashes',
    'is killed',
    'never opens its socket',
    'ends as the chat attaches',
    'refuses the chat',
    'never answers the chat',
    'answers only when it is ended',
  ])('starts normally at once when the spare %s', async (mode) => {
    spareThat(mode);
    const { spare, pid } = await readySpare();
    const supervisor = chat('chat-1', spare, 300);
    const phases: string[] = [];
    let spareLeft = true;
    supervisor.on('change', ({ phase }) => {
      phases.push(phase.phase);
      if (phase.phase === 'spawning') spareLeft = alive(pid);
    });

    void supervisor.run();
    await until('the chat', connected(supervisor));

    expect(phases).not.toContain('reconnecting');
    expect(supervisor.snapshot().attempts).toBe(0);
    expect(started('serve')).toHaveLength(1);
    expect(spareLeft, 'the spare is still there when the chat starts its own process').toBe(false);
  });

  it('does not keep trying to reach a spare that is gone when the chat attaches', async () => {
    const { spare, pid } = await readySpare();
    const supervisor = chat('chat-1', spare);
    let goneAt = 0;
    let lostMs = 0;
    supervisor.on('change', ({ phase }) => {
      if (phase.phase === 'attaching' && !goneAt) {
        process.kill(Number(pid), 'SIGKILL');
        // Holds this process until that one is gone, so there is nobody to connect to.
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
        goneAt = Date.now();
      } else if (phase.phase === 'spawning' && goneAt) {
        lostMs = Date.now() - goneAt;
      }
    });

    void supervisor.run();
    await until('the chat', connected(supervisor));

    expect(started('serve')).toHaveLength(1);
    expect(lostMs).toBeLessThan(1_000);
  });

  // Each step is one the chat waits for: the socket, the answer to its attach, the end of a failed spare.
  describe.each([
    ['never opens its socket', 'hangs'],
    ['never answers the chat', 'asked'],
    ['refuses the chat', 'leaving'],
  ])('that %s', (mode, step) => {
    let supervisor: RunnerSupervisor;

    beforeEach(async () => {
      spareThat(mode);
      const { spare, pid } = await readySpare();
      supervisor = chat('chat-1', spare);
      // Skips the pause between two attempts, as the Retry button does.
      supervisor.on('change', ({ phase }) => {
        if (phase.phase === 'reconnecting') setImmediate(() => supervisor.forceRetry());
      });
      void supervisor.run();
      // Windows ends a process at once: nothing is logged as it leaves.
      await until(step, () => lines().some((l) => l[1] === step) || !alive(pid));
    });

    /** One process is left, it runs the chat this way, and it goes with the chat. */
    async function expectOnly(how: string, cwd: string): Promise<void> {
      await until('the chat', connected(supervisor));
      expect(lines().at(-1)).toEqual([...running(), how, 'chat-1', cwd]);
      await supervisor.stop();
      expect(running()).toEqual([]);
    }

    it('starts with the CLI in place now when it is restarted meanwhile', async () => {
      writeFileSync(path.join(tmp, 'updated.cjs'), CLI.replace("serve('serve'", "serve('updated'"));
      process.env.MOXXY_CLI_ENTRY = path.join(tmp, 'updated.cjs');
      await supervisor.restart();
      await expectOnly('updated', tmp);
    });

    it('starts in the new folder when that changes meanwhile', async () => {
      const work = realpathSync(mkdtempSync(path.join(tmp, 'work-')));
      await supervisor.setCwd(work);
      await expectOnly('serve', work);
    });

    it('starts empty when it is reset meanwhile', async () => {
      const log = path.join(tmp, 'sessions', 'chat-1.jsonl');
      mkdirSync(path.dirname(log));
      writeFileSync(log, 'the old conversation');
      await supervisor.resetSession();
      expect(readFileSync(log, 'utf8')).toBe('');
      await expectOnly('serve', tmp);
    });

    it('starts nothing more when it is closed meanwhile', async () => {
      await supervisor.stop();
      await new Promise((r) => setTimeout(r, 200));
      expect(running()).toEqual([]);
    });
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
  it('prepares no spare while a chat is still starting', async () => {
    writeFileSync(path.join(tmp, 'held'), '');
    const pool = new RunnerPool({ spareDelayMs: 0 });
    stops.push(() => pool.stopAll());
    const first = await pool.getOrCreate('chat-1', tmp);
    await until('the chat to attach', () => first.snapshot().phase.phase === 'attaching');
    await new Promise((r) => setTimeout(r, 200));
    expect(started('standby')).toEqual([]);

    rmSync(path.join(tmp, 'held'));
    await until('the chat and a spare', () => connected(first)() && started('standby').length === 1);
  });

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
