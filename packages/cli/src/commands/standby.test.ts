import { mkdir, mkdtemp, realpath, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { encodeStandbyAssignment, STANDBY_OUTDATED_EXIT_CODE } from '@moxxy/runner';
import { removeDir } from '@moxxy/vitest-preset/fs';

import { parseArgv } from '../argv.js';
import { runStandbyCommand } from './standby.js';

const argv = parseArgv(['standby']);
const originalEnv = { ...process.env };
const originalCwd = process.cwd();
const originalTitle = process.title;
const originalArgv = [...process.argv];
const PLUGIN = '@moxxy/plugin-one';
const marks = globalThis as { __standbyPluginRan?: boolean };
let dir: string;
let work: string;

beforeEach(async () => {
  dir = await realpath(await mkdtemp(path.join(tmpdir(), 'standby-')));
  work = path.join(dir, 'work');
  await mkdir(work);
  process.argv[1] = path.join(dir, 'bin.js');
  await writeFile(process.argv[1], '// the CLI this process runs\n');
  process.env.MOXXY_HOME = path.join(dir, 'home');
  process.env.MOXXY_SYSTEM_CONFIG = path.join(dir, 'system.yaml');
  marks.__standbyPluginRan = false;
});

afterEach(async () => {
  process.chdir(originalCwd);
  process.env = { ...originalEnv };
  process.title = originalTitle;
  process.argv = [...originalArgv];
  await removeDir(dir);
});

/** A waiting process, and what the chat it became started with. */
function waiting() {
  const input = new PassThrough();
  const served: Array<{ command: string; cwd: string; socket?: string; session?: string }> = [];
  const code = runStandbyCommand(argv, {
    input,
    serve: async (serveArgv) => {
      const { MOXXY_RUNNER_SOCKET: socket, MOXXY_SESSION_ID: session } = process.env;
      served.push({ command: serveArgv.command, cwd: process.cwd(), socket, session });
      return 0;
    },
  });
  const assign = (): void => {
    input.end(encodeStandbyAssignment({ cwd: work, env: { MOXXY_RUNNER_SOCKET: '/tmp/x.sock', MOXXY_SESSION_ID: 'chat-1' } }));
  };
  return { input, served, code, assign };
}

/** The same, once it has run the code of an installed plugin. */
async function waitingWithPlugin(code = '') {
  const folder = path.join(dir, 'home', 'plugins', 'node_modules', PLUGIN);
  await mkdir(folder, { recursive: true });
  await writeFile(
    path.join(folder, 'package.json'),
    JSON.stringify({ name: PLUGIN, version: '1.0.0', type: 'module', moxxy: { plugin: { entry: './index.js' } } }),
  );
  await writeFile(path.join(folder, 'index.js'), `globalThis.__standbyPluginRan = true;\n${code}`);
  const started = waiting();
  await vi.waitFor(() => expect(marks.__standbyPluginRan).toBe(true), { timeout: 10_000 });
  return started;
}

it('becomes the chat it is given, in its folder and under its id', async () => {
  const { served, code, assign } = waiting();
  assign();

  expect(await code).toBe(0);
  expect(served).toEqual([{ command: 'serve', cwd: work, socket: '/tmp/x.sock', session: 'chat-1' }]);
});

it('does not wait for the plugins still loading when a chat arrives', async () => {
  const { served, code, assign } = await waitingWithPlugin('await new Promise(() => undefined);');
  assign();

  expect(await code).toBe(0);
  expect(served).toHaveLength(1);
});

it('steps aside when the folder of the chat switches off a plugin that has run', async () => {
  await writeFile(path.join(work, 'moxxy.config.yaml'), JSON.stringify({ plugins: { packages: { [PLUGIN]: { enabled: false } } } }));
  const { served, code, assign } = await waitingWithPlugin();
  assign();

  expect(await code).toBe(1);
  expect(served).toEqual([]);
});

it('ends without opening a session when the app goes away', async () => {
  const { input, served, code } = waiting();
  input.end();

  expect(await code).toBe(0);
  expect(served).toEqual([]);
});

it('steps aside when the code it loaded is no longer the code on disk', async () => {
  const { served, code, assign } = waiting();
  await writeFile(path.join(dir, 'bin.js'), '// a newer CLI, installed while it waited\n');
  assign();

  expect(await code).toBe(STANDBY_OUTDATED_EXIT_CODE);
  expect(served).toEqual([]);
});
