import { mkdir, mkdtemp, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { ensureModelFiles } from '@moxxy/model-fetch';
import { removeDir } from '@moxxy/vitest-preset/fs';
import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_MODEL_ID,
  findModel,
  modelBytes,
  modelDir,
  modelFiles,
  modelIds,
  requireModel,
  type LocalSttModelEntry,
} from './models.js';

/** Each model as `sha256sum` would list its folder, with the sizes: what a person who has it keeps, and nobody downloads again. */
const ON_DISK = {
  turbo: `
    b02dcdf54f348741e93fe732b67d933c8dcb6735655f710640143081db38878b 674716297 turbo-encoder.int8.onnx
    20accd02388482eb3a46bd615631adfdc85e1eb2c7db9ea3f02a40ffe6b81547 361080764 turbo-decoder.int8.onnx
    b34b360dbb493e781e479794586d661700670d65564001f23024971d1f2fa126 816730 turbo-tokens.txt`,
  parakeet: `
    acfc2b4456377e15d04f0243af540b7fe7c992f8d898d751cf134c3a55fd2247 652184281 encoder.int8.onnx
    179e50c43d1a9de79c8a24149a2f9bac6eb5981823f2a2ed88d655b24248db4e 11845275 decoder.int8.onnx
    3164c13fc2821009440d20fcb5fdc78bff28b4db2f8d0f0b329101719c0948b3 6355277 joiner.int8.onnx
    d58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d 93939 tokens.txt`,
} as const;
const SOURCE = {
  turbo: 'https://huggingface.co/csukuangfj/sherpa-onnx-whisper-turbo/resolve/2ca6ff69fc878651b770880507669577ac41c2ff/',
  parakeet: 'https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8/resolve/2bda32ec70b097a55adaa07d9a7173915b43cc78/',
} as const;
const MODELS = ['turbo', 'parakeet'] as const;

/** A model's folder with files of the right names and sizes, and the note that each was checked. */
async function savedModel(model: LocalSttModelEntry, modelsDir: string): Promise<string> {
  const dir = modelDir(model, modelsDir);
  await mkdir(dir, { recursive: true });
  for (const { name, bytes, sha256 } of modelFiles(model)) {
    const file = path.join(dir, name);
    await writeFile(file, '');
    await truncate(file, bytes);
    await writeFile(`${file}.ok`, sha256);
  }
  return dir;
}

describe('the local speech models', () => {
  it('are Whisper turbo and Parakeet, each read by its own transcriber', () => {
    expect(modelIds()).toEqual(['turbo', 'parakeet']);
    expect(MODELS.map((id) => requireModel(id, 'model').transcriber)).toEqual(['local-whisper', 'local-parakeet']);
  });

  it.each(MODELS)('%s stays byte for byte the model people have', (id) => {
    const files = modelFiles(requireModel(id, 'model'));

    expect(files.map(({ name, bytes, sha256 }) => `${sha256} ${bytes} ${name}`)).toEqual(ON_DISK[id].trim().split(/\n\s*/));
    expect(files.map(({ url }) => url)).toEqual(files.map(({ name }) => SOURCE[id] + name));
  });

  it.each([['turbo', 1_036_613_791], ['parakeet', 670_478_772]] as const)('%s says how much there is to download', (id, bytes) => {
    expect(modelBytes(requireModel(id, 'model'))).toBe(bytes);
  });

  it.each([
    ['turbo', { maxChunkSeconds: 29, fillsSilence: true }],
    ['parakeet', { maxChunkSeconds: 60, idleReleaseMs: 300_000 }],
  ] as const)('%s carries its own limits and no others', (id, facts) => {
    const { maxChunkSeconds, fillsSilence, idleReleaseMs } = requireModel(id, 'model');

    expect({ maxChunkSeconds, fillsSilence, idleReleaseMs }).toEqual(facts);
  });

  it.each(MODELS)('%s lives in a folder of its own', (id) => {
    expect(modelDir(requireModel(id, 'model'), '/home/me/.moxxy/models/stt')).toBe(path.join('/home/me/.moxxy/models/stt', id));
  });

  // Elsewhere an empty file of that size takes no room.
  it.skipIf(process.platform === 'win32').each(MODELS)('%s that is already there is used, also with no network', async (id) => {
    const modelsDir = await mkdtemp(path.join(tmpdir(), 'moxxy-stt-models-'));
    try {
      const model = requireModel(id, 'model');
      const dir = await savedModel(model, modelsDir);
      const fetchImpl = vi.fn(async () => Promise.reject(new Error('no network')));

      expect(await ensureModelFiles({ files: modelFiles(model), dir, fetchImpl })).toEqual({ dir, skipped: true });
      expect(fetchImpl).not.toHaveBeenCalled();
    } finally {
      await removeDir(modelsDir);
    }
  });

  it('defaults to turbo', () => {
    expect(DEFAULT_MODEL_ID).toBe('turbo');
    expect(findModel(DEFAULT_MODEL_ID)).toBeDefined();
  });
});

describe('requireModel', () => {
  it('returns the catalog entry for a known id', () => {
    expect(requireModel('turbo', 'model').id).toBe('turbo');
  });

  it('rejects the removed tiny/base/small models with CONFIG_INVALID naming turbo', () => {
    for (const removed of ['tiny', 'base', 'small']) {
      try {
        requireModel(removed, 'model');
        expect.unreachable(`${removed} should be rejected`);
      } catch (err) {
        expect((err as { code?: string }).code).toBe('CONFIG_INVALID');
        expect((err as Error).message).toMatch(/Unknown local speech model/);
        expect((err as { hint?: string }).hint).toBe('Valid models: turbo, parakeet.');
      }
    }
  });
});
