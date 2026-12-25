import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LLMProvider } from '@moxxy/sdk';

// The OpenAI library is about 250 files, and a chat on another provider needs
// none of them. The library here is the real one; the wrapper counts how often
// it is loaded and can hold it back or refuse it, as a slow or damaged disk does.
const library = { loads: 0, gate: null as Promise<void> | null, broken: false };
const openTheLibrary = async (): Promise<unknown> => {
  library.loads += 1;
  await library.gate;
  if (library.broken) throw new Error("Cannot find package 'openai'");
  return vi.importActual('openai');
};

let server: Server;
let baseURL: string;
let requests: string[];

beforeEach(async () => {
  vi.resetModules();
  vi.doMock('openai', openTheLibrary);
  Object.assign(library, { loads: 0, gate: null, broken: false });
  requests = [];
  server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += String(chunk);
    requests.push(body);
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write(`data: ${JSON.stringify({ type: 'response.output_text.delta', delta: 'hello' })}\n\n`);
    res.end(`data: ${JSON.stringify({ type: 'response.completed', response: { status: 'completed', output: [] } })}\n\n`);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No test server');
  baseURL = `http://127.0.0.1:${address.port}/v1`;
});

afterEach(async () => {
  const closed = once(server, 'close');
  server.close();
  server.closeAllConnections();
  await closed;
});

async function pickModel(): Promise<LLMProvider> {
  const { openaiProviderDef } = await import('./index.js');
  return openaiProviderDef.createClient({ apiKey: 'sk-test', baseURL, api: 'responses', maxRetries: 0 }) as LLMProvider;
}

async function send(provider: LLMProvider, text: string, signal?: AbortSignal): Promise<{ text: string; errors: string[] }> {
  const got = { text: '', errors: [] as string[] };
  for await (const event of provider.stream({ model: 'm', messages: [{ role: 'user', content: [{ type: 'text', text }] }], ...(signal ? { signal } : {}) })) {
    if (event.type === 'text_delta') got.text += event.delta;
    if (event.type === 'error') got.errors.push(event.message);
  }
  return got;
}

describe('the OpenAI library is loaded when it is needed', () => {
  it('stays out while the plugin only lists its models', async () => {
    const { openaiProviderDef } = await import('./index.js');

    expect(openaiProviderDef.models.length).toBeGreaterThan(0);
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
    expect(refused.errors).toEqual([expect.stringMatching(/OpenAI connection could not be loaded/)]);
    expect(requests).toEqual([]);

    library.broken = false;
    expect(await send(provider, 'again')).toEqual({ text: 'hello', errors: [] });
    expect(requests).toHaveLength(1);
  });

  it('still refuses to be set up without a key', async () => {
    const { OpenAIProvider } = await import('./provider.js');
    vi.stubEnv('OPENAI_API_KEY', '');
    try {
      expect(() => new OpenAIProvider({ baseURL })).toThrow(/key/i);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
