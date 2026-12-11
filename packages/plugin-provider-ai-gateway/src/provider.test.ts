/**
 * The provider runs the real AI SDK `streamText`; only the model behind it is
 * replaced, with the AI SDK's own `MockLanguageModelV4` (`ai/test`). That model
 * stands in for the Vercel AI Gateway, the external HTTP service — everything
 * between it and Moxxy's events is the production path.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { APICallError, simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { z } from 'zod/v3';
import type { LanguageModelV4StreamPart } from '@ai-sdk/provider';
import { defineTool, type ProviderEvent, type ProviderRequest } from '@moxxy/sdk';
import { AiGatewayProvider } from './provider.js';
import type { GatewayModelEntry } from './models.js';

const MODEL = 'anthropic/claude-haiku-4.5';

const usage = (input: number, output: number, cacheRead = 0, cacheWrite = 0) => ({
  inputTokens: { total: input, noCache: input - cacheRead - cacheWrite, cacheRead, cacheWrite },
  outputTokens: { total: output, text: output, reasoning: 0 },
});

function finish(unified: 'stop' | 'tool-calls' | 'length', u = usage(10, 5)): LanguageModelV4StreamPart {
  return { type: 'finish', finishReason: { unified, raw: unified }, usage: u };
}

function modelStreaming(parts: LanguageModelV4StreamPart[]): MockLanguageModelV4 {
  return new MockLanguageModelV4({
    provider: 'gateway',
    modelId: MODEL,
    doStream: async () => ({ stream: simulateReadableStream({ chunks: [{ type: 'stream-start', warnings: [] }, ...parts] }) }),
  });
}

function providerFor(model: MockLanguageModelV4, catalog?: GatewayModelEntry[]) {
  const used: string[] = [];
  const provider = new AiGatewayProvider({
    apiKey: 'test-key',
    languageModel: (id) => {
      used.push(id);
      return model;
    },
    loadCatalog: async () => catalog ?? [],
  });
  return { provider, used };
}

async function collect(stream: AsyncIterable<ProviderEvent>): Promise<ProviderEvent[]> {
  const out: ProviderEvent[] = [];
  for await (const e of stream) out.push(e);
  return out;
}

const userAsk: ProviderRequest = { model: MODEL, messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }] };

const readFile = defineTool({
  name: 'read_file',
  description: 'Read a file.',
  inputSchema: z.object({ path: z.string().describe('Where the file is') }),
  handler: () => 'never run by the provider',
});

describe('AiGatewayProvider.stream: text', () => {
  it('streams text and ends the turn with usage split into cached and uncached tokens', async () => {
    const { provider } = providerFor(
      modelStreaming([
        { type: 'text-start', id: 't' },
        { type: 'text-delta', id: 't', delta: 'Hel' },
        { type: 'text-delta', id: 't', delta: 'lo' },
        { type: 'text-end', id: 't' },
        finish('stop', usage(100, 7, 60, 20)),
      ]),
    );
    const events = await collect(provider.stream(userAsk));
    expect(events).toEqual([
      { type: 'message_start', model: MODEL },
      { type: 'text_delta', delta: 'Hel' },
      { type: 'text_delta', delta: 'lo' },
      {
        type: 'message_end',
        stopReason: 'end_turn',
        usage: { inputTokens: 20, outputTokens: 7, cacheReadTokens: 60, cacheCreationTokens: 20 },
      },
    ]);
  });

  it('reports a cut-off answer as max_tokens', async () => {
    const { provider } = providerFor(modelStreaming([{ type: 'text-start', id: 't' }, { type: 'text-delta', id: 't', delta: 'x' }, finish('length')]));
    const events = await collect(provider.stream(userAsk));
    expect(events.at(-1)).toMatchObject({ type: 'message_end', stopReason: 'max_tokens' });
  });
});

describe('AiGatewayProvider.stream: tools stay with the harness', () => {
  it('streams a tool call and stops after one model step without running the tool', async () => {
    const model = modelStreaming([
      { type: 'tool-input-start', id: 'call_1', toolName: 'read_file' },
      { type: 'tool-input-delta', id: 'call_1', delta: '{"path":' },
      { type: 'tool-input-delta', id: 'call_1', delta: '"a.txt"}' },
      { type: 'tool-input-end', id: 'call_1' },
      { type: 'tool-call', toolCallId: 'call_1', toolName: 'read_file', input: '{"path":"a.txt"}' },
      finish('tool-calls'),
    ]);
    const { provider } = providerFor(model);
    const events = await collect(provider.stream({ ...userAsk, tools: [readFile] }));
    expect(events.filter((e) => e.type.startsWith('tool_use'))).toEqual([
      { type: 'tool_use_start', id: 'call_1', name: 'read_file' },
      { type: 'tool_use_delta', id: 'call_1', partialInput: '{"path":' },
      { type: 'tool_use_delta', id: 'call_1', partialInput: '"a.txt"}' },
      { type: 'tool_use_end', id: 'call_1', input: { path: 'a.txt' } },
    ]);
    expect(events.at(-1)).toMatchObject({ type: 'message_end', stopReason: 'tool_use' });
    expect(model.doStreamCalls).toHaveLength(1);
  });

  it('opens a tool call the model sent whole, without streamed input', async () => {
    const { provider } = providerFor(
      modelStreaming([
        { type: 'tool-call', toolCallId: 'c2', toolName: 'read_file', input: '{"path":"b"}' },
        finish('tool-calls'),
      ]),
    );
    const events = await collect(provider.stream({ ...userAsk, tools: [readFile] }));
    expect(events.filter((e) => e.type.startsWith('tool_use'))).toEqual([
      { type: 'tool_use_start', id: 'c2', name: 'read_file' },
      { type: 'tool_use_end', id: 'c2', input: { path: 'b' } },
    ]);
  });

  it('hands over a call whose input does not fit the schema, for the harness to answer', async () => {
    const { provider } = providerFor(
      modelStreaming([
        { type: 'tool-call', toolCallId: 'c3', toolName: 'read_file', input: '{"file":1}' },
        finish('tool-calls'),
      ]),
    );
    const events = await collect(provider.stream({ ...userAsk, tools: [readFile] }));
    expect(events).toContainEqual({ type: 'tool_use_end', id: 'c3', input: { file: 1 } });
    expect(events.some((e) => e.type === 'error')).toBe(false);
  });

  it('sends the tools as JSON schemas with their field descriptions', async () => {
    const model = modelStreaming([finish('stop')]);
    const { provider } = providerFor(model);
    await collect(provider.stream({ ...userAsk, tools: [readFile] }));
    const call = model.doStreamCalls[0]!;
    expect(call.tools).toEqual([
      expect.objectContaining({
        type: 'function',
        name: 'read_file',
        description: 'Read a file.',
        inputSchema: expect.objectContaining({
          type: 'object',
          properties: { path: expect.objectContaining({ type: 'string', description: 'Where the file is' }) },
        }),
      }),
    ]);
  });
});

describe('AiGatewayProvider.stream: request settings', () => {
  it('passes output limit, temperature, reasoning effort and the abort signal', async () => {
    const model = modelStreaming([finish('stop')]);
    const { provider } = providerFor(model);
    const controller = new AbortController();
    await collect(
      provider.stream({
        ...userAsk,
        maxTokens: 512,
        temperature: 0.2,
        reasoning: { effort: 'high' },
        signal: controller.signal,
      }),
    );
    const call = model.doStreamCalls[0]!;
    expect(call.maxOutputTokens).toBe(512);
    expect(call.temperature).toBe(0.2);
    expect(call.reasoning).toBe('high');
    expect(call.abortSignal).toBeDefined();
  });

  it('marks the tools for caching on Anthropic models when the cache strategy asks', async () => {
    const model = modelStreaming([finish('stop')]);
    const { provider } = providerFor(model);
    await collect(provider.stream({ ...userAsk, tools: [readFile], cacheHints: [{ target: 'tools' }] }));
    expect(model.doStreamCalls[0]!.tools?.at(-1)).toMatchObject({
      providerOptions: { anthropic: { cacheControl: { type: 'ephemeral' } } },
    });
  });

  it('runs the fast twin of a model when fast mode is on and the Gateway has one', async () => {
    const entry: GatewayModelEntry = { id: MODEL, type: 'language', context_window: 1000, tags: ['tool-use', 'fast'] };
    const { provider, used } = providerFor(modelStreaming([finish('stop')]), [entry, { ...entry, id: `${MODEL}-fast` }]);
    await collect(provider.stream({ ...userAsk, fast: true }));
    expect(used).toEqual([`${MODEL}-fast`]);
  });

  it('keeps the chosen model when it has no fast twin', async () => {
    const { provider, used } = providerFor(modelStreaming([finish('stop')]), []);
    await collect(provider.stream({ ...userAsk, fast: true }));
    expect(used).toEqual([MODEL]);
  });
});

describe('AiGatewayProvider.stream: media the model cannot read', () => {
  const imageAsk: ProviderRequest = {
    model: MODEL,
    messages: [{ role: 'user', content: [{ type: 'text', text: 'see' }, { type: 'image', mediaType: 'image/png', data: 'aW1n' }] }],
  };
  const sentParts = (model: MockLanguageModelV4) =>
    JSON.stringify(model.doStreamCalls[0]!.prompt);

  it('sends a note instead of an image to a model whose Gateway entry reads text only', async () => {
    const model = modelStreaming([finish('stop')]);
    const { provider } = providerFor(model, [
      { id: MODEL, type: 'language', context_window: 128_000, tags: ['tool-use'], modalities: { input: ['text'], output: ['text'] } },
    ]);
    await collect(provider.stream(imageAsk));
    expect(sentParts(model)).toContain('An image was left out');
    expect(sentParts(model)).not.toContain('aW1n');
  });

  it('sends the image to a vision model, and to one the catalog does not know', async () => {
    for (const catalog of [
      [{ id: MODEL, type: 'language', context_window: 128_000, tags: ['tool-use', 'vision'], modalities: { input: ['text', 'image'], output: ['text'] } }],
      [],
    ] as GatewayModelEntry[][]) {
      const model = modelStreaming([finish('stop')]);
      const { provider } = providerFor(model, catalog);
      await collect(provider.stream(imageAsk));
      expect(sentParts(model)).not.toContain('left out');
    }
  });
});

describe('AiGatewayProvider.stream: the reasoning switch', () => {
  const thinker: GatewayModelEntry = {
    id: MODEL,
    type: 'language',
    context_window: 200_000,
    tags: ['tool-use', 'reasoning'],
    reasoning_options: [{ type: 'toggle' }],
  };

  it('turns the model’s thinking off while Moxxy has reasoning off', async () => {
    const model = modelStreaming([finish('stop')]);
    const { provider } = providerFor(model, [thinker]);
    await collect(provider.stream(userAsk));
    expect(model.doStreamCalls[0]!.reasoning).toBe('none');
  });

  it('lets the model think at its own depth when reasoning is on without a level', async () => {
    const model = modelStreaming([finish('stop')]);
    const { provider } = providerFor(model, [thinker]);
    await collect(provider.stream({ ...userAsk, reasoning: true }));
    expect(model.doStreamCalls[0]!.reasoning).toBe('provider-default');
  });
});

describe('AiGatewayProvider.stream: reasoning', () => {
  it('streams reasoning and keeps each part’s metadata for the next call', async () => {
    const { provider } = providerFor(
      modelStreaming([
        { type: 'reasoning-start', id: 'r1' },
        { type: 'reasoning-delta', id: 'r1', delta: 'Let me ' },
        { type: 'reasoning-delta', id: 'r1', delta: 'think.' },
        { type: 'reasoning-end', id: 'r1', providerMetadata: { anthropic: { signature: 'sig-1' } } },
        { type: 'text-start', id: 't' },
        { type: 'text-delta', id: 't', delta: 'Answer' },
        finish('stop'),
      ]),
    );
    const events = await collect(provider.stream(userAsk));
    expect(events.filter((e) => e.type.startsWith('reasoning'))).toEqual([
      { type: 'reasoning_delta', delta: 'Let me ' },
      { type: 'reasoning_delta', delta: 'think.' },
      {
        type: 'reasoning_signature',
        replayItem: {
          provider: 'ai-gateway',
          item: { text: 'Let me think.', providerOptions: { anthropic: { signature: 'sig-1' } } },
        },
      },
    ]);
  });
});

describe('AiGatewayProvider.stream: errors', () => {
  const failing = (error: unknown) => {
    const model = new MockLanguageModelV4({
      provider: 'gateway',
      modelId: MODEL,
      doStream: async () => {
        throw error;
      },
    });
    return { model, ...providerFor(model) };
  };

  it('tries once and reports a rate limit as worth retrying (the harness retries)', async () => {
    const { model, provider } = failing(
      new APICallError({ message: 'Too many requests', url: 'https://gw', requestBodyValues: {}, statusCode: 429, isRetryable: true }),
    );
    const events = await collect(provider.stream(userAsk));
    expect(events.at(-1)).toMatchObject({ type: 'error', retryable: true });
    expect(model.doStreamCalls).toHaveLength(1);
  });

  it('says plainly when the key is refused, and does not retry', async () => {
    const { provider } = failing(
      new APICallError({ message: 'Invalid API key.', url: 'https://gw', requestBodyValues: {}, statusCode: 401, isRetryable: false }),
    );
    const events = await collect(provider.stream(userAsk));
    const last = events.at(-1);
    expect(last).toMatchObject({ type: 'error', retryable: false });
    expect(last?.type === 'error' && last.message).toMatch(/AI Gateway.*key/i);
    expect(last?.type === 'error' && last.message).not.toMatch(/\.\./);
  });

  it('names the key problem in its own words, not the AI SDK’s guesses about how Moxxy signs in', async () => {
    const { provider } = failing(
      new APICallError({
        message: 'No authentication provided.\n\nOption 3 - OIDC token: run npx vercel link',
        url: 'https://gw',
        requestBodyValues: {},
        statusCode: 401,
        isRetryable: false,
      }),
    );
    const events = await collect(provider.stream(userAsk));
    expect(events.at(-1)).toEqual({
      type: 'error',
      message:
        'AI Gateway refused the key (401). Check AI_GATEWAY_API_KEY in the vault; keys are made in the Vercel dashboard under AI Gateway → API Keys.',
      retryable: false,
    });
  });

  it('keeps Vercel’s reason for a 403: the key was accepted, the account was not', async () => {
    const { provider } = failing(
      new APICallError({
        message: 'AI Gateway requires a valid credit card on file to service requests.',
        url: 'https://gw',
        requestBodyValues: {},
        statusCode: 403,
        isRetryable: false,
      }),
    );
    const events = await collect(provider.stream(userAsk));
    expect(events.at(-1)).toEqual({
      type: 'error',
      message:
        'AI Gateway refused the request (403): AI Gateway requires a valid credit card on file to service requests. ' +
        'Check the account in the Vercel dashboard under AI Gateway.',
      retryable: false,
    });
  });

  describe('console', () => {
    afterEach(() => vi.restoreAllMocks());

    it('leaves reporting to Moxxy: the AI SDK prints nothing of its own', async () => {
      const printed = vi.spyOn(console, 'error');
      const { provider } = providerFor(
        modelStreaming([
          { type: 'text-start', id: 't' },
          { type: 'text-delta', id: 't', delta: 'par' },
          { type: 'error', error: new Error('upstream overloaded') },
        ]),
      );
      await collect(provider.stream(userAsk));
      expect(printed).not.toHaveBeenCalled();
    });
  });

  it('keeps a context overflow message recognisable for compaction', async () => {
    const { provider } = failing(
      new APICallError({
        message: 'prompt is too long: 250000 tokens > 200000 maximum',
        url: 'https://gw',
        requestBodyValues: {},
        statusCode: 400,
        isRetryable: false,
      }),
    );
    const events = await collect(provider.stream(userAsk));
    expect(events.at(-1)).toMatchObject({ type: 'error', message: expect.stringMatching(/prompt is too long/) });
  });

  it('reports an error the model streams mid-answer', async () => {
    const { provider } = providerFor(
      modelStreaming([
        { type: 'text-start', id: 't' },
        { type: 'text-delta', id: 't', delta: 'par' },
        { type: 'error', error: new Error('upstream overloaded') },
      ]),
    );
    const events = await collect(provider.stream(userAsk));
    expect(events.at(-1)).toMatchObject({ type: 'error', message: expect.stringMatching(/overloaded/), retryable: true });
    expect(events.some((e) => e.type === 'message_end')).toBe(false);
  });

  it('ends with the aborted event when the person stops the turn', async () => {
    const controller = new AbortController();
    const model = new MockLanguageModelV4({
      provider: 'gateway',
      modelId: MODEL,
      doStream: async ({ abortSignal }) => ({
        stream: new ReadableStream<LanguageModelV4StreamPart>({
          start(c) {
            c.enqueue({ type: 'stream-start', warnings: [] });
            c.enqueue({ type: 'text-start', id: 't' });
            c.enqueue({ type: 'text-delta', id: 't', delta: 'partial' });
            abortSignal?.addEventListener('abort', () => c.error(abortSignal.reason));
          },
        }),
      }),
    });
    const { provider } = providerFor(model);
    const events: ProviderEvent[] = [];
    for await (const e of provider.stream({ ...userAsk, signal: controller.signal })) {
      events.push(e);
      if (e.type === 'text_delta') controller.abort();
    }
    expect(events.at(-1)).toEqual({ type: 'error', message: 'aborted', retryable: false });
  });
});

describe('AiGatewayProvider', () => {
  it('refuses to start without a key, so the AI SDK never falls back to other credentials', () => {
    expect(() => new AiGatewayProvider({})).toThrow(/AI_GATEWAY_API_KEY/);
    expect(() => new AiGatewayProvider({ apiKey: '  ' })).toThrow(/AI_GATEWAY_API_KEY/);
  });

  it('does not estimate tokens: real usage comes from the Gateway with each answer', async () => {
    const { provider } = providerFor(modelStreaming([]));
    await expect(provider.countTokens({ model: MODEL, messages: userAsk.messages })).resolves.toBe(0);
  });

  it('has no models until it has read them from the Gateway', async () => {
    const entry: GatewayModelEntry = { id: 'acme/new-model', type: 'language', context_window: 64_000, max_tokens: 8_000, tags: ['tool-use'] };
    let reads = 0;
    const provider = new AiGatewayProvider({
      apiKey: 'k',
      languageModel: () => modelStreaming([]),
      loadCatalog: async () => {
        reads += 1;
        return [entry];
      },
    });
    expect(provider.models).toEqual([]);
    await provider.prepareModel('acme/new-model');
    expect(provider.models).toEqual([expect.objectContaining({ id: 'acme/new-model', contextWindow: 64_000, maxOutputTokens: 8_000 })]);
    expect(reads).toBe(1);
  });

  it('starts reading the list as soon as it is connected, before any turn', async () => {
    let reads = 0;
    new AiGatewayProvider({
      apiKey: 'k',
      languageModel: () => modelStreaming([]),
      loadCatalog: async () => {
        reads += 1;
        return [];
      },
    });
    await Promise.resolve();
    expect(reads).toBe(1);
  });

  it('lets a turn with no model chosen wait for the list, and reads again after a failed read', async () => {
    const lists: Array<() => Promise<GatewayModelEntry[]>> = [
      async () => {
        throw new Error('offline');
      },
      async () => [{ id: 'acme/listed', type: 'language', context_window: 1_000, tags: ['tool-use'] }],
    ];
    const provider = new AiGatewayProvider({
      apiKey: 'k',
      languageModel: () => modelStreaming([]),
      loadCatalog: () => (lists.shift() ?? (async () => []))(),
    });
    await provider.loadModels();
    expect(provider.models.map((m) => m.id)).toEqual(['acme/listed']);
  });

  it('reads the list again for a model released after the last read', async () => {
    const lists: GatewayModelEntry[][] = [[], [{ id: 'acme/brand-new', type: 'language', context_window: 1_000, tags: ['tool-use'] }]];
    const provider = new AiGatewayProvider({
      apiKey: 'k',
      languageModel: () => modelStreaming([]),
      loadCatalog: async () => lists.shift() ?? [],
    });
    await provider.prepareModel('acme/brand-new');
    expect(provider.models.map((m) => m.id)).toEqual(['acme/brand-new']);
  });

  it('still runs the chosen model when the Gateway list cannot be read', async () => {
    const model = modelStreaming([{ type: 'text-start', id: 't' }, { type: 'text-delta', id: 't', delta: 'ok' }, finish('stop')]);
    const provider = new AiGatewayProvider({
      apiKey: 'k',
      languageModel: () => model,
      loadCatalog: async () => {
        throw new Error('offline');
      },
    });
    await expect(provider.prepareModel(MODEL)).resolves.toBeUndefined();
    expect(provider.models).toEqual([]);
    const events = await collect(provider.stream(userAsk));
    expect(events.at(-1)).toMatchObject({ type: 'message_end', stopReason: 'end_turn' });
  });
});
