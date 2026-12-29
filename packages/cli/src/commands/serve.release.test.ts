/** `moxxy serve` ends itself when the desktop app asks and nothing needs it: the real command, session and socket. */
import { mkdir, mkdtemp, realpath, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { askToEnd, connectRemoteSession, platformSocket, type RemoteSession } from '@moxxy/runner';
import { removeDir } from '@moxxy/vitest-preset/fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { parseArgv } from '../argv.js';
import { runServeCommand } from './serve.js';

const CHANNEL_PLUGIN = '@moxxy/plugin-stand-in-channel';
let dir: string;
let desktop: RemoteSession | undefined;
/** Not restored: the command arms a timer that ends a process whose shutdown hangs. */
const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);

beforeEach(async () => {
  dir = await realpath(await mkdtemp(path.join(tmpdir(), 'serve-release-')));
  vi.stubEnv('HOME', dir);
  vi.stubEnv('USERPROFILE', dir);
  vi.stubEnv('MOXXY_HOME', path.join(dir, 'home'));
  vi.stubEnv('MOXXY_NO_KEYCHAIN', '1');
  vi.stubEnv('MOXXY_SESSION_ID', 'chat-1');
  vi.stubEnv('MOXXY_NO_WEB_SURFACE', '1');
  vi.stubEnv('MOXXY_RUNNER_SOCKET', platformSocket(`serve-release-${path.basename(dir)}`, path.join(dir, 'r.sock')));
  vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  exit.mockClear();
});

afterEach(async () => {
  desktop?.close();
  desktop = undefined;
  vi.mocked(process.stdout.write).mockRestore();
  vi.mocked(process.stderr.write).mockRestore();
  vi.unstubAllEnvs();
  await removeDir(dir);
});

async function serve(): Promise<RemoteSession> {
  void runServeCommand(parseArgv(['serve']));
  desktop = await vi.waitFor(() => connectRemoteSession({ role: 'desktop', connectRetries: 1 }), { timeout: 30_000 });
  return desktop;
}

it('ends once nothing needs it, saying so first', async () => {
  // Another chat's process already holds the webhook port.
  await mkdir(path.join(dir, 'home'), { recursive: true });
  await writeFile(
    path.join(dir, 'home', 'webhooks-config.json'),
    JSON.stringify({ version: 1, config: { host: '256.0.0.1', port: 1 } }),
  );
  const session = await serve();
  const gone = new Promise<void>((resolve) => session.onClose(() => resolve()));

  await vi.waitFor(async () => expect(await askToEnd(session)).toEqual({ kind: 'ending' }), { timeout: 10_000 });
  await gone;
  await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(0));
}, 60_000);

it('stays while a channel runs in it', async () => {
  const folder = path.join(dir, 'home', 'plugins', 'node_modules', CHANNEL_PLUGIN);
  await mkdir(folder, { recursive: true });
  await writeFile(
    path.join(folder, 'package.json'),
    JSON.stringify({ name: CHANNEL_PLUGIN, version: '1.0.0', type: 'module', moxxy: { plugin: { entry: './index.js' } } }),
  );
  await writeFile(
    path.join(folder, 'index.js'),
    `const channel = {
      name: 'web',
      permissionResolver: { name: 'none', check: async () => ({ mode: 'deny' }) },
      start: async () => ({ running: new Promise(() => {}), stop: async () => {} }),
    };
    export default { __moxxy: 'plugin', name: ${JSON.stringify(CHANNEL_PLUGIN)}, version: '1.0.0',
      channels: [{ name: 'web', description: 'stand-in', create: () => channel }] };\n`,
  );
  vi.stubEnv('MOXXY_NO_WEB_SURFACE', undefined);

  const answer = await askToEnd(await serve());
  expect(answer).toMatchObject({ kind: 'stays', why: expect.stringContaining('a channel runs here') });
  expect(exit).not.toHaveBeenCalled();
}, 60_000);
