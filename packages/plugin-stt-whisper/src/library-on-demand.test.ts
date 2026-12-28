import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

// The OpenAI library is about 250 files; most chats never transcribe anything
// with it. The library is the real one, the wrapper only counts.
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

describe('the OpenAI library in speech recognition', () => {
  it('is loaded by the first recording, not with the plugin', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ text: 'cześć' }));
    const { WhisperTranscriber } = await import('./index.js');
    const transcriber = new WhisperTranscriber({ apiKey: 'sk-test', model: 'gpt-transcribe' });
    expect(loads).toBe(0);

    expect(await transcriber.transcribe(new Uint8Array([1, 2, 3]))).toEqual({ text: 'cześć' });
    expect(loads).toBe(1);
  });

  it('still refuses to be set up without a key', async () => {
    vi.stubEnv('OPENAI_API_KEY', '');
    const { WhisperTranscriber } = await import('./index.js');

    expect(() => new WhisperTranscriber()).toThrow(/key/i);
  });
});
