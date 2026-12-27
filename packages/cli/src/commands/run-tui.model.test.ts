/**
 * Which model the terminal runs on: the one set for the provider its session
 * is really on, unless the person named one. Sessions, the runner and the
 * screen are real. Only the two ends are replaced: the terminal, with a stream
 * that keeps what is drawn and a keyboard the test types on, and the vendors,
 * with two installed providers that answer with the model they were asked for,
 * each only with its own key, which the process holding the session resolves.
 */
import { EventEmitter } from 'node:events';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { stripVTControlCharacters } from 'node:util';
import type { Instance, RenderOptions } from 'ink';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionPersistence } from '@moxxy/core';
import { platformSocket } from '@moxxy/runner';
import { removeDir } from '@moxxy/vitest-preset/fs';
import type { ParsedArgv } from '../argv.js';
import { startOwnSession, type OwnSession } from './own-session.js';
import { runTuiWithBootstrap } from './run-tui.js';

const PROVIDERS = `
const provider = (name, windows) => {
  const models = windows.map((contextWindow, i) => ({ id: name + '-' + (i + 1), contextWindow, supportsTools: true, supportsStreaming: true }));
  const stream = async function* ({ model }) {
    yield { type: 'message_start', model };
    yield { type: 'text_delta', delta: name + ' was asked for ' + model };
    yield { type: 'message_end', stopReason: 'end_turn' };
  };
  const createClient = ({ key }) => {
    if (key !== name || process.env.ACME_REVOKED === name) throw new Error('the key for ' + name + ' is refused');
    return { name, models, stream, countTokens: async () => 0 };
  };
  return { name, models, resolveCredentials: async () => ({ key: name }), createClient };
};
export default { __moxxy: 'plugin', name: '@acme/providers', version: '1.0.0', providers: [provider('alpha', [1e5, 2e5]), provider('beta', [3e5, 4e5])] };
`;

/** A config that chooses the provider and sets its second model, so neither the first one nor another provider's passes for it. */
const chooses = (provider: 'alpha' | 'beta'): string =>
  JSON.stringify({ plugins: { provider: { default: provider, items: { [provider]: { model: `${provider}-2` } } } } });
const ON_ALPHA = { answer: 'alpha was asked for alpha-2', status: 'alpha-2 · ctx 200.0k left' };
const ON_BETA = { answer: 'beta was asked for beta-2', status: 'beta-2 · ctx 400.0k left' };

const originalCwd = process.cwd();
let home: string;
let folder: string;
let runner: OwnSession | null;
let run: Promise<number>;
let app: Instance;
let keyboard: PassThrough;
let screen: string;

vi.mock('ink', async (importOriginal) => {
  const ink = await importOriginal<typeof import('ink')>();
  return { ...ink, render: (view: ReactNode) => (app = ink.render(view, terminal())) };
});

function terminal(): RenderOptions {
  const stdout = Object.assign(new EventEmitter(), {
    columns: 120,
    rows: 40,
    write(chunk: string) {
      const text = stripVTControlCharacters(chunk);
      if (text.trim()) screen = text;
      return true;
    },
  });
  keyboard = Object.assign(new PassThrough(), { isTTY: true, setRawMode: vi.fn(), ref: vi.fn(), unref: vi.fn() });
  return { stdout: stdout as never, stdin: keyboard as never, debug: true, patchConsole: false };
}

// The prompt also sets the modes of the process's own terminal, which is the
// developer's, and the status line takes its width: a wide one shows the tokens left.
vi.spyOn(process.stdout, 'write').mockReturnValue(true);
Object.defineProperty(process.stdout, 'columns', { value: 120, configurable: true });
// A run listens for Ctrl+C until its process ends, and ends it a few seconds
// after it closed at the latest. This process goes on.
vi.spyOn(process, 'once').mockReturnThis();
vi.spyOn(process, 'exit').mockReturnValue(undefined as never);
/** The files of the conversations a test opened. */
const files = vi.spyOn(SessionPersistence.prototype, 'attach');

function open(flags: ParsedArgv['flags']): void {
  screen = '';
  run = runTuiWithBootstrap({ command: 'tui', positional: [], flags });
}

const shown = (text: string): Promise<void> => vi.waitFor(() => expect(screen).toContain(text), { timeout: 30_000 });

/** Types a line and sends it, once the terminal takes one. */
async function enter(line: string): Promise<void> {
  await shown('ask about this workspace');
  keyboard.write(line);
  await shown(line);
  keyboard.write('\r');
}

const answers = (): ReadonlyArray<string> => screen.match(/\w+ was asked for \S+/g) ?? [];

/** Picks the first model of the provider next to the one in use, in the `/model` picker. */
async function pickNextProvider(): Promise<void> {
  await enter('/model');
  await shown('Switch model');
  keyboard.write('\u001b[C');
  await shown('beta-1');
  keyboard.write('\r');
}

/** Sends a message and reads the answer to it, and the status line by then. */
async function say(message: string): Promise<{ answer?: string; status?: string }> {
  const before = answers().length;
  await enter(message);
  await vi.waitFor(() => expect(answers()).toHaveLength(before + 1), { timeout: 30_000 });
  return { answer: answers().at(-1), status: /\S+ · ctx \S+ left/.exec(screen)?.[0] };
}

beforeEach(async () => {
  runner = null;
  home = await mkdtemp(path.join(tmpdir(), 'moxxy-tui-model-'));
  folder = path.join(home, 'project');
  const plugin = path.join(home, 'plugins', 'node_modules', '@acme', 'providers');
  await mkdir(folder);
  await mkdir(plugin, { recursive: true });
  await writeFile(
    path.join(plugin, 'package.json'),
    JSON.stringify({ name: '@acme/providers', version: '1.0.0', type: 'module', moxxy: { plugin: { entry: './index.js' } } }),
  );
  await writeFile(path.join(plugin, 'index.js'), PROVIDERS);
  await writeFile(path.join(home, 'config.yaml'), chooses('alpha'));
  await writeFile(path.join(home, 'other.yaml'), chooses('beta'));
  process.chdir(folder);
  vi.stubEnv('MOXXY_HOME', home);
  vi.stubEnv('MOXXY_SYSTEM_CONFIG', path.join(home, 'system.yaml'));
  vi.stubEnv('MOXXY_RUNNER_SOCKET', platformSocket(path.basename(home), path.join(home, 'r.sock')));
  vi.stubEnv('MOXXY_NO_WEB_SURFACE', '1');
});

afterEach(async () => {
  app.unmount();
  await run;
  if (runner) {
    await runner.runnerServer?.close();
    await runner.result.session.close();
  }
  // A closed conversation is written once more a moment later, which would bring its folder back.
  for (const conversation of files.mock.contexts as SessionPersistence[]) {
    await conversation.settleWrites();
    await conversation.flush();
  }
  files.mockClear();
  process.chdir(originalCwd);
  vi.unstubAllEnvs();
  await removeDir(home);
});

// Each test starts whole sessions, which takes seconds on a slow machine.
describe('the model the terminal runs on', { timeout: 60_000 }, () => {
  it('is the one set for the provider this folder chooses', async () => {
    await writeFile(path.join(folder, 'moxxy.config.yaml'), chooses('beta'));
    open({ standalone: true });

    expect(await say('hello')).toEqual(ON_BETA);
  });

  it('is the one set for the provider of the config file it is started with', async () => {
    open({ standalone: true, config: path.join(home, 'other.yaml') });

    expect(await say('hello')).toEqual(ON_BETA);
  });

  it('is the one set for the provider of the runner it joins', async () => {
    runner = await startOwnSession({ cwd: folder, configPath: path.join(home, 'other.yaml') }, { standalone: false });
    open({});

    expect(await say('hello')).toEqual(ON_BETA);
  });

  it('follows the provider chosen before a new conversation', async () => {
    open({ standalone: true });
    expect(await say('hello')).toEqual(ON_ALPHA);

    await writeFile(path.join(home, 'config.yaml'), chooses('beta'));
    await enter('/new');
    await shown('started a new run');

    expect(await say('hello again')).toEqual(ON_BETA);
  });

  it('is the one picked with /model, on its own provider, also when the terminal joined a runner', async () => {
    runner = await startOwnSession({ cwd: folder }, { standalone: false });
    open({});
    expect(await say('hello')).toEqual(ON_ALPHA);

    await pickNextProvider();
    await shown('switched to beta:beta-1');

    expect(runner.result.session.providers.getActiveName()).toBe('beta');
    expect((await say('hello again')).answer).toBe('beta was asked for beta-1');
  });

  it('stays as it was when the runner cannot switch, and the terminal says why', async () => {
    runner = await startOwnSession({ cwd: folder }, { standalone: false });
    open({});
    expect(await say('hello')).toEqual(ON_ALPHA);

    vi.stubEnv('ACME_REVOKED', 'beta');
    await pickNextProvider();
    await shown('failed to switch: the key for beta is refused');

    expect(await say('hello again')).toEqual(ON_ALPHA);
  });

  it('is the one the person named', async () => {
    open({ standalone: true, model: 'alpha-1' });

    expect(await say('hello')).toEqual({ answer: 'alpha was asked for alpha-1', status: 'alpha-1 · ctx 100.0k left' });
  });
});
