/**
 * An update checks the same few thousand files over and over: before the copy,
 * after it, before the swap and after it. On Windows every read of a file goes
 * through the antivirus, so a file that has not changed is read once.
 */

import { promises as fs } from 'node:fs';
import { basename, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { activateComputerUpdate, computerTreeHash, prepareComputerUpdate, pruneComputerUpdates } from './computer-update.js';
import { providerFixture, removeProviderFixtures } from './provider-update.fixture.js';

let codeReads = 0;
beforeEach(() => {
  codeReads = 0;
  const open = fs.open;
  vi.spyOn(fs, 'open').mockImplementation(async (file, ...rest) => {
    if (basename(String(file)) === 'index.js') codeReads += 1;
    return open(file, ...rest);
  });
});
afterEach(async () => {
  vi.restoreAllMocks();
  await removeProviderFixtures();
});

/** The files of the fixture were written long ago, as an installer's are. */
const aMinuteLater = (): void => {
  const now = Date.now() + 60_000;
  vi.spyOn(Date, 'now').mockReturnValue(now);
};

it('reads the bundled, the staged and the replaced copy once each', async () => {
  const options = await providerFixture();
  aMinuteLater();

  const update = await prepareComputerUpdate(options);
  await activateComputerUpdate(update, update.installedHash, async () => {});
  await pruneComputerUpdates(options.moxxyHome, options.plugin);

  expect(await computerTreeHash(options.target)).toBe(update.stagedHash);
  expect(codeReads).toBe(3);
});

it('reads a changed file again, even when its size and time say nothing', async () => {
  const { target } = await providerFixture();
  aMinuteLater();
  const file = join(target, 'dist/index.js');
  const { atime, mtime } = await fs.stat(file);
  const before = await computerTreeHash(target);
  // The clock of a Linux file system ticks every few milliseconds.
  await sleep(50);

  await fs.writeFile(file, '// OLD locally installed provider');
  await fs.utimes(file, atime, mtime);

  expect(await computerTreeHash(target)).not.toBe(before);
  expect(codeReads).toBe(2);
});

it('reads a file written a moment ago again: a second change could carry the same time', async () => {
  const { target } = await providerFixture();

  await computerTreeHash(target);
  await computerTreeHash(target);

  expect(codeReads).toBe(2);
});
