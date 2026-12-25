/**
 * Which run the terminal is told to welcome. Ink draws on the terminal, the
 * one thing replaced here: what it is given to draw is kept, and the run ends.
 */
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { InteractiveSessionProps } from '@moxxy/plugin-cli';
import { removeDir } from '@moxxy/vitest-preset/fs';
import { runTuiWithBootstrap, type RunTuiOpts } from './run-tui.js';

const drawn = vi.hoisted(() => [] as unknown[]);
vi.mock('ink', async (importOriginal) => ({
  ...(await importOriginal<typeof import('ink')>()),
  render: (element: { readonly props: unknown }) => {
    drawn.push(element.props);
    return { waitUntilExit: async () => undefined };
  },
}));

let home: string;
beforeEach(async () => {
  home = await mkdtemp(path.join(tmpdir(), 'moxxy-welcome-'));
  vi.stubEnv('MOXXY_HOME', home);
  // A run listens for Ctrl+C until its process ends, and this process goes on.
  vi.spyOn(process, 'once').mockReturnThis();
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await removeDir(home);
});

async function start(opts: RunTuiOpts): Promise<Pick<InteractiveSessionProps, 'firstRun' | 'resumed'>> {
  await runTuiWithBootstrap({ command: 'tui', positional: [], flags: { standalone: true } }, opts);
  const { firstRun, resumed } = drawn.at(-1) as InteractiveSessionProps;
  return { firstRun, resumed };
}

/** Nothing was ever said on this computer, the resumed run included: it was left empty. */
it('welcomes the first run on a computer, never a resumed one', async () => {
  expect(await start({})).toEqual({ firstRun: true });
  expect(await start({ resumeSessionId: 'left-empty' })).toEqual({ firstRun: false, resumed: true });
});
