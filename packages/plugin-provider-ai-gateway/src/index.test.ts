import { describe, expect, it } from 'vitest';
import aiGatewayPlugin, { aiGatewayProviderDef } from './index.js';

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
    const client = aiGatewayProviderDef.createClient({ apiKey: 'k', loadCatalog: async () => [] });
    expect(client.name).toBe('ai-gateway');
  });
});
