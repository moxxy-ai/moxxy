import { definePlugin, defineProvider } from '@moxxy/sdk';
import { createGateway } from 'ai';
import { AiGatewayProvider, type AiGatewayProviderConfig } from './provider.js';
import { fallbackModels } from './models.js';
import { AI_GATEWAY_KEY_NAME, AI_GATEWAY_PROVIDER, AI_GATEWAY_STARTER_MODEL } from './constants.js';
import { toErrorEvent } from './errors.js';

export { AiGatewayProvider, type AiGatewayProviderConfig };
export { fallbackModels, fetchGatewayCatalog, toModelCatalog, type GatewayModelEntry } from './models.js';
export { AI_GATEWAY_KEY_NAME, AI_GATEWAY_PROVIDER } from './constants.js';

function pickConfig(config: Record<string, unknown>): AiGatewayProviderConfig {
  const str = (key: string): string | undefined => (typeof config[key] === 'string' ? (config[key] as string) : undefined);
  const apiKey = str('apiKey');
  const baseURL = str('baseURL');
  const defaultModel = str('defaultModel') ?? str('model');
  return {
    ...(apiKey ? { apiKey } : {}),
    ...(baseURL ? { baseURL } : {}),
    ...(defaultModel ? { defaultModel } : {}),
  };
}

/** A free authenticated call: the Gateway's credit balance. */
async function validateGatewayKey(apiKey: string): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    await createGateway({ apiKey }).getCredits();
    return { ok: true };
  } catch (err) {
    return { ok: false, message: toErrorEvent(err).message };
  }
}

export const aiGatewayProviderDef = defineProvider({
  name: AI_GATEWAY_PROVIDER,
  models: [...fallbackModels],
  starterModel: AI_GATEWAY_STARTER_MODEL,
  auth: {
    kind: 'apiKey',
    envVar: AI_GATEWAY_KEY_NAME,
    hint: 'Vercel AI Gateway API key, from https://vercel.com/dashboard → AI Gateway → API Keys',
  },
  createClient: (config) => new AiGatewayProvider(pickConfig(config)),
  validateKey: validateGatewayKey,
});

export const aiGatewayPlugin = definePlugin({
  name: '@moxxy/plugin-provider-ai-gateway',
  version: '0.0.0',
  providers: [aiGatewayProviderDef],
});

export default aiGatewayPlugin;
