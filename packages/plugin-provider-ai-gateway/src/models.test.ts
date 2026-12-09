import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  fallbackModels,
  fetchGatewayCatalog,
  pickReasoningEffort,
  toModelCatalog,
  type GatewayModelEntry,
} from './models.js';

const haiku: GatewayModelEntry = {
  id: 'anthropic/claude-haiku-4.5',
  type: 'language',
  context_window: 200_000,
  max_tokens: 64_000,
  tags: ['explicit-caching', 'file-input', 'reasoning', 'tool-use', 'vision'],
  modalities: { input: ['text', 'image', 'pdf'], output: ['text'] },
  reasoning_options: [{ type: 'toggle' }, { type: 'budget_tokens', min: 1024 }],
};
const opus: GatewayModelEntry = {
  id: 'anthropic/claude-opus-5.5',
  type: 'language',
  context_window: 1_000_000,
  max_tokens: 128_000,
  tags: ['reasoning', 'tool-use', 'vision', 'fast'],
  modalities: { input: ['text', 'image'], output: ['text'] },
  reasoning_options: [{ type: 'effort', values: ['low', 'medium', 'high', 'max'] }],
};
const opusFast: GatewayModelEntry = { ...opus, id: 'anthropic/claude-opus-5.5-fast' };
const opusBatch: GatewayModelEntry = { ...opus, id: 'anthropic/claude-opus-5.5-batch' };
const noTools: GatewayModelEntry = { id: 'acme/chat-only', type: 'language', context_window: 8_000, tags: [] };
const embedding: GatewayModelEntry = { id: 'openai/text-embedding-3', type: 'embedding', context_window: 8_000, tags: [] };
const audio: GatewayModelEntry = {
  id: 'google/gemini-x',
  type: 'language',
  context_window: 1_000_000,
  max_tokens: 64_000,
  tags: ['tool-use', 'file-input'],
  modalities: { input: ['text', 'audio', 'pdf'], output: ['text'] },
};

describe('toModelCatalog', () => {
  it('keeps language models that can call tools, without batch or fast twins', () => {
    const ids = toModelCatalog([haiku, opus, opusFast, opusBatch, noTools, embedding]).map((m) => m.id);
    expect(ids).toEqual(['anthropic/claude-haiku-4.5', 'anthropic/claude-opus-5.5']);
  });

  it('describes each model from the Gateway’s own data', () => {
    const [h, o, g] = toModelCatalog([haiku, opus, opusFast, audio]);
    expect(h).toEqual({
      id: 'anthropic/claude-haiku-4.5',
      contextWindow: 200_000,
      maxOutputTokens: 64_000,
      supportsTools: true,
      supportsStreaming: true,
      supportsImages: true,
      supportsDocuments: true,
      supportsAudio: false,
      supportsReasoning: true,
      supportsFast: false,
    });
    expect(o?.supportsFast).toBe(true);
    expect(o?.supportsDocuments).toBe(false);
    expect(g?.supportsAudio).toBe(true);
    expect(g?.supportsImages).toBe(false);
    expect(g?.supportsReasoning).toBe(false);
  });

  it('ships a usable offline catalog', () => {
    expect(fallbackModels.length).toBeGreaterThan(0);
    for (const model of fallbackModels) {
      expect(model.id).toMatch(/^[a-z0-9-]+\/.+/);
      expect(model.contextWindow).toBeGreaterThan(0);
      expect(model.supportsTools).toBe(true);
    }
  });
});

describe('pickReasoningEffort', () => {
  it('passes the effort through when the model lists no effort values', () => {
    expect(pickReasoningEffort(haiku, 'high')).toBe('high');
  });

  it('uses the effort when the model offers it', () => {
    expect(pickReasoningEffort(opus, 'medium')).toBe('medium');
  });

  it('steps down to the closest effort the model offers', () => {
    const lowHigh: GatewayModelEntry = { ...opus, reasoning_options: [{ type: 'effort', values: ['none', 'low', 'high'] }] };
    expect(pickReasoningEffort(lowHigh, 'medium')).toBe('low');
    expect(pickReasoningEffort(lowHigh, 'xhigh')).toBe('high');
  });

  it('steps up when nothing lower is offered', () => {
    const high: GatewayModelEntry = { ...opus, reasoning_options: [{ type: 'effort', values: ['high', 'max'] }] };
    expect(pickReasoningEffort(high, 'low')).toBe('high');
  });

  it('passes the effort through for a model the catalog does not know', () => {
    expect(pickReasoningEffort(undefined, 'xhigh')).toBe('xhigh');
  });
});

describe('fetchGatewayCatalog', () => {
  let server: Server;
  let baseURL: string;
  let status = 200;
  let requests: Array<{ url?: string; authorization?: string }> = [];

  beforeEach(async () => {
    requests = [];
    status = 200;
    server = createServer((req, res) => {
      requests.push({ url: req.url, authorization: req.headers.authorization });
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(status === 200 ? JSON.stringify({ object: 'list', data: [haiku, embedding, { id: 42 }] }) : '{}');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseURL = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  });
  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('reads the public model list without sending a key and skips malformed entries', async () => {
    const entries = await fetchGatewayCatalog({ baseURL });
    expect(requests).toEqual([{ url: '/v1/models', authorization: undefined }]);
    expect(entries.map((e) => e.id)).toEqual(['anthropic/claude-haiku-4.5', 'openai/text-embedding-3']);
  });

  it('fails clearly when the Gateway answers with an error', async () => {
    status = 503;
    await expect(fetchGatewayCatalog({ baseURL })).rejects.toThrow(/503/);
  });
});
