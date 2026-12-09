import { describe, expect, it } from 'vitest';
import aiGatewayPlugin, { aiGatewayProviderDef } from './index.js';

describe('@moxxy/plugin-provider-ai-gateway', () => {
  it('registers the ai-gateway provider with the Gateway key name', () => {
    expect(aiGatewayPlugin.providers).toContain(aiGatewayProviderDef);
    expect(aiGatewayProviderDef.name).toBe('ai-gateway');
    expect(aiGatewayProviderDef.auth).toMatchObject({ kind: 'apiKey', envVar: 'AI_GATEWAY_API_KEY' });
    expect(aiGatewayProviderDef.models.length).toBeGreaterThan(0);
  });

  it('builds a client from the resolved key', () => {
    const client = aiGatewayProviderDef.createClient({ apiKey: 'k' });
    expect(client.name).toBe('ai-gateway');
  });
});
