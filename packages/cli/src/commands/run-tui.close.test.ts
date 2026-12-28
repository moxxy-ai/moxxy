/**
 * What happens once the terminal's screen has closed. Ink draws on the
 * terminal, the one thing replaced here: the test starts the conversation as
 * the screen would, and closes the screen.
 */
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { InteractiveSessionProps } from '@moxxy/plugin-cli';
import { Session } from '@moxxy/core';
import { removeDir } from '@moxxy/vitest-preset/fs';
import { runTuiWithBootstrap } from './run-tui.js';

const screen = vi.hoisted(() => ({ props: undefined as unknown, close: () => {} }));
vi.mock('ink', async (importOriginal) => ({
  ...(await importOriginal<typeof import('ink')>()),
  render: (element: { readonly props: unknown }) => {
    screen.props = element.props;
    const closed = new Promise<void>((resolve) => (screen.close = resolve));
    return { waitUntilExit: () => closed };
  },
}));

/** A conversation starts only on a provider that works. */
const PROVIDER = `
const provider = { name: 'stand-in', models: [{ id: 'one', contextWindow: 1e5 }], createClient: () => ({ name: 'stand-in', models: provider.models }) };
export default { __moxxy: 'plugin', name: '@acme/stand-in', version: '1.0.0', providers: [{ ...provider, resolveCredentials: async () => ({}) }] };
`;

let home: string;
beforeEach(async () => {
  home = await mkdtemp(path.join(tmpdir(), 'moxxy-close-'));
  const plugin = path.join(home, 'plugins', 'node_modules', '@acme', 'stand-in');
  await mkdir(plugin, { recursive: true });
  await writeFile(path.join(plugin, 'package.json'), JSON.stringify({ name: '@acme/stand-in', version: '1.0.0', type: 'module', moxxy: { plugin: { entry: './index.js' } } }));
  await writeFile(path.join(plugin, 'index.js'), PROVIDER);
  await writeFile(path.join(home, 'config.yaml'), JSON.stringify({ plugins: { provider: { default: 'stand-in' } } }));
  vi.stubEnv('MOXXY_HOME', home);
  vi.stubEnv('MOXXY_SYSTEM_CONFIG', path.join(home, 'system.yaml'));
  vi.stubEnv('MOXXY_NO_WEB_SURFACE', '1');
  // A run listens for Ctrl+C until its process ends, and this process goes on.
  vi.spyOn(process, 'once').mockReturnThis();
});
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await removeDir(home);
});

const run = () => runTuiWithBootstrap({ command: 'tui', positional: [], flags: { standalone: true } }, {});
const boot = () => (screen.props as Required<Pick<InteractiveSessionProps, 'bootstrap'>>).bootstrap(() => {});

it('leaves within seconds when the conversation does not close', async () => {
  const leave = vi.spyOn(process, 'exit').mockReturnValue(undefined as never);
  const ended = run();
  await vi.waitFor(() => expect(screen.props).toBeDefined());
  const session = await boot();
  let letGo = () => {};
  const close = vi.spyOn(Session.prototype, 'close').mockReturnValue(new Promise((resolve) => (letGo = resolve)));

  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  screen.close();
  await vi.waitFor(() => expect(close).toHaveBeenCalled());
  expect(leave).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(4_000);

  expect(leave).toHaveBeenCalledWith(0);
  letGo();
  expect(await ended).toBe(0);
  close.mockRestore();
  await session.close();
});
