import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readSessionMeta, seedSessionMeta } from '@moxxy/core';
import { platformSocket } from '@moxxy/runner';
import { removeDir } from '@moxxy/vitest-preset/fs';

import { RunnerSupervisor } from './runner-supervisor';

const built = (name: string): string =>
  JSON.stringify(pathToFileURL(path.resolve(import.meta.dirname, `../node_modules/@moxxy/${name}/dist/index.js`)).href);

/** A stand-in CLI: a real runner process with the modes and the connections this needs. */
const CLI = `
import { Session, silentLogger } from ${built('core')};
import { startRunnerServer } from ${built('runner')};
import { defineMode, definePlugin, defineProvider } from ${built('sdk')};
const provider = (name) => defineProvider({ name, models: [], createClient: () => ({ name, models: [] }) });
const mode = (name, more) => defineMode({ name, run: async function* () {}, ...more });
const session = new Session({ cwd: process.cwd(), logger: silentLogger });
session.pluginHost.registerStatic(definePlugin({
  name: 'modes',
  providers: [provider('first'), provider('second')],
  modes: [mode('default'), mode('plan'), mode('goal', { badge: { label: 'GOAL', tone: 'attention' } })],
}));
session.providers.setActive('first');
await startRunnerServer(session, { socketPath: process.env.MOXXY_RUNNER_SOCKET });
`;

const originalEnv = { ...process.env };
let tmp: string;
let supervisor: RunnerSupervisor;
/** The mode of every connection the windows were told about, in order. */
let told: Array<string | null>;

beforeEach(async () => {
  tmp = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'mode-')));
  writeFileSync(path.join(tmp, 'cli.mjs'), CLI);
  process.env = { ...originalEnv, MOXXY_HOME: tmp, MOXXY_CLI_ENTRY: path.join(tmp, 'cli.mjs') };
  told = [];
  supervisor = new RunnerSupervisor(platformSocket(`mode-test-${process.pid}`, path.join(tmp, 'serve.sock')), 'chat-1');
  supervisor.on('change', ({ phase }) => {
    if (phase.phase === 'connected') told.push(phase.activeMode);
    // Skips the pause between two attempts, as the Retry button does.
    if (phase.phase === 'reconnecting') setImmediate(() => supervisor.forceRetry());
  });
  await supervisor.setCwd(tmp);
  void supervisor.run();
  await connection(1);
});

afterEach(async () => {
  await supervisor.stop();
  process.env = originalEnv;
  await removeDir(tmp);
});

async function until(what: string, condition: () => boolean): Promise<void> {
  const deadline = Date.now() + 10_000;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`not within 10 s: ${what}\n${supervisor.snapshot().log.map((l) => l.line).join('\n')}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

const connection = (count: number): Promise<void> => until(`connection ${count}`, () => told.length === count);

/** Another client or a command switches the mode; nothing but the runner's own push tells the supervisor. */
async function switchTo(mode: string): Promise<void> {
  supervisor.remote()!.modes.setActive(mode);
  await until(mode, () => supervisor.remote()!.getInfo().activeMode === mode);
}

describe('the mode of a chat whose process is replaced', () => {
  it.each([
    ['restarted', () => supervisor.restart()],
    ['gone', async () => void supervisor.__childForTest()!.kill('SIGKILL')],
  ])('stays when the process is %s, from the first moment the chat is back', async (_how, replace) => {
    await switchTo('plan');

    await replace();
    await connection(2);

    expect(told).toEqual(['default', 'plan']);
    expect(supervisor.remote()!.getInfo().activeMode).toBe('plan');
  });

  /** A goal runs without asking, and its run ended with the process. */
  it('is the one before a goal, never the goal', async () => {
    await switchTo('plan');
    await switchTo('goal');

    await supervisor.restart();
    await connection(2);

    expect(told).toEqual(['default', 'plan']);
  });

  it('is the default one in a new conversation', async () => {
    await switchTo('plan');

    await supervisor.resetSession();
    await connection(2);

    expect(told).toEqual(['default', 'default']);
  });
});

/** A switch nobody used yet is in no log and not in the chat's file. */
it('starts a new conversation on the connection the chat was switched to', async () => {
  await seedSessionMeta('chat-1', tmp, 'desktop');
  await supervisor.remote()!.setActiveProvider('second');
  await until('second', () => supervisor.remote()!.getInfo().activeProvider === 'second');

  await supervisor.resetSession();

  expect((await readSessionMeta('chat-1'))?.provider).toBe('second');
});
