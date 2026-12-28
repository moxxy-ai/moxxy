import { mkdtemp } from 'node:fs/promises';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { assertDefined, type AppContext, type ToolContext } from '@moxxy/sdk';
import { removeDir } from '@moxxy/vitest-preset/fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildWebhooksPlugin, WebhookConfigStore, WebhookDeliveryQueue, WebhookStore } from './index.js';
import type { BuildWebhooksPluginOptions, BuiltWebhooksPlugin, WebhookPromptResult } from './index.js';

// The relay is another machine: opening a tunnel is the only thing replaced here.
vi.mock('./tunnel.js', async (original) => ({
  ...(await original<typeof import('./tunnel.js')>()),
  startTunnel: async () => ({ url: 'https://relay.test/webhook', stop: async () => undefined }),
}));

async function freePort(): Promise<number> {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const address = probe.address();
  probe.close();
  if (address === null || typeof address === 'string') throw new Error('no free port');
  return address.port;
}

describe('whether the webhooks need this process', () => {
  let dir: string;
  let port: number;
  let store: WebhookStore;
  let queue: WebhookDeliveryQueue;
  let fired: string[];
  let answer: (result: WebhookPromptResult) => void;
  let built: BuiltWebhooksPlugin[];

  const build = (ownerSessionId: string, over: Partial<BuildWebhooksPluginOptions> = {}) => {
    const webhooks = buildWebhooksPlugin({
      store,
      queue,
      config: new WebhookConfigStore({ file: path.join(dir, 'config.json') }),
      runner: {
        runPrompt: ({ prompt }) => {
          fired.push(prompt);
          return new Promise((resolve) => (answer = resolve));
        },
      },
      inbox: { dir: path.join(dir, 'inbox') },
      listenerOverride: { host: '127.0.0.1', port },
      ownerSessionId,
      drainIntervalMs: 250,
      ...over,
    });
    built.push(webhooks);
    return webhooks;
  };
  const hooksOf = ({ plugin }: BuiltWebhooksPlugin) => {
    assertDefined(plugin.hooks, 'the webhooks have hooks');
    return plugin.hooks;
  };
  const start = async (ownerSessionId: string, over?: Partial<BuildWebhooksPluginOptions>) => {
    const webhooks = build(ownerSessionId, over);
    await hooksOf(webhooks).onInit?.({} as AppContext);
    return webhooks;
  };
  const inUse = (webhooks: BuiltWebhooksPlugin) => {
    const { onIdleCheck } = hooksOf(webhooks);
    assertDefined(onIdleCheck, 'the webhooks say whether they are in use');
    return onIdleCheck({} as AppContext);
  };
  const deliver = async (ownerSessionId: string) => {
    const trigger = await store.create({
      name: 'push',
      prompt: 'p',
      allowedTools: [],
      verification: { type: 'none' },
      filters: { include: [], exclude: [] },
      ownerSessionId,
    });
    await queue.enqueue({
      triggerId: trigger.id,
      triggerName: trigger.name,
      ownerSessionId,
      prompt: 'a delivery',
      deliveryId: 'd1',
    });
  };

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'moxxy-webhook-use-'));
    port = await freePort();
    store = new WebhookStore({ file: path.join(dir, 'webhooks.json') });
    queue = new WebhookDeliveryQueue(path.join(dir, 'queue'));
    fired = [];
    built = [];
  });
  afterEach(async () => {
    await Promise.all(built.map((webhooks) => webhooks.stop()));
    await removeDir(dir);
  });

  it('the process that listens for everybody stays, the others do not have to', async () => {
    const listener = await start('one');
    const other = await start('two');
    await vi.waitFor(() => expect(inUse(other)).toBeUndefined());
    expect(inUse(listener)).toBe('it listens for webhooks');
  });

  it('a process stays while its tunnel is open', async () => {
    await start('one');
    const other = await start('two');
    const open = (other.plugin.tools ?? []).find((tool) => tool.name === 'webhook_tunnel_start');
    assertDefined(open, 'the tunnel tool');
    await open.handler({}, {} as ToolContext);
    expect(inUse(other)).toBe('a webhook tunnel is open');
  });

  it('a process stays while it handles a delivery that was handed to it', async () => {
    await start('one');
    await deliver('two');
    const other = await start('two');
    await vi.waitFor(() => expect(fired).toEqual(['a delivery']));
    expect(inUse(other)).toBe('a webhook is being handled');

    answer({ text: 'ok' });
    await vi.waitFor(() => expect(inUse(other)).toBeUndefined());
    expect(await queue.listOwned('two')).toEqual([]);
  });

  it('a process that ends leaves a delivery in the queue', async () => {
    const ending = new AbortController();
    ending.abort();
    await deliver('two');
    await start('two', { signal: ending.signal });
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(fired).toEqual([]);
    expect(await queue.listOwned('two')).toHaveLength(1);
  });
});
