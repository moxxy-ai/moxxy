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

it('reads a changed file again, even when only its change time gives it away', async () => {
  const { target } = await providerFixture();
  const file = join(target, 'dist/index.js');
  // Every file system can hold a whole second, so setting it twice gives the very same time.
  const time = new Date('2026-01-01T00:00:00Z');
  await fs.utimes(file, time, time);
  const { dev, ino, size, mtimeNs } = await fs.lstat(file, { bigint: true });
  aMinuteLater();
  const before = await computerTreeHash(target);
  // The clock of a file system ticks every few milliseconds, on Windows every 16.
  await sleep(50);

  await fs.writeFile(file, '// OLD locally installed provider');
  await fs.utimes(file, time, time);

  expect(await fs.lstat(file, { bigint: true })).toMatchObject({ dev, ino, size, mtimeNs });
  expect(await computerTreeHash(target)).not.toBe(before);
  expect(codeReads).toBe(2);
});

it('reads a file written a moment ago again: a second change could carry the same time', async () => {
  const { target } = await providerFixture();

  await computerTreeHash(target);
  await computerTreeHash(target);

  expect(codeReads).toBe(2);
});

it('refuses a package over the size limit, also when every file in it was read before', async () => {
  const { target } = await providerFixture();
  const file = join(target, 'dist/index.js');
  await fs.truncate(file, 32_000_000);
  // Links to one file of 32 MB: sixteen are exactly the limit, and take no more of the disk.
  const packageOf = async (files: number): Promise<string> => {
    const root = join(target, '..', `package-of-${files}`);
    for (let index = 0; index < files; index++) {
      await fs.mkdir(join(root, `${index}`), { recursive: true });
      await fs.link(file, join(root, `${index}`, 'index.js'));
    }
    return root;
  };
  const atTheLimit = await packageOf(16);
  const overTheLimit = await packageOf(17);
  aMinuteLater();
  await computerTreeHash(target);

  await expect(computerTreeHash(atTheLimit)).resolves.toBeTypeOf('string');
  await expect(computerTreeHash(overTheLimit)).rejects.toThrow('exceeds update limits');
  expect(codeReads).toBe(1);
});
