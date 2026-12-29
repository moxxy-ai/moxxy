import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:net';
import { once } from 'node:events';
import os from 'node:os';
import path from 'node:path';
import { WebhookDeliveryQueue } from '@moxxy/plugin-webhooks';
import { removeDirSync } from '@moxxy/vitest-preset/fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setupSessionWithConfig } from '../setup.js';

let home: string;
let otherChat: Server;

beforeEach(async () => {
  home = mkdtempSync(path.join(os.tmpdir(), 'moxxy-in-use-'));
  vi.stubEnv('HOME', home);
  vi.stubEnv('USERPROFILE', home);
  vi.stubEnv('MOXXY_HOME', path.join(home, '.moxxy'));
  vi.stubEnv('MOXXY_SESSION_ID', 'this-chat');
  // Another chat's process already listens for webhooks, as in every chat but the first.
  otherChat = createServer().listen(0, '127.0.0.1');
  await once(otherChat, 'listening');
  const address = otherChat.address();
  if (address === null || typeof address === 'string') throw new Error('no port');
  mkdirSync(path.join(home, '.moxxy'), { recursive: true });
  writeFileSync(
    path.join(home, '.moxxy', 'webhooks-config.json'),
    JSON.stringify({ version: 1, config: { host: '127.0.0.1', port: address.port } }),
  );
});
afterEach(() => {
  otherChat.close();
  vi.unstubAllEnvs();
  removeDirSync(home);
});

const boot = () =>
  setupSessionWithConfig({
    cwd: home,
    skipUserConfig: true,
    disableKeytar: true,
    skipKeyPrompt: true,
    tolerateNoProvider: true,
  });

it('nothing Moxxy starts for every chat keeps a chat in use', async () => {
  const { session } = await boot();
  try {
    await vi.waitFor(() => expect(session.inUse()).toEqual([]));
  } finally {
    await session.close();
  }
}, 60_000);

it('a process that agreed to end leaves schedules and webhooks to the next one', async () => {
  const { session, scheduler, webhooks } = await boot();
  const queue = new WebhookDeliveryQueue();
  try {
    session.abort('released');

    const schedule = await scheduler.store.create({ name: 'due', prompt: 'p', runAt: Date.now() - 1000 });
    expect(await scheduler.poller.tickOnce()).toBe(0);
    expect(await scheduler.store.get(schedule.id)).toMatchObject({ enabled: true });

    const trigger = await webhooks.store.create({
      name: 'push',
      prompt: 'p',
      allowedTools: [],
      verification: { type: 'none' },
      filters: { include: [], exclude: [] },
      ownerSessionId: 'this-chat',
    });
    await queue.enqueue({
      triggerId: trigger.id,
      triggerName: trigger.name,
      ownerSessionId: 'this-chat',
      prompt: 'a delivery',
      deliveryId: 'd1',
    });
    // Longer than the queue is looked through.
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    expect(await queue.listOwned('this-chat')).toHaveLength(1);
  } finally {
    await session.close();
  }
}, 60_000);
