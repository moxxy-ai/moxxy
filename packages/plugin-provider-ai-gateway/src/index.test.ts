import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import aiGatewayPlugin, { aiGatewayProviderDef } from './index.js';

// The Gateway's public model list is the external boundary: `fetch` answers for
// it, so no test reaches the network.
const gatewayList = {
  data: [
    { id: 'anthropic/claude-haiku-5.5', type: 'language', context_window: 200_000, max_tokens: 64_000, tags: ['tool-use', 'reasoning'] },
    { id: 'openai/text-embedding-3', type: 'embedding' },
  ],
};
let requested: string[];

beforeEach(() => {
  requested = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    requested.push(String(input));
    return new Response(JSON.stringify(gatewayList), { status: 200, headers: { 'content-type': 'application/json' } });
  });
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('@moxxy/plugin-provider-ai-gateway', () => {
  it('registers the ai-gateway provider with the Gateway key name', () => {
    expect(aiGatewayPlugin.providers).toContain(aiGatewayProviderDef);
    expect(aiGatewayProviderDef.name).toBe('ai-gateway');
    expect(aiGatewayProviderDef.auth).toMatchObject({ kind: 'apiKey', envVar: 'AI_GATEWAY_API_KEY' });
    // No built-in list: the models come from the Gateway once it is connected.
    expect(aiGatewayProviderDef.models).toEqual([]);
    expect(aiGatewayProviderDef.supportsLiveModelDiscovery).toBe(true);
    expect(aiGatewayProviderDef.starterModel).toBeUndefined();
  });

  it('builds a client from the resolved key', () => {
    const client = aiGatewayProviderDef.createClient({ apiKey: 'k' });
    expect(client.name).toBe('ai-gateway');
  });

  it('reads the Gateway model list without a client, for the pickers of every surface', async () => {
    const models = await aiGatewayProviderDef.discoverModels!();
    expect(requested).toEqual(['https://ai-gateway.vercel.sh/v1/models']);
    expect(models).toEqual([
      expect.objectContaining({ id: 'anthropic/claude-haiku-5.5', contextWindow: 200_000, supportsReasoning: true }),
    ]);
  });
});
