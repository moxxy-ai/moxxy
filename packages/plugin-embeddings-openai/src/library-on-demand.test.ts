import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

// The OpenAI library is about 250 files; only a memory search set up with
// OpenAI embeddings uses it here. The library is the real one, the wrapper
// only counts.
let loads: number;
beforeEach(() => {
  loads = 0;
  vi.resetModules();
  vi.doMock('openai', async () => {
    loads += 1;
    return vi.importActual('openai');
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('the OpenAI library in embeddings', () => {
  it('is loaded by the first text, not with the plugin', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ data: [{ index: 0, embedding: [0.5, 0.25] }] }));
    const { openaiEmbedderDef } = await import('./index.js');
    const embedder = openaiEmbedderDef.createClient({ apiKey: 'sk-test' });
    expect(loads).toBe(0);

    expect(await embedder.embed(['a note'])).toEqual([[0.5, 0.25]]);
    expect(loads).toBe(1);
  });

  it('still refuses to be set up without a key', async () => {
    vi.stubEnv('OPENAI_API_KEY', '');
    const { openaiEmbedderDef } = await import('./index.js');

    expect(() => openaiEmbedderDef.createClient({})).toThrow(/key/i);
  });
});
