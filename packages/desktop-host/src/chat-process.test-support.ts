/**
 * A stand-in CLI for tests of the pool: `serve` is a real runner process, with a
 * helper process of its own, that ends itself when it is asked and nothing needs
 * it. Files next to it, named after the chat, change how it behaves:
 *
 *   busy-<chat>    something in it still works
 *   old-<chat>     it is from before chats could be asked
 *   slow-<chat>    it takes as long to end as the file is there
 *   silent-<chat>  it does not get to the question as long as the file is there
 *   asks-<chat>    a turn in it asks the person which colour they want
 *   writes-<chat>  a turn in it wants to write a file
 *   killed-<chat>  a signal ends it at once, as every signal does on Windows
 */
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { removeDir } from '@moxxy/vitest-preset/fs';

const built = (name: string): string =>
  JSON.stringify(pathToFileURL(path.resolve(import.meta.dirname, `../node_modules/@moxxy/${name}/dist/index.js`)).href);

const CLI = `
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { Session, silentLogger } from ${built('core')};
import { acceptRelease, startRunnerServer } from ${built('runner')};
import { asSessionId, defineMode, definePlugin, defineProvider } from ${built('sdk')};

const chat = process.env.MOXXY_SESSION_ID;
const is = (what) => existsSync(path.join(import.meta.dirname, what + '-' + chat));
const log = (what, ...more) => appendFileSync(path.join(import.meta.dirname, 'log'), [chat, what, process.pid, ...more].join(' ') + '\\n');
// Ends with this process however that ends, so a test leaves nothing behind.
const helper = spawn(process.execPath, ['-e', 'process.stdin.resume().on("end", () => process.exit())'], { stdio: ['pipe', 'ignore', 'ignore'] });
const colour = { id: 'colour', question: 'Which?', options: [{ id: 'blue', label: 'Blue' }], multiSelect: false, allowOther: false };
const run = async function* ({ sessionId, turnId, signal, permissions }) {
  if (is('asks')) await session.questions.ask({ turnId, questions: [colour], signal });
  if (!is('writes')) return;
  const { mode } = await permissions.check({ callId: 'write', name: 'Write', input: {} }, { sessionId, turnId });
  log(mode === 'deny' ? 'refused' : 'wrote');
};
const mode = (name, more) => defineMode({ name, run, ...more });
const models = [{ id: 'm', contextWindow: 1_000, supportsTools: false, supportsStreaming: true }];
const provider = (name) => defineProvider({ name, models, createClient: () => ({ name, models, stream: async function* () {} }) });

const session = new Session({ cwd: process.cwd(), logger: silentLogger, sessionId: asSessionId(chat) });
session.pluginHost.registerStatic(definePlugin({
  name: 'stand-in',
  modes: [mode('default'), mode('plan'), mode('goal', { badge: { label: 'GOAL', tone: 'attention' } })],
  providers: [provider('one'), provider('two')],
  hooks: {
    onIdleCheck: () => {
      while (is('silent')) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
      return is('busy') ? 'work goes on' : undefined;
    },
    onShutdown: () => void helper.kill(),
  },
}));
session.providers.setActive('one');
log('started', helper.pid);
const server = await startRunnerServer(session, { socketPath: process.env.MOXXY_RUNNER_SOCKET });
const end = async () => {
  await server.close();
  while (is('slow')) await sleep(10);
  await session.close();
  log('ended');
  process.exit(0);
};
if (!is('killed')) process.on('SIGTERM', () => void end());
if (!is('old')) acceptRelease(session, server, { end: () => void end() });
`;

/** Names of chats that no other test file has: on Windows a chat's address holds for the whole computer. */
export const chatIds = <const T extends string[]>(...names: T) => names.map((name) => `${name}-${randomUUID().slice(0, 8)}`) as { [K in keyof T]: string };

/** A Moxxy home of its own whose chats run in the stand-in CLI. */
export class ChatProcesses {
  private readonly originalEnv = { ...process.env };
  readonly dir = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'idle-')));

  constructor() {
    writeFileSync(path.join(this.dir, 'cli.mjs'), CLI);
    writeFileSync(path.join(this.dir, 'log'), '');
    process.env = { ...this.originalEnv, MOXXY_HOME: this.dir, MOXXY_CLI_ENTRY: path.join(this.dir, 'cli.mjs') };
  }

  async dispose(): Promise<void> {
    process.env = this.originalEnv;
    await removeDir(this.dir);
  }

  /** Make the processes of `chat` behave in one of the ways above, or as usual again. */
  set(what: 'busy' | 'old' | 'slow' | 'silent' | 'asks' | 'writes' | 'killed', chat: string, on = true): void {
    const file = path.join(this.dir, `${what}-${chat}`);
    if (on) writeFileSync(file, '');
    else if (existsSync(file)) rmSync(file);
  }

  /** What the processes of `chat` did, in order, such as `started` and `ended`. */
  history(chat: string): string[] {
    return this.lines(chat).map(([, what = '']) => what);
  }

  /** The process `chat` started last, and the helper process that one started. */
  pids(chat: string): { process: number; helper: number } {
    const started = this.lines(chat).findLast(([, what]) => what === 'started');
    if (!started) throw new Error(`no process of ${chat} started`);
    return { process: Number(started[2]), helper: Number(started[3]) };
  }

  private lines(chat: string): string[][] {
    return readFileSync(path.join(this.dir, 'log'), 'utf8')
      .split('\n')
      .map((line) => line.split(' '))
      .filter(([of]) => of === chat);
  }
}

export const isAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
