import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LLMProvider } from '@moxxy/sdk';

// The Anthropic library is about 190 files, and a chat on another provider
// needs none of them. The library here is the real one; the wrapper counts how
// often it is loaded and can hold it back or refuse it, as a slow or damaged
// disk does.
const library = { loads: 0, gate: null as Promise<void> | null, broken: false };
const openTheLibrary = async (): Promise<unknown> => {
  library.loads += 1;
  await library.gate;
  if (library.broken) throw new Error("Cannot find package '@anthropic-ai/sdk'");
  return vi.importActual('@anthropic-ai/sdk');
};

const ANSWER = [
  { type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', content: [], usage: { input_tokens: 1, output_tokens: 0 } } },
  { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
  { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'hello' } },
  { type: 'content_block_stop', index: 0 },
  { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 1 } },
  { type: 'message_stop' },
].map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join('');

let server: Server;
let baseURL: string;
let requests: string[];

beforeEach(async () => {
  vi.resetModules();
  vi.doMock('@anthropic-ai/sdk', openTheLibrary);
  Object.assign(library, { loads: 0, gate: null, broken: false });
  requests = [];
  server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += String(chunk);
    requests.push(body);
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.end(ANSWER);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No test server');
  baseURL = `http://127.0.0.1:${address.port}`;
});

afterEach(async () => {
  const closed = once(server, 'close');
  server.close();
  server.closeAllConnections();
  await closed;
});

async function pickModel(): Promise<LLMProvider> {
  const { anthropicProviderDef } = await import('./index.js');
  return anthropicProviderDef.createClient({ apiKey: 'sk-test', baseURL }) as LLMProvider;
}

async function send(provider: LLMProvider, text: string, signal?: AbortSignal): Promise<{ text: string; errors: string[] }> {
  const got = { text: '', errors: [] as string[] };
  for await (const event of provider.stream({ model: 'm', messages: [{ role: 'user', content: [{ type: 'text', text }] }], ...(signal ? { signal } : {}) })) {
    if (event.type === 'text_delta') got.text += event.delta;
    if (event.type === 'error') got.errors.push(event.message);
  }
  return got;
}

describe('the Anthropic library is loaded when it is needed', () => {
  it('stays out while the plugin only lists its models', async () => {
    const { anthropicProviderDef } = await import('./index.js');

    expect(anthropicProviderDef.models.length).toBeGreaterThan(0);
    expect(library.loads).toBe(0);
  });

  it('starts loading as soon as a model is picked, before any message', async () => {
    await pickModel();

    await vi.waitFor(() => expect(library.loads).toBe(1));
    expect(requests).toEqual([]);
  });

  it('holds a message sent at once until the library is in, and sends it once', async () => {
    let open = (): void => {};
    library.gate = new Promise((resolve) => { open = resolve; });
    const provider = await pickModel();
    const answer = send(provider, 'first question');
    await vi.waitFor(() => expect(library.loads).toBe(1));
    expect(requests).toEqual([]);

    open();

    expect(await answer).toEqual({ text: 'hello', errors: [] });
    expect(requests).toHaveLength(1);
    expect(requests[0]).toContain('first question');
  });

  it('never sends a message stopped while the library was loading', async () => {
    let open = (): void => {};
    library.gate = new Promise((resolve) => { open = resolve; });
    const provider = await pickModel();
    const stop = new AbortController();
    const answer = send(provider, 'first question', stop.signal);
    await vi.waitFor(() => expect(library.loads).toBe(1));

    stop.abort();
    open();

    expect(await answer).toEqual({ text: '', errors: ['aborted'] });
    expect(requests).toEqual([]);
  });

  it('says what is wrong when it cannot be loaded, and the next message tries again', async () => {
    library.broken = true;
    const provider = await pickModel();

    const refused = await send(provider, 'first question');
    expect(refused.text).toBe('');
    expect(refused.errors).toEqual([expect.stringMatching(/Anthropic connection could not be loaded/)]);
    expect(requests).toEqual([]);

    library.broken = false;
    expect(await send(provider, 'again')).toEqual({ text: 'hello', errors: [] });
    expect(requests).toHaveLength(1);
  });
});
