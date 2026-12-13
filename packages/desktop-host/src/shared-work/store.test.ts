import { mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { SharedWork } from '@moxxy/desktop-ipc-contract';
import { removeDirSync } from '@moxxy/vitest-preset/fs';
import { SharedWorkStore } from './store';

const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach(removeDirSync));

function tempFile(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'shared-work-'));
  dirs.push(dir);
  return path.join(dir, 'desktop', 'shared-work.json');
}

const work: SharedWork = {
  id: 'w1',
  deskId: 'd1',
  lead: { chatId: 'lead', chatName: 'Lead' },
  title: 'Release',
  status: 'running',
  steps: [],
  contexts: [],
  reported: false,
  createdAt: 1,
  updatedAt: 1,
};

describe('SharedWorkStore', () => {
  it('reads back the works it saved', async () => {
    const file = tempFile();
    await new SharedWorkStore(file).save([work]);
    expect(await new SharedWorkStore(file).load()).toEqual([work]);
  });

  it('starts empty when nothing was saved, or the file is not readable', async () => {
    const file = tempFile();
    expect(await new SharedWorkStore(file).load()).toEqual([]);
    await new SharedWorkStore(file).save([]);
    writeFileSync(file, '{not json');
    expect(await new SharedWorkStore(file).load()).toEqual([]);
  });

  it('skips entries that are not works', async () => {
    const file = tempFile();
    await new SharedWorkStore(file).save([work]);
    writeFileSync(file, JSON.stringify({ version: 1, works: [work, { id: 3 }, null] }));
    expect(await new SharedWorkStore(file).load()).toEqual([work]);
  });
});
