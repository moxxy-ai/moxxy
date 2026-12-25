import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { removeDir } from '@moxxy/vitest-preset/fs';
import { hasConversations, listSessionMetas, readSessionMeta } from './persistence.js';

// A chat whose metadata file never learned its first message is named from its
// event log. The app asks for the list many times while it starts, so what
// matters here is how often a log is really read: the disk is real, the spy
// only counts, and can make a log fail to open the way one held by another
// program does.
const logsRead: string[] = [];
let locked = false;

const tempDirs: string[] = [];
beforeEach(() => {
  logsRead.length = 0;
  locked = false;
  const open = fs.open;
  vi.spyOn(fs, 'open').mockImplementation(async (file, ...rest) => {
    if (String(file).endsWith('.jsonl')) {
      logsRead.push(path.basename(String(file)));
      if (locked) throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' });
    }
    return open(file, ...rest);
  });
});
afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(tempDirs.splice(0).map((dir) => removeDir(dir)));
});

async function sessionsDir(ids: ReadonlyArray<string>): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'moxxy-log-reads-'));
  tempDirs.push(dir);
  for (const id of ids) {
    await fs.writeFile(
      path.join(dir, `${id}.json`),
      JSON.stringify({
        version: 1,
        id,
        cwd: '/tmp/project',
        startedAt: '2026-12-25T00:00:00.000Z',
        lastActivity: '2026-12-25T00:00:01.000Z',
        eventCount: 0,
        firstPrompt: null,
        provider: null,
        model: null,
      }),
    );
    await fs.writeFile(logOf(dir, id), prompt(id, 0, `question in ${id}`));
  }
  return dir;
}

const logOf = (dir: string, id: string): string => path.join(dir, `${id}.jsonl`);
const prompt = (sessionId: string, seq: number, text: string): string =>
  `${JSON.stringify({ id: `e${seq}`, seq, ts: seq, sessionId, turnId: 't1', source: 'user', type: 'user_prompt', text })}\n`;
const list = async (dir: string): Promise<Record<string, [string | null, number]>> =>
  Object.fromEntries((await listSessionMetas(dir, { hydrateStale: true })).map((m) => [m.id, [m.firstPrompt, m.eventCount]]));
const readNames = (): string[] => [...logsRead].sort();

describe('how often the chat list reads the event logs', () => {
  it('reads each log once for all the lists asked for at the same time', async () => {
    const dir = await sessionsDir(['A', 'B']);

    const lists = await Promise.all([list(dir), list(dir), list(dir)]);

    for (const rows of lists) expect(rows).toEqual({ A: ['question in A', 1], B: ['question in B', 1] });
    expect(readNames()).toEqual(['A.jsonl', 'B.jsonl']);
  });

  it('reads nothing again while the logs stay the same, whoever asks', async () => {
    const dir = await sessionsDir(['A', 'B']);
    await list(dir);
    logsRead.length = 0;

    expect(await list(dir)).toEqual({ A: ['question in A', 1], B: ['question in B', 1] });
    expect(await readSessionMeta('A', dir)).toMatchObject({ firstPrompt: 'question in A', eventCount: 1 });
    expect(readNames()).toEqual([]);
  });

  it('reads again only the log that has grown', async () => {
    const dir = await sessionsDir(['A', 'B']);
    await list(dir);
    logsRead.length = 0;
    await fs.appendFile(logOf(dir, 'B'), prompt('B', 1, 'and another'));

    expect(await list(dir)).toEqual({ A: ['question in A', 1], B: ['question in B', 2] });
    expect(readNames()).toEqual(['B.jsonl']);
  });

  it('does not remember a log it could not open', async () => {
    const dir = await sessionsDir(['A']);
    locked = true;
    expect(await list(dir)).toEqual({ A: [null, 0] });
    locked = false;

    expect(await list(dir)).toEqual({ A: ['question in A', 1] });
  });
});

describe('whether Moxxy was used before', () => {
  const counted = async (dir: string, id: string, eventCount: number): Promise<void> => {
    const file = path.join(dir, `${id}.json`);
    await fs.writeFile(file, JSON.stringify({ ...(JSON.parse(await fs.readFile(file, 'utf8')) as object), eventCount }));
  };

  it('is known from the metadata alone, however long the logs are', async () => {
    const dir = await sessionsDir(['A', 'B', 'C']);
    await counted(dir, 'C', 12);

    expect(await hasConversations(dir)).toBe(true);
    expect(logsRead).toEqual([]);
  });

  it('asks the logs when no metadata counted its messages, and stops at the first one that has any', async () => {
    const dir = await sessionsDir(['A', 'B', 'C']);

    expect(await hasConversations(dir)).toBe(true);
    expect(logsRead).toHaveLength(1);
  });

  it('is no with nothing but empty records, a record whose log is gone, or no folder at all', async () => {
    const dir = await sessionsDir(['empty', 'gone']);
    await fs.writeFile(logOf(dir, 'empty'), '');
    await counted(dir, 'gone', 5);
    await fs.rm(logOf(dir, 'gone'));

    expect(await hasConversations(dir)).toBe(false);
    expect(await hasConversations(path.join(dir, 'missing'))).toBe(false);
  });
});
