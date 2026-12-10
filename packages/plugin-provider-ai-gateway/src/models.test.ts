import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { AiGatewayProvider } from './provider.js';
import {
  fetchGatewayCatalog,
  pickReasoningEffort,
  reasoningSetting,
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
  it('includes chat models with or without tools and groups fast twins with the main model', () => {
    const models = toModelCatalog([haiku, opus, opusFast, opusBatch, noTools, embedding]);
    expect(models.map((m) => m.id)).toEqual([haiku.id, opus.id, noTools.id]);
    expect(models[2]?.supportsTools).toBe(false);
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
      reasoningCanDisable: true,
      supportsFast: false,
    });
    expect(o?.supportsFast).toBe(true);
    expect(o?.supportsDocuments).toBe(false);
    expect(o?.reasoningCanDisable).toBe(false);
    expect(g?.supportsAudio).toBe(true);
    expect(g?.supportsImages).toBe(false);
    expect(g?.supportsReasoning).toBe(false);
    expect(g?.reasoningCanDisable).toBeUndefined();
  });

  it('uses explicit reasoning options even when the Gateway omits the reasoning tag', () => {
    const entry = { ...haiku, tags: ['tool-use'] };
    expect(toModelCatalog([entry])[0]).toMatchObject({ supportsReasoning: true, reasoningCanDisable: true });
    expect(reasoningSetting(entry, false)).toBe('none');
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

describe('reasoningSetting: Moxxy’s reasoning switch reaches every Gateway model', () => {
  const toggleable: GatewayModelEntry = { ...haiku };
  const offViaEffort: GatewayModelEntry = {
    ...opus,
    reasoning_options: [{ type: 'effort', values: ['none', 'low', 'high'] }],
  };
  const alwaysThinks: GatewayModelEntry = opus;
  const noReasoning: GatewayModelEntry = audio;

  it('turns reasoning off when Moxxy has it off and the model can stop thinking', () => {
    expect(reasoningSetting(toggleable, undefined)).toBe('none');
    expect(reasoningSetting(offViaEffort, false)).toBe('none');
  });

  it('sends nothing for a model that cannot stop thinking, or does not think', () => {
    expect(reasoningSetting(alwaysThinks, undefined)).toBeUndefined();
    expect(reasoningSetting(noReasoning, undefined)).toBeUndefined();
    expect(reasoningSetting(undefined, undefined)).toBeUndefined();
  });

  it('asks for the model’s own depth when reasoning is on without a level', () => {
    expect(reasoningSetting(toggleable, true)).toBe('provider-default');
    expect(reasoningSetting(toggleable, {})).toBe('provider-default');
  });

  it('sends the chosen level, moved to one the model offers', () => {
    expect(reasoningSetting(offViaEffort, { effort: 'medium' })).toBe('low');
    expect(reasoningSetting(alwaysThinks, { effort: 'xhigh' })).toBe('high');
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

  it('uses the configured Gateway endpoint for model metadata', async () => {
    const provider = new AiGatewayProvider({ apiKey: 'fixture-key', baseURL });

    await provider.loadModels();

    expect(requests).toEqual([{ url: '/v1/models', authorization: undefined }]);
    expect(provider.models).toEqual([expect.objectContaining({ id: haiku.id, contextWindow: 200_000 })]);
  });

  it('fails clearly when the Gateway answers with an error', async () => {
    status = 503;
    await expect(fetchGatewayCatalog({ baseURL })).rejects.toThrow(/503/);
  });
});
