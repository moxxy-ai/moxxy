import { chmod, mkdir, mkdtemp, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { removeDir } from '@moxxy/vitest-preset/fs';
import { nothingStandsUnderName } from './folder-link.js';

const rightsCount = process.platform !== 'win32' && process.getuid?.() !== 0;
const linksWork = process.platform !== 'win32';

let home: string;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'folder-link-'));
});
afterEach(async () => {
  await removeDir(home);
});

describe('a folder that cannot be found', () => {
  it('is not there when the folder above has nothing under its name', async () => {
    await mkdir(join(home, 'another'));

    expect(await nothingStandsUnderName(join(home, 'chats'))).toBe(true);
  });

  it('is not there when the folders above are not there either', async () => {
    expect(await nothingStandsUnderName(join(home, 'never', 'used', 'chats'))).toBe(true);
  });

  it.runIf(linksWork)('may be there when a link has lost its target', async () => {
    await symlink(join(home, 'unplugged'), join(home, 'chats'));

    expect(await nothingStandsUnderName(join(home, 'chats'))).toBe(false);
  });

  it.runIf(linksWork)('may be there when the link has other letters, which is the same name on many computers', async () => {
    await symlink(join(home, 'unplugged'), join(home, 'Chats'));

    expect(await nothingStandsUnderName(join(home, 'chats'))).toBe(false);
  });

  it.runIf(linksWork)('may be there when a link further up has lost its target', async () => {
    await symlink(join(home, 'unplugged'), join(home, 'link'));

    expect(await nothingStandsUnderName(join(home, 'link', 'agent', 'chats'))).toBe(false);
  });

  it.runIf(rightsCount)('may be there when the folder above does not show what it has', async () => {
    await chmod(home, 0o300);
    const answer = await nothingStandsUnderName(join(home, 'chats')).finally(() => chmod(home, 0o700));

    expect(answer).toBe(false);
  });

  it('is there when it was made in the meantime', async () => {
    await mkdir(join(home, 'chats'));

    expect(await nothingStandsUnderName(join(home, 'chats'))).toBe(false);
  });
});
