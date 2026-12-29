import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => vi.unstubAllGlobals());

// `undici` is about 110 files, and only a page fetched by web_fetch needs it.
it('loads the network library with the first page fetched, not with the plugin', async () => {
  let loads = 0;
  vi.doMock('undici', async () => {
    loads += 1;
    return vi.importActual('undici');
  });
  const { webFetchTool } = await import('./index.js');
  const { setWebFetchDnsResolver } = await import('./web-fetch.js');
  expect(loads).toBe(0);

  const sent: Array<{ dispatcher?: unknown }> = [];
  vi.stubGlobal('fetch', async (_url: string, init: { dispatcher?: unknown }) => {
    sent.push(init);
    return new Response('hello', { headers: { 'content-type': 'text/plain' } });
  });
  setWebFetchDnsResolver(async () => ['93.184.216.34']);
  try {
    await webFetchTool.handler(
      { url: 'https://example.com/', format: 'raw', method: 'GET' },
      { signal: new AbortController().signal } as never,
    );
  } finally {
    setWebFetchDnsResolver(null);
  }

  expect(loads).toBe(1);
  expect(sent[0]?.dispatcher).toBeDefined();
});
