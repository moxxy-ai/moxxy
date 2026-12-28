import type Anthropic from '@anthropic-ai/sdk';
import type { ClientOptions } from '@anthropic-ai/sdk';
import { loadOnce, MoxxyError } from '@moxxy/sdk';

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

/**
 * The official client, loaded when it is first needed: it is about 190 files,
 * and a chat on another provider uses none of them. Node keeps it once it is
 * in; a load that failed is tried again by the next call.
 */
async function loadAnthropic(): Promise<typeof import('@anthropic-ai/sdk')> {
  try {
    return await import('@anthropic-ai/sdk');
  } catch (cause) {
    throw new MoxxyError({
      code: 'PLUGIN_LOAD_FAILED',
      message: 'The Anthropic connection could not be loaded.',
      hint: 'Send the message again. If that does not help, restart Moxxy or install it again.',
      context: { provider: 'anthropic' },
      cause,
    });
  }
}

/**
 * One client for as long as its credential lasts, built once the library is
 * in. The library starts loading here, when a model is picked, so it is
 * usually ready by the first message; one sent sooner waits for the same load.
 */
export function anthropicConnection(credential: AnthropicCredential, baseURL?: string): () => Promise<Anthropic> {
  const connect = loadOnce(() => createAnthropicClient(credential, baseURL));
  // Nobody is waiting yet: the message that needs it reports a failure.
  connect().catch(() => undefined);
  return connect;
}

/** The one place a client is built, so every request carries the right headers. */
export async function createAnthropicClient(credential: AnthropicCredential, baseURL?: string): Promise<Anthropic> {
  const { default: Client } = await loadAnthropic();
  const compatible = isCompatibleServer(baseURL);
  const headers: Record<string, string | null> = compatible
    ? { 'anthropic-version': COMPATIBLE_API_VERSION }
    : {};
  const options: ClientOptions = { defaultHeaders: headers, ...(baseURL ? { baseURL } : {}) };

  if ('oauthToken' in credential) {
    if (credential.beta.length > 0) headers['anthropic-beta'] = credential.beta.join(',');
    // `apiKey: null` stops the SDK from falling back to ANTHROPIC_API_KEY.
    return new Client({ ...options, apiKey: null, authToken: credential.oauthToken });
  }
  const { apiKey } = credential;
  if (compatible && apiKey) {
    headers['x-api-key'] = apiKey;
    headers['authorization'] = null;
  }
  return new Client({ ...options, apiKey });
}
