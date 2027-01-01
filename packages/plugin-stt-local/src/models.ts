/**
 * The speech models a person can dictate with on their own machine, and what reads that table.
 *
 * Files are read straight from the repository at one commit, so there is no archive to unpack: unpacking took 67 s, the download 9 s.
 * Whisper turbo knows about 100 languages, Polish among them. Parakeet finds out by itself which of 25 is spoken and takes no hint.
 * Parakeet TDT 0.6B v3 is by NVIDIA, under CC-BY-4.0 (https://creativecommons.org/licenses/by/4.0/).
 */
import path from 'node:path';

import { MoxxyError } from '@moxxy/sdk';
import { moxxyPath } from '@moxxy/sdk/server';
import type { ModelFile } from '@moxxy/model-fetch/files';

export type LocalSttModelId = 'turbo' | 'parakeet';

/** The transcriber that reads Whisper turbo. */
export const LOCAL_WHISPER_TRANSCRIBER_NAME = 'local-whisper';
/** The transcriber that reads Parakeet. */
export const LOCAL_PARAKEET_TRANSCRIBER_NAME = 'local-parakeet';

/** What every model has, with its files as `F`: a `ModelFile` for the project, a `ListedFile` in the table below. */
interface ModelBase<F> {
  /** Text for the person. */
  readonly label: string;
  readonly encoder: F;
  readonly decoder: F;
  readonly tokens: F;
  /** Longer audio is read in pieces of at most this length. */
  readonly maxChunkSeconds?: number;
  /** For a long silence the model writes words nobody said, or repeats the next sentence; it is spared the long ones. */
  readonly fillsSilence?: boolean;
  /** The model leaves memory after this long without use. */
  readonly idleReleaseMs?: number;
}

interface WhisperModel<F> extends ModelBase<F> {
  readonly id: 'turbo';
  readonly transcriber: typeof LOCAL_WHISPER_TRANSCRIBER_NAME;
  /** Only a transducer has one. */
  readonly joiner?: undefined;
}

interface TransducerModel<F> extends ModelBase<F> {
  readonly id: 'parakeet';
  readonly transcriber: typeof LOCAL_PARAKEET_TRANSCRIBER_NAME;
  readonly joiner: F;
}

/** One model a person can dictate with. */
export type LocalSttModelEntry = WhisperModel<ModelFile> | TransducerModel<ModelFile>;

/** A file as the table lists it, without the address: that follows from the repository and the commit. */
type ListedFile = Omit<ModelFile, 'url'>;

/** A model as the table lists it: its files are those of this repository at this commit. */
type Listed<M> = M & { readonly repository: `${string}/${string}`; readonly commit: string };

/** A tuple, so that a missing model does not compile. */
const LISTED_MODELS: readonly [Listed<WhisperModel<ListedFile>>, Listed<TransducerModel<ListedFile>>] = [
  {
    id: 'turbo',
    label: 'Whisper turbo (multilingual, large-v3 turbo)',
    transcriber: LOCAL_WHISPER_TRANSCRIBER_NAME,
    repository: 'csukuangfj/sherpa-onnx-whisper-turbo',
    commit: '2ca6ff69fc878651b770880507669577ac41c2ff',
    encoder: { name: 'turbo-encoder.int8.onnx', bytes: 674716297, sha256: 'b02dcdf54f348741e93fe732b67d933c8dcb6735655f710640143081db38878b' },
    decoder: { name: 'turbo-decoder.int8.onnx', bytes: 361080764, sha256: '20accd02388482eb3a46bd615631adfdc85e1eb2c7db9ea3f02a40ffe6b81547' },
    tokens: { name: 'turbo-tokens.txt', bytes: 816730, sha256: 'b34b360dbb493e781e479794586d661700670d65564001f23024971d1f2fa126' },
    // Whisper hears 30 s at a time and the engine keeps half a second for the end; the rest of a longer recording would be dropped.
    maxChunkSeconds: 29,
    fillsSilence: true,
  },
  {
    id: 'parakeet',
    label: 'Parakeet TDT 0.6B v3',
    transcriber: LOCAL_PARAKEET_TRANSCRIBER_NAME,
    repository: 'csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8',
    commit: '2bda32ec70b097a55adaa07d9a7173915b43cc78',
    encoder: { name: 'encoder.int8.onnx', bytes: 652184281, sha256: 'acfc2b4456377e15d04f0243af540b7fe7c992f8d898d751cf134c3a55fd2247' },
    decoder: { name: 'decoder.int8.onnx', bytes: 11845275, sha256: '179e50c43d1a9de79c8a24149a2f9bac6eb5981823f2a2ed88d655b24248db4e' },
    joiner: { name: 'joiner.int8.onnx', bytes: 6355277, sha256: '3164c13fc2821009440d20fcb5fdc78bff28b4db2f8d0f0b329101719c0948b3' },
    tokens: { name: 'tokens.txt', bytes: 93939, sha256: 'd58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d' },
    // Memory grows with the length: five minutes at once took 3 GB, and the model holds 850 MB at rest.
    maxChunkSeconds: 60,
    idleReleaseMs: 5 * 60_000,
  },
];

/** The one place that turns a listed model into what the project needs: each file gets its address. */
function toEntry({ repository, commit, ...model }: (typeof LISTED_MODELS)[number]): LocalSttModelEntry {
  const located = (file: ListedFile): ModelFile => ({
    ...file,
    url: `https://huggingface.co/${repository}/resolve/${commit}/${file.name}`,
  });
  const files = { encoder: located(model.encoder), decoder: located(model.decoder), tokens: located(model.tokens) };
  return model.joiner ? { ...model, ...files, joiner: located(model.joiner) } : { ...model, ...files };
}

/** Both models, turbo first. */
export const MODEL_CATALOG: readonly LocalSttModelEntry[] = LISTED_MODELS.map(toEntry);

/** The files to download. */
export function modelFiles({ encoder, decoder, joiner, tokens }: LocalSttModelEntry): ModelFile[] {
  return [encoder, decoder, ...(joiner ? [joiner] : []), tokens];
}

/** How much there is to download, in bytes. */
export function modelBytes(entry: LocalSttModelEntry): number {
  return modelFiles(entry).reduce((sum, file) => sum + file.bytes, 0);
}

/** The models root: `~/.moxxy/models/stt`, MOXXY_HOME-aware. */
export function defaultModelsDir(): string {
  return moxxyPath('models', 'stt');
}

/** Where a model's files live under the models root. */
export function modelDir(entry: LocalSttModelEntry, modelsDir: string): string {
  return path.join(modelsDir, entry.id);
}

/** The model used when the caller doesn't pick one. */
export const DEFAULT_MODEL_ID: LocalSttModelId = 'turbo';

/** All valid model ids, for error messages and validation. */
export function modelIds(): string[] {
  return MODEL_CATALOG.map((m) => m.id);
}

export function findModel(id: string): LocalSttModelEntry | undefined {
  return MODEL_CATALOG.find((m) => m.id === id);
}

/** Resolve a model id to its catalog entry, or throw a clear, actionable error
 *  listing the valid ids. `field` names where the bad id came from. */
export function requireModel(id: string, field: string): LocalSttModelEntry {
  const entry = findModel(id);
  if (!entry) {
    throw new MoxxyError({
      code: 'CONFIG_INVALID',
      message: `Unknown local speech model ${JSON.stringify(id)} (${field}).`,
      hint: `Valid models: ${modelIds().join(', ')}.`,
      context: { field, model: id },
    });
  }
  return entry;
}
