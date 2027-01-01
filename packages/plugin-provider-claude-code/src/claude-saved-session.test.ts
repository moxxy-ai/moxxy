import { chmod, mkdir, mkdtemp, rm, symlink, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { removeDir } from '@moxxy/vitest-preset/fs';
import { claudeSavedSession } from './claude-saved-session.js';

const session = '019a0000-0000-4000-8000-000000000001';
const rightsCount = process.platform !== 'win32' && process.getuid?.() !== 0;
const linksWork = process.platform !== 'win32';
const megabyte = 1024 * 1024;

const user = { type: 'user', isSidechain: false, uuid: 'u1', message: { role: 'user', content: 'hello' } };
const assistant = { type: 'assistant', isSidechain: false, uuid: 'u2', message: { role: 'assistant', content: [] } };
const system = { type: 'system', subtype: 'compact_boundary', isSidechain: false, uuid: 'u3' };
const besideTheMessages = [
  { type: 'session-owner', via: 'login' },
  { type: 'queue-operation', operation: 'enqueue', content: 'hello' },
  { type: 'mode', mode: 'normal' },
  { type: 'file-history-snapshot', messageId: 'm1', snapshot: { trackedFileBackups: {} } },
  { type: 'attachment', isSidechain: false, attachment: { type: 'file', filename: 'notes.txt' } },
  { type: 'api-request', id: 'r1', querySource: 'main' },
  { type: 'user', isSidechain: true, uuid: 's1', message: { role: 'user', content: 'look into it' } },
  { type: 'last-prompt', lastPrompt: 'hello' },
  { type: 'ai-title', aiTitle: 'Greeting' },
];
const lines = (...entries: object[]) => entries.map((entry) => `${JSON.stringify(entry)}\n`).join('');

let config: string;
const projects = () => join(config, 'projects');
const fileIn = (folder: string, id = session) => join(projects(), folder, `${id}.jsonl`);

async function save(folder: string, content: string): Promise<string> {
  await mkdir(join(projects(), folder), { recursive: true });
  await writeFile(fileIn(folder), content);
  return fileIn(folder);
}

/** Takes the rights to a file or folder away while something looks at it. */
async function withRights<T>(path: string, mode: number, look: () => Promise<T>): Promise<T> {
  await chmod(path, mode);
  try {
    return await look();
  } finally {
    await chmod(path, 0o700);
  }
}

beforeEach(async () => {
  config = await mkdtemp(join(tmpdir(), 'claude-'));
});
afterEach(async () => {
  await removeDir(config);
});

describe('a saved session of Claude that is there', () => {
  it.each([
    ['person', user],
    ['agent', assistant],
    ['app', system],
  ])('is found by a message of the %s', async (_, message) => {
    await save('-home-me-app', lines(...besideTheMessages, message));

    expect(await claudeSavedSession(session, config)).toBe('there');
  });

  it.each([
    ['does not say whether it is from a helper', { type: 'user', message: { role: 'user', content: 'hello' } }],
    ['says it in a way that is not known', { ...user, isSidechain: null }],
  ])('is found by a message that %s', async (_, message) => {
    await save('-home-me-app', lines(message));

    expect(await claudeSavedSession(session, config)).toBe('there');
  });

  it('is found in any of the project folders', async () => {
    await mkdir(join(projects(), '-home-me-a'), { recursive: true });
    await save('-home-me-b', '');
    await save('-home-me-c', lines(user));
    await save('-home-me-d', '');

    expect(await claudeSavedSession(session, config)).toBe('there');
  });

  it('is found when its last line was cut in half', async () => {
    await save('-home-me-app', lines(user) + JSON.stringify(assistant).slice(0, 40));

    expect(await claudeSavedSession(session, config)).toBe('there');
  });

  it('is found when its only message has no line end', async () => {
    await save('-home-me-app', lines(...besideTheMessages) + JSON.stringify(user));

    expect(await claudeSavedSession(session, config)).toBe('there');
  });

  it('is found when lines before the message are damaged', async () => {
    await save('-home-me-app', `{"type":"user","mess\n\0\0\0\n\n[1]\nnull\n"user"\n${lines(user)}`);

    expect(await claudeSavedSession(session, config)).toBe('there');
  });

  it('is found when its lines end the Windows way', async () => {
    await save('-home-me-app', lines(...besideTheMessages, user).replaceAll('\n', '\r\n'));

    expect(await claudeSavedSession(session, config)).toBe('there');
  });

  it('is found behind and in lines of many megabytes', async () => {
    const long = 'ż'.repeat(6 * megabyte);
    await save('-home-me-app', lines({ type: 'queue-operation', content: long }, { ...user, message: { content: long } }));

    expect(await claudeSavedSession(session, config)).toBe('there');
  });

  it('is found by its first message, whatever follows', async () => {
    const file = await save('-home-me-app', lines(user));
    await truncate(file, 200 * megabyte);

    expect(await claudeSavedSession(session, config)).toBe('there');
  });

  it.each(['..', 'a..b'])('is found when its id looks odd but is the plain name of a file: %j', async (id) => {
    await mkdir(join(projects(), '-home-me-app'), { recursive: true });
    await writeFile(fileIn('-home-me-app', id), lines(user));

    expect(await claudeSavedSession(id, config)).toBe('there');
  });

  it.runIf(linksWork)('is found in a project folder that is a link', async () => {
    const elsewhere = join(config, 'elsewhere');
    await mkdir(elsewhere);
    await mkdir(projects());
    await writeFile(join(elsewhere, `${session}.jsonl`), lines(user));
    await symlink(elsewhere, join(projects(), '-home-me-app'));

    expect(await claudeSavedSession(session, config)).toBe('there');
  });

  it.runIf(rightsCount)('is found although another folder and another file cannot be read', async () => {
    await mkdir(join(projects(), '-home-me-a'), { recursive: true });
    await chmod(await save('-home-me-b', lines(user)), 0o000);
    await save('-home-me-c', lines(user));

    expect(await withRights(join(projects(), '-home-me-a'), 0o000, () => claudeSavedSession(session, config))).toBe('there');
  });
});

describe('a saved session of Claude that is missing', () => {
  it('has no projects folder', async () => {
    expect(await claudeSavedSession(session, config)).toBe('missing');
  });

  it('has no Claude folder at all', async () => {
    expect(await claudeSavedSession(session, join(config, 'never-used'))).toBe('missing');
  });

  it('is in none of the folders', async () => {
    await mkdir(join(projects(), '-home-me-a'), { recursive: true });
    await mkdir(join(projects(), '-home-me-b'), { recursive: true });
    await writeFile(fileIn('-home-me-b', 'another-session'), lines(user));

    expect(await claudeSavedSession(session, config)).toBe('missing');
  });

  it('is not made up from stray entries', async () => {
    await mkdir(join(projects(), '-home-me-a', session), { recursive: true });
    await writeFile(join(projects(), '.DS_Store'), 'stray');
    await writeFile(join(projects(), `${session}.jsonl`), lines(user));

    expect(await claudeSavedSession(session, config)).toBe('missing');
  });
});

describe('a saved session of Claude that is unusable', () => {
  it.each([
    ['is empty', ''],
    ['has only empty lines', '\n\n\r\n'],
    ['is damaged throughout', `{"type":"user","mess\n\0\0\0\nnot json\n`],
    ['has only half a message', JSON.stringify(user).slice(0, 60)],
    ['has only other kinds of lines', lines(...besideTheMessages)],
  ])('%s', async (_, content) => {
    await save('-home-me-app', content);

    expect(await claudeSavedSession(session, config)).toBe('unusable');
  });

  it('is unusable although other folders have nothing of it', async () => {
    await mkdir(join(projects(), '-home-me-a'), { recursive: true });
    await save('-home-me-b', '');
    await mkdir(join(projects(), '-home-me-c'), { recursive: true });

    expect(await claudeSavedSession(session, config)).toBe('unusable');
  });

  it('is damaged throughout and very large, without filling the memory', async () => {
    const file = await save('-home-me-app', '');
    await truncate(file, 200 * megabyte);
    const before = process.memoryUsage.rss();

    expect(await claudeSavedSession(session, config)).toBe('unusable');
    expect(process.memoryUsage.rss() - before).toBeLessThan(120 * megabyte);
  });

  it.each(['', '../secret', 'a/b', `a${sep}b`, '/etc/passwd'])(
    'has an id that does not name a file in the folder: %j',
    async (id) => {
      await mkdir(join(projects(), '-home-me-app', 'a'), { recursive: true });
      await writeFile(join(projects(), '-home-me-app', '.jsonl'), lines(user));
      await writeFile(join(projects(), 'secret.jsonl'), lines(user));
      await writeFile(join(projects(), '-home-me-app', 'a', 'b.jsonl'), lines(user));

      expect(await claudeSavedSession(id, config)).toBe('unusable');
    },
  );
});

describe('a saved session of Claude that is unclear', () => {
  it.runIf(rightsCount)('has a file that cannot be read', async () => {
    await chmod(await save('-home-me-app', lines(user)), 0o000);

    expect(await claudeSavedSession(session, config)).toBe('unclear');
  });

  it.runIf(rightsCount)('may be in a folder that cannot be read', async () => {
    await save('-home-me-a', '');
    await mkdir(join(projects(), '-home-me-b'), { recursive: true });
    await save('-home-me-c', '');

    expect(await withRights(join(projects(), '-home-me-b'), 0o000, () => claudeSavedSession(session, config))).toBe('unclear');
  });

  it.runIf(rightsCount)('may be in a folder that does not show what it has', async () => {
    await mkdir(join(projects(), '-home-me-a'), { recursive: true });

    expect(await withRights(join(projects(), '-home-me-a'), 0o300, () => claudeSavedSession(session, config))).toBe('unclear');
  });

  it.runIf(rightsCount)('may be in a projects folder that cannot be read', async () => {
    await save('-home-me-app', lines(user));

    expect(await withRights(projects(), 0o000, () => claudeSavedSession(session, config))).toBe('unclear');
  });

  it('has an id that no file can have as its name', async () => {
    await mkdir(join(projects(), '-home-me-app'), { recursive: true });

    expect(await claudeSavedSession('a\0b', config)).toBe('unclear');
  });

  it('has a folder in the place of its file', async () => {
    await mkdir(fileIn('-home-me-app'), { recursive: true });

    expect(await claudeSavedSession(session, config)).toBe('unclear');
  });

  it.runIf(linksWork)('may be where a link leads that has lost its target', async () => {
    await symlink(join(config, 'unplugged'), projects());
    expect(await claudeSavedSession(session, config)).toBe('unclear');

    await rm(projects());
    await mkdir(projects());
    await symlink(join(config, 'unplugged'), join(projects(), '-home-me-app'));
    expect(await claudeSavedSession(session, config)).toBe('unclear');

    await rm(join(projects(), '-home-me-app'));
    await mkdir(join(projects(), '-home-me-app'));
    await symlink(join(config, 'unplugged'), fileIn('-home-me-app'));
    expect(await claudeSavedSession(session, config)).toBe('unclear');
  });

  it.runIf(linksWork)('may be on a disk that is not connected, with the whole Claude folder', async () => {
    const link = join(config, 'link');
    await symlink(join(config, 'unplugged'), link);

    expect(await claudeSavedSession(session, link)).toBe('unclear');
  });

  it('has a line that is too long to judge', async () => {
    const file = await save('-home-me-app', '{"type":"user","message":"');
    await truncate(file, 65 * megabyte);

    expect(await claudeSavedSession(session, config)).toBe('unclear');
  });
});
