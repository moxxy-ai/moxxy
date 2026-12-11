/**
 * The Vercel AI Gateway as a Moxxy `LLMProvider`.
 *
 * The AI SDK only carries one model call: `streamText` runs exactly one step
 * (`stopWhen: isStepCount(1)`), its tools have no `execute`, and its own
 * retries are off. Moxxy's harness keeps the loop, runs the tools, asks for
 * permission and retries — the same contract every other provider keeps.
 */
import { createGateway, isStepCount, streamText, type LanguageModel } from 'ai';
import {
  type LLMProvider,
  type ModelDescriptor,
  type ProviderEvent,
  type ProviderRequest,
} from '@moxxy/sdk';
import { toGatewayPrompt } from './messages.js';
import { toGatewayTools } from './tools.js';
import { toProviderEvents } from './stream.js';
import { toErrorEvent } from './errors.js';
import { AI_GATEWAY_KEY_NAME, AI_GATEWAY_PROVIDER } from './constants.js';
import {
  fastTwin,
  fetchGatewayCatalog,
  reasoningSetting,
  toModelCatalog,
  type GatewayModelEntry,
} from './models.js';

export interface AiGatewayProviderConfig {
  /** The person's AI Gateway key, from the Moxxy vault. Required. */
  readonly apiKey?: string;
  /** Gateway AI endpoint override (the AI SDK's `baseURL`). */
  readonly baseURL?: string;
  /** The model a request without one runs on (the person's `model` setting). */
  readonly defaultModel?: string;
  /** Builds the model for an id. Defaults to the AI SDK Gateway provider. */
  readonly languageModel?: (modelId: string) => LanguageModel;
  /** Reads the live catalog. Defaults to the Gateway's public `/v1/models`. */
  readonly loadCatalog?: (signal?: AbortSignal) => Promise<ReadonlyArray<GatewayModelEntry>>;
}

function requireKey(apiKey: string | undefined): string {
  const key = apiKey?.trim();
  // An empty key would make the AI SDK fall back to the environment and to a
  // Vercel OIDC token; Moxxy only ever uses the key the person gave it.
  if (!key) throw new Error(`AI Gateway needs an API key: add ${AI_GATEWAY_KEY_NAME} to the vault (moxxy init or /vault).`);
  return key;
}

/**
 * The models come from the Gateway itself: the list is read as soon as the
 * provider is connected, never guessed. Until it arrives the provider offers
 * no models; a list that cannot be read is tried again for the next model.
 */
export class AiGatewayProvider implements LLMProvider {
  readonly name = AI_GATEWAY_PROVIDER;
  private readonly modelList: ModelDescriptor[] = [];
  private entries: ReadonlyArray<GatewayModelEntry> = [];
  private readonly defaultModel: string | undefined;
  private readonly languageModel: (modelId: string) => LanguageModel;
  private readonly loadCatalog: (signal?: AbortSignal) => Promise<ReadonlyArray<GatewayModelEntry>>;
  /** The first read, started on connect. */
  private firstLoad: Promise<void>;

  constructor(config: AiGatewayProviderConfig) {
    const apiKey = requireKey(config.apiKey);
    this.defaultModel = config.defaultModel;
    if (config.languageModel) {
      this.languageModel = config.languageModel;
    } else {
      const gateway = createGateway({ apiKey, ...(config.baseURL ? { baseURL: config.baseURL } : {}) });
      this.languageModel = (id) => gateway(id);
    }
    this.loadCatalog = config.loadCatalog ?? ((signal) => fetchGatewayCatalog({ baseURL: config.baseURL, signal }));
    this.firstLoad = this.refresh();
  }

  get models(): ReadonlyArray<ModelDescriptor> {
    return this.modelList;
  }

  get starterModel(): string | undefined {
    return this.modelList.find((model) => model.supportsTools)?.id;
  }

  /**
   * Publish the Gateway's own limits for a model before the harness sizes the
   * turn. Waits for the list read on connect, and reads it again when the
   * model is not on it (released since, or the first read failed).
   */
  async prepareModel(model: string, options: { readonly signal?: AbortSignal } = {}): Promise<void> {
    await this.firstLoad;
    if (this.modelList.some((m) => m.id === model) || options.signal?.aborted) return;
    await this.refresh(options.signal);
  }

  /** Wait for the list read on connect; read again when that one came back empty. */
  async loadModels(options: { readonly signal?: AbortSignal } = {}): Promise<void> {
    await this.firstLoad;
    if (this.modelList.length === 0 && !options.signal?.aborted) await this.refresh(options.signal);
  }

  /** Read the Gateway's list and publish it; a failed read keeps the current one. */
  private async refresh(signal?: AbortSignal): Promise<void> {
    let entries: ReadonlyArray<GatewayModelEntry>;
    try {
      entries = await this.loadCatalog(signal);
    } catch {
      return;
    }
    if (signal?.aborted || entries.length === 0) return;
    this.entries = entries;
    // Same array object: the harness and the pickers hold on to `models`.
    this.modelList.splice(0, this.modelList.length, ...toModelCatalog(entries));
  }

  async *stream(req: ProviderRequest): AsyncIterable<ProviderEvent> {
    await this.firstLoad;
    const model = req.model || this.defaultModel;
    if (!model) {
      yield { type: 'error', message: 'AI Gateway: no model chosen. Pick one of the Gateway models first.', retryable: false };
      return;
    }
    const entry = this.entries.find((e) => e.id === model);
    const runModel = (req.fast && fastTwin(this.entries, model)) || model;
    const reasoning = reasoningSetting(entry, req.reasoning);
    // A model the catalog does not know gets everything: Gateway says if it refuses.
    const input = entry?.modalities?.input;
    const accepts = input
      ? { images: input.includes('image'), documents: input.includes('pdf'), audio: input.includes('audio') }
      : undefined;
    const prompt = toGatewayPrompt({ ...req, model, ...(accepts ? { accepts } : {}) });
    const tools = toGatewayTools(req.tools, { cache: prompt.cacheTools });

    yield { type: 'message_start', model };
    try {
      const result = streamText({
        model: this.languageModel(runModel),
        instructions: prompt.instructions,
        messages: prompt.messages,
        ...(tools ? { tools } : {}),
        stopWhen: isStepCount(1),
        maxRetries: 0,
        // The default prints the raw error to the console; Moxxy reports it
        // from the stream's error part instead.
        onError: () => {},
        ...(req.maxTokens !== undefined ? { maxOutputTokens: req.maxTokens } : {}),
        ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
        ...(reasoning ? { reasoning } : {}),
        ...(req.signal ? { abortSignal: req.signal } : {}),
      });
      yield* toProviderEvents(result.stream, req.signal);
    } catch (err) {
      yield toErrorEvent(err, req.signal);
    }
  }

  /**
   * Not estimated. The harness sizes turns from the usage the Gateway reports
   * with every answer, and the Vercel dashboard shows the exact counts.
   */
  async countTokens(): Promise<number> {
    return 0;
  }
}
