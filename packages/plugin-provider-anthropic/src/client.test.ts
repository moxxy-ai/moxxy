import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProviderEvent } from '@moxxy/sdk';
import { AnthropicProvider } from './provider.js';
import { validateKey } from './validate.js';

/**
 * What goes over the wire, through the real SDK: only `fetch` is replaced. A
 * fake SDK client cannot catch a new SDK moving the key to another header or
 * asking for another API version.
 */
interface SentRequest {
  readonly url: string;
  readonly headers: Headers;
  readonly body: Record<string, unknown>;
}

const STREAM = [
  { type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', content: [], usage: { input_tokens: 1, output_tokens: 0 } } },
  { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
  { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'pong' } },
  { type: 'content_block_stop', index: 0 },
  { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 1 } },
  { type: 'message_stop' },
]
  .map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
  .join('');

let sent: SentRequest[];

beforeEach(() => {
  sent = [];
  for (const name of ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL', 'ANTHROPIC_PROFILE']) {
    vi.stubEnv(name, undefined);
  }
  vi.stubGlobal('fetch', async (url: string | URL, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    sent.push({ url: String(url), headers: new Headers(init.headers), body });
    return body['stream'] === true
      ? new Response(STREAM, { headers: { 'content-type': 'text/event-stream' } })
      : Response.json({ id: 'm', type: 'message', role: 'assistant', content: [], usage: {} });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function ask(provider: AnthropicProvider): Promise<SentRequest> {
  const events: ProviderEvent[] = [];
  for await (const event of provider.stream({
    model: 'claude-haiku-4-5',
    messages: [{ role: 'user', content: [{ type: 'text', text: 'ping' }] }],
    temperature: 0.2,
  })) {
    events.push(event);
  }
  expect(events).toContainEqual({ type: 'text_delta', delta: 'pong' });
  const request = sent.at(-1);
  if (!request) throw new Error('nothing was sent');
  return request;
}

describe('requests to Anthropic', () => {
  it('uses the current API version and leaves out the temperature it rejects', async () => {
    const { url, headers, body } = await ask(new AnthropicProvider({ apiKey: 'sk-test' }));

    expect(new URL(url).origin).toBe('https://api.anthropic.com');
    expect(headers.get('anthropic-version')).toBe('2026-10-21');
    expect(headers.get('authorization')).toBe('Bearer sk-test');
    expect(headers.has('x-api-key')).toBe(false);
    expect(body).not.toHaveProperty('temperature');
  });

  it('treats its own address written out in the config the same way', async () => {
    const { headers, body } = await ask(
      new AnthropicProvider({ apiKey: 'sk-test', baseURL: 'https://api.anthropic.com/' }),
    );

    expect(headers.get('anthropic-version')).toBe('2026-10-21');
    expect(body).not.toHaveProperty('temperature');
  });

  it('sends a subscription token alone, never beside a key from the environment', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-from-env');
    const { headers } = await ask(new AnthropicProvider({ oauthToken: 'tok', oauthBeta: ['oauth-2025-04-20'] }));

    expect(headers.get('authorization')).toBe('Bearer tok');
    expect(headers.has('x-api-key')).toBe(false);
    expect(headers.get('anthropic-beta')).toContain('oauth-2025-04-20');
  });
});

describe('requests to an Anthropic-compatible server', () => {
  it.each([
    ['the config', () => new AnthropicProvider({ apiKey: 'plan-key', baseURL: 'https://api.z.ai/api/anthropic' })],
    [
      'ANTHROPIC_BASE_URL',
      () => {
        vi.stubEnv('ANTHROPIC_BASE_URL', 'https://api.z.ai/api/anthropic');
        return new AnthropicProvider({ apiKey: 'plan-key' });
      },
    ],
  ])('keeps the key header, API version and temperature it was built for (address from %s)', async (_from, make) => {
    const { url, headers, body } = await ask(make());

    expect(url).toMatch(/^https:\/\/api\.z\.ai\/api\/anthropic\//);
    expect(headers.get('anthropic-version')).toBe('2023-06-01');
    expect(headers.get('x-api-key')).toBe('plan-key');
    expect(headers.has('authorization')).toBe(false);
    expect(body['temperature']).toBe(0.2);
  });

  it('checks a key through a gateway the same way', async () => {
    vi.stubEnv('ANTHROPIC_BASE_URL', 'https://gateway.internal');

    expect(await validateKey('gateway-key')).toEqual({ ok: true });
    expect(sent[0]?.headers.get('x-api-key')).toBe('gateway-key');
    expect(sent[0]?.headers.has('authorization')).toBe(false);
  });
});
