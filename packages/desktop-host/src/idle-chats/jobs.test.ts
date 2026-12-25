/** Which chats a schedule or a webhook needs, read from the files the real stores write. */
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ScheduleStore } from '@moxxy/plugin-scheduler';
import { WebhookStore } from '@moxxy/plugin-webhooks';
import { removeDir } from '@moxxy/vitest-preset/fs';
import { chatsWithJobs } from './jobs';

let home: string;

beforeEach(() => {
  home = mkdtempSync(path.join(os.tmpdir(), 'jobs-'));
  vi.stubEnv('MOXXY_HOME', home);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await removeDir(home);
});

const schedule = (name: string, more: { ownerSessionId?: string; enabled?: boolean } = {}) =>
  new ScheduleStore().create({ name, prompt: 'p', cron: '0 8 * * *', ...more });

const webhook = (name: string, more: { ownerSessionId?: string; enabled?: boolean } = {}) =>
  new WebhookStore().create({
    name,
    prompt: 'p',
    allowedTools: [],
    verification: { type: 'none' },
    filters: { include: [], exclude: [] },
    ...more,
  });

it('names the owner of every schedule and webhook that is on', async () => {
  await schedule('mine', { ownerSessionId: 'has-a-schedule' });
  await schedule('off', { ownerSessionId: 'schedule-switched-off', enabled: false });
  await schedule('anyones');
  await webhook('mine', { ownerSessionId: 'has-a-webhook' });
  await webhook('off', { ownerSessionId: 'webhook-switched-off', enabled: false });
  await webhook('anyones');

  expect(await chatsWithJobs()).toEqual(new Set(['has-a-schedule', 'has-a-webhook']));
});

it('names nobody where there never was a schedule or a webhook', async () => {
  expect(await chatsWithJobs()).toEqual(new Set());
});

describe.each(['schedules.json', 'webhooks.json'])('says that it cannot tell when %s', (name) => {
  it('is damaged, and leaves it alone', async () => {
    const damaged = path.join(home, name);
    writeFileSync(damaged, '{"version":1,');

    await expect(chatsWithJobs()).rejects.toThrow();
    expect(readFileSync(damaged, 'utf8')).toBe('{"version":1,');
  });

  it('cannot be read', async () => {
    mkdirSync(path.join(home, name));
    await expect(chatsWithJobs()).rejects.toThrow();
  });
});
