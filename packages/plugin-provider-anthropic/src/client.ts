import Anthropic, { type ClientOptions } from '@anthropic-ai/sdk';

const ANTHROPIC_HOST = 'api.anthropic.com';

/**
 * The API version Anthropic-compatible servers (z.ai, company gateways) were
 * built for. The SDK now asks for a newer one and moves the key from
 * `X-Api-Key` to `Authorization`; both suit Anthropic itself, but nothing says
 * the others follow, so they keep getting what they always got.
 */
const COMPATIBLE_API_VERSION = '2023-06-01';

export type AnthropicCredential =
  | { readonly apiKey: string | undefined }
  | { readonly oauthToken: string; readonly beta: ReadonlyArray<string> };

/** Whether requests go to a server other than Anthropic's own. */
export function isCompatibleServer(baseURL: string | undefined = process.env.ANTHROPIC_BASE_URL): boolean {
  if (!baseURL) return false;
  try {
    return new URL(baseURL).hostname !== ANTHROPIC_HOST;
  } catch {
    return true;
  }
}

/** The one place a client is built, so every request carries the right headers. */
export function createAnthropicClient(credential: AnthropicCredential, baseURL?: string): Anthropic {
  const compatible = isCompatibleServer(baseURL);
  const headers: Record<string, string | null> = compatible
    ? { 'anthropic-version': COMPATIBLE_API_VERSION }
    : {};
  const options: ClientOptions = { defaultHeaders: headers, ...(baseURL ? { baseURL } : {}) };

  if ('oauthToken' in credential) {
    if (credential.beta.length > 0) headers['anthropic-beta'] = credential.beta.join(',');
    // `apiKey: null` stops the SDK from falling back to ANTHROPIC_API_KEY.
    return new Anthropic({ ...options, apiKey: null, authToken: credential.oauthToken });
  }
  const { apiKey } = credential;
  if (compatible && apiKey) {
    headers['x-api-key'] = apiKey;
    headers['authorization'] = null;
  }
  return new Anthropic({ ...options, apiKey });
}
