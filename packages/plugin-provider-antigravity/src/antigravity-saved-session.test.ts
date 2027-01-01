import { chmod, mkdir, mkdtemp, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { removeDir } from '@moxxy/vitest-preset/fs';
import { antigravitySavedSession } from './antigravity-saved-session.js';

const session = 'd1bfea2a-9296-41ab-a5fe-52b16c8c4bc3';
const file = `/home/me/gemini/antigravity-cli/conversations/${session}.db`;
const opening = `load trajectory ID: open backend ${file}`;
const notFound = { code: -32002, message: `Session not found: ${session}` };
const rightsCount = process.platform !== 'win32' && process.getuid?.() !== 0;
const linksWork = process.platform !== 'win32';

let home: string;
let chats: string;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'antigravity-'));
  chats = join(home, 'chats');
  await mkdir(chats);
});
afterEach(async () => {
  await removeDir(home);
});

describe('when Antigravity does not find the saved session', () => {
  it('is missing when its file is not in the folder', async () => {
    await writeFile(join(chats, 'another-session.db'), '');
    await writeFile(join(chats, `${session}.txt`), '');

    expect(await antigravitySavedSession(notFound, session, chats)).toBe('missing');
  });

  it('is missing when there is no folder', async () => {
    expect(await antigravitySavedSession(notFound, session, join(home, 'never-used'))).toBe('missing');
  });

  it('is missing when the id was never one of Antigravity', async () => {
    const error = { code: -32002, message: 'Session not found: nonsense' };

    expect(await antigravitySavedSession(error, 'nonsense', chats)).toBe('missing');
  });

  it('is unclear when its file is there', async () => {
    await writeFile(join(chats, `${session}.db`), '');

    expect(await antigravitySavedSession(notFound, session, chats)).toBe('unclear');
  });

  it('is unclear when its file is there in other letters, which is the same file on many computers', async () => {
    await writeFile(join(chats, `${session.toUpperCase()}.db`), '');

    expect(await antigravitySavedSession(notFound, session, chats)).toBe('unclear');
  });

  it.runIf(rightsCount)('is unclear when the folder cannot be read', async () => {
    await chmod(chats, 0o000);
    const verdict = await antigravitySavedSession(notFound, session, chats).finally(() => chmod(chats, 0o700));

    expect(verdict).toBe('unclear');
  });

  it('is unclear when a file is in the place of the folder', async () => {
    const file = join(home, 'file');
    await writeFile(file, '');

    expect(await antigravitySavedSession(notFound, session, file)).toBe('unclear');
  });

  it.runIf(linksWork)('is unclear when the folder is a link that has lost its target', async () => {
    const link = join(home, 'link');
    await symlink(join(home, 'unplugged'), link);

    expect(await antigravitySavedSession(notFound, session, link)).toBe('unclear');
  });

  it.runIf(linksWork)('is unclear when the folder is on a disk that is not connected', async () => {
    const link = join(home, 'link');
    await symlink(join(home, 'unplugged'), link);

    expect(await antigravitySavedSession(notFound, session, join(link, 'chats'))).toBe('unclear');
  });

  it.each(['..', 'a..b'])('is missing when the id looks odd but could be the plain name of a file: %j', async (id) => {
    expect(await antigravitySavedSession(notFound, id, chats)).toBe('missing');
  });

  it.each(['', '../outside', 'a/b', `a${sep}b`])('is unclear when the id does not name a file in the folder: %j', async (id) => {
    expect(await antigravitySavedSession(notFound, id, chats)).toBe('unclear');
  });
});

describe('when Antigravity cannot use the saved session', () => {
  it.each([
    ['damaged', `${opening}: file is not a database`],
    ['empty', `${opening}: trajectory db is not initialized`],
    ['cut off', `${opening}: database disk image is malformed`],
  ])('is unusable when its file is %s', async (_, message) => {
    await writeFile(join(chats, `${session}.db`), '');

    expect(await antigravitySavedSession({ code: -32603, message, data: null }, session, chats)).toBe('unusable');
  });
});

describe('when Antigravity says anything else', () => {
  it.each([
    ['it may not read the file', { code: -32603, message: `${opening}: unable to open database file: permission denied`, data: null }],
    ['the file is locked', { code: -32603, message: 'database is locked' }],
    ['the words for damage are not the end', { code: -32603, message: `${opening}: file is not a database: permission denied` }],
    ['the words for damage come with another code', { code: -32600, message: `${opening}: file is not a database` }],
    ['the words for missing come with another code', { code: -32603, message: `Session not found: ${session}` }],
    ['there is no code', new Error(`Session not found: ${session}`)],
    ['the message is not text', { code: -32603, message: ['file is not a database'] }],
    ['the connection is lost', new Error('connection closed')],
    ['only text was thrown', 'file is not a database'],
    ['nothing was thrown', undefined],
  ])('is unclear when %s', async (_, error) => {
    expect(await antigravitySavedSession(error, session, chats)).toBe('unclear');
  });
});
