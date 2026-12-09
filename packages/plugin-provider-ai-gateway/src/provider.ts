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
import {
  AI_GATEWAY_DEFAULT_MODEL,
  AI_GATEWAY_KEY_NAME,
  AI_GATEWAY_PROVIDER,
  AI_GATEWAY_STARTER_MODEL,
} from './constants.js';
import {
  fallbackCatalog,
  fastTwin,
  fetchGatewayCatalog,
  pickReasoningEffort,
  toModelCatalog,
  type GatewayModelEntry,
} from './models.js';

export interface AiGatewayProviderConfig {
  /** The person's AI Gateway key, from the Moxxy vault. Required. */
  readonly apiKey?: string;
  /** Gateway AI endpoint override (the AI SDK's `baseURL`). */
  readonly baseURL?: string;
  /** The model a request without one runs on. */
  readonly defaultModel?: string;
  /** Builds the model for an id. Defaults to the AI SDK Gateway provider. */
  readonly languageModel?: (modelId: string) => LanguageModel;
  /** The catalog to start from. Defaults to the built-in list. */
  readonly catalog?: ReadonlyArray<GatewayModelEntry>;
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

function estimateChars(req: Pick<ProviderRequest, 'messages' | 'system' | 'tools'>): number {
  let chars = req.system?.length ?? 0;
  for (const message of req.messages) {
    for (const block of message.content) {
      if (block.type === 'text' || block.type === 'reasoning') chars += block.text.length;
      else if (block.type === 'tool_result') chars += block.content.length;
      else if (block.type === 'tool_use') chars += JSON.stringify(block.input ?? {}).length + block.name.length;
      // Media cost tokens by size on the vendor's side, not by base64 length.
      else chars += 4_000;
    }
  }
  for (const tool of req.tools ?? []) chars += tool.name.length + tool.description.length + 200;
  return chars;
}

export class AiGatewayProvider implements LLMProvider {
  readonly name = AI_GATEWAY_PROVIDER;
  readonly starterModel = AI_GATEWAY_STARTER_MODEL;
  private readonly modelList: ModelDescriptor[];
  private entries: ReadonlyArray<GatewayModelEntry>;
  private readonly defaultModel: string;
  private readonly languageModel: (modelId: string) => LanguageModel;
  private readonly loadCatalog: (signal?: AbortSignal) => Promise<ReadonlyArray<GatewayModelEntry>>;

  constructor(config: AiGatewayProviderConfig) {
    const apiKey = requireKey(config.apiKey);
    this.entries = config.catalog ?? fallbackCatalog;
    this.modelList = toModelCatalog(this.entries);
    this.defaultModel = config.defaultModel ?? AI_GATEWAY_DEFAULT_MODEL;
    if (config.languageModel) {
      this.languageModel = config.languageModel;
    } else {
      const gateway = createGateway({ apiKey, ...(config.baseURL ? { baseURL: config.baseURL } : {}) });
      this.languageModel = (id) => gateway(id);
    }
    this.loadCatalog = config.loadCatalog ?? ((signal) => fetchGatewayCatalog(signal ? { signal } : {}));
  }

  get models(): ReadonlyArray<ModelDescriptor> {
    return this.modelList;
  }

  /**
   * Publish the Gateway's own limits for a model before the harness sizes the
   * turn — also for an id the built-in list does not have. A catalog that
   * cannot be read leaves the current list as it is.
   */
  async prepareModel(model: string, options: { readonly signal?: AbortSignal } = {}): Promise<void> {
    if (this.modelList.some((m) => m.id === model) || options.signal?.aborted) return;
    let entries: ReadonlyArray<GatewayModelEntry>;
    try {
      entries = await this.loadCatalog(options.signal);
    } catch {
      return;
    }
    if (options.signal?.aborted || entries.length === 0) return;
    this.entries = entries;
    for (const descriptor of toModelCatalog(entries)) {
      const index = this.modelList.findIndex((m) => m.id === descriptor.id);
      if (index >= 0) this.modelList.splice(index, 1, descriptor);
      else this.modelList.push(descriptor);
    }
  }

  async *stream(req: ProviderRequest): AsyncIterable<ProviderEvent> {
    const model = req.model || this.defaultModel;
    const entry = this.entries.find((e) => e.id === model);
    const runModel = (req.fast && fastTwin(this.entries, model)) || model;
    const effort = typeof req.reasoning === 'object' ? req.reasoning.effort : undefined;
    const prompt = toGatewayPrompt({ ...req, model });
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
        ...(effort ? { reasoning: pickReasoningEffort(entry, effort) } : {}),
        ...(req.signal ? { abortSignal: req.signal } : {}),
      });
      yield* toProviderEvents(result.stream, req.signal);
    } catch (err) {
      yield toErrorEvent(err, req.signal);
    }
  }

  async countTokens(req: Pick<ProviderRequest, 'model' | 'messages' | 'system' | 'tools'>): Promise<number> {
    // The Gateway has no token-count endpoint; the shared ~4 chars/token rule.
    return Math.ceil(estimateChars(req) / 4);
  }
}
