import type { MoxxyEvent, ProviderResponseEvent } from './events.js';
import type { EventLogReader } from './log.js';
import type { ContentBlock, ProviderMessage } from './provider.js';
import { zodToJsonSchema } from './provider-utils.js';
import type { ToolDef } from './tool.js';

/**
 * How big the next request will be, in the provider's tokens, before it is sent.
 *
 * The old estimate counted only the history at four characters per token. A
 * local model's tokenizer can be twice as dense, and the instructions and tool
 * definitions ride on every request, so a session the server measured at
 * 63 607 tokens looked like 35 438 and the next request was rejected. The
 * forecast sizes the whole request (instructions, tool definitions, history)
 * and converts characters with the density the provider's last measurement of
 * the same model showed.
 */

export interface RequestShape {
  readonly messages: ReadonlyArray<ProviderMessage>;
  /** Instruction text sent outside `messages`, if any. */
  readonly system?: string;
  readonly tools?: ReadonlyArray<ToolDef>;
}

export interface ForecastInput {
  readonly log: EventLogReader;
  readonly provider: string;
  readonly model: string;
  readonly request: RequestShape;
}

export interface RequestForecast {
  readonly tokens: number;
  /** Characters of the request as built: the next measurement is compared with them. */
  readonly chars: number;
  /**
   * `measured`: the request continues one the provider measured, so the size is
   * that measurement plus the new part. `estimated`: no usable measurement, or
   * a compaction or elision rewrote the context since.
   */
  readonly basis: 'measured' | 'estimated';
}

/** Characters per token when nothing was measured yet. */
const DEFAULT_TOKENS_PER_CHAR = 1 / 4;
/** No text tokenizes denser than a token per character; more means images or audio inflated the measurement. */
const MAX_TOKENS_PER_CHAR = 1;

export function forecastRequestTokens(input: ForecastInput): RequestForecast {
  const chars = requestChars(input.request);
  const anchor = lastMeasurement(input.log.slice(), input.provider, input.model);
  if (!anchor) {
    return { tokens: Math.ceil(chars * DEFAULT_TOKENS_PER_CHAR), chars, basis: 'estimated' };
  }
  const density = Math.min(MAX_TOKENS_PER_CHAR, anchor.tokens / anchor.chars);
  return {
    tokens: Math.ceil(chars * density),
    chars,
    basis: anchor.rewrittenSince ? 'estimated' : 'measured',
  };
}

/** Characters a request carries: instructions, tool definitions and every message. */
export function requestChars(request: RequestShape): number {
  let chars = request.system?.length ?? 0;
  for (const tool of request.tools ?? []) chars += toolChars(tool);
  for (const message of request.messages) {
    for (const block of message.content) chars += blockChars(block);
  }
  return chars;
}

function toolChars(tool: ToolDef): number {
  const schema = tool.inputJsonSchema ?? zodToJsonSchema(tool.inputSchema);
  return tool.name.length + tool.description.length + jsonLength(schema);
}

function blockChars(block: ContentBlock): number {
  switch (block.type) {
    case 'text':
      return block.text.length;
    case 'tool_use':
      return block.name.length + jsonLength(block.input);
    case 'tool_result':
      return block.content.length;
    case 'reasoning':
      return block.text.length;
    default:
      // Images, audio and documents are tokenized by their own rules; counting
      // their base64 as text would forecast millions of tokens.
      return 0;
  }
}

function jsonLength(value: unknown): number {
  try {
    return JSON.stringify(value ?? {})?.length ?? 0;
  } catch {
    return 0;
  }
}

interface Measurement {
  readonly tokens: number;
  readonly chars: number;
  readonly rewrittenSince: boolean;
}

/**
 * The newest size the provider gave for a request of this provider and model,
 * paired with that request's characters: a response's usage, or the size in a
 * rejection for overflowing the window, which is the server's own count too.
 * A compaction or elision after that request means the next one is no longer
 * that request plus a tail.
 */
function lastMeasurement(
  events: ReadonlyArray<MoxxyEvent>,
  provider: string,
  model: string,
): Measurement | null {
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i];
    if (!e) continue;
    const tokens = measuredTokens(e, provider, model);
    if (tokens <= 0) continue;
    const requestIndex = requestBefore(events, i);
    const request = requestIndex < 0 ? undefined : events[requestIndex];
    if (request?.type !== 'provider_request' || request.provider !== provider || request.model !== model) return null;
    if (!request.requestChars || request.requestChars <= 0) return null;
    const rewrittenSince = events.slice(requestIndex + 1).some((x) => x.type === 'compaction' || x.type === 'elision');
    return { tokens, chars: request.requestChars, rewrittenSince };
  }
  return null;
}

function measuredTokens(e: MoxxyEvent, provider: string, model: string): number {
  if (e.type === 'provider_response') {
    return e.provider === provider && e.model === model ? measuredPromptTokens(e) : 0;
  }
  if (e.type === 'error') return e.contextOverflow?.requestedTokens ?? 0;
  return 0;
}

/** Prompt tokens the provider counted: new input plus what it read from or wrote to its cache. */
function measuredPromptTokens(e: ProviderResponseEvent): number {
  return (e.inputTokens ?? 0) + (e.cacheReadTokens ?? 0) + (e.cacheCreationTokens ?? 0);
}

function requestBefore(events: ReadonlyArray<MoxxyEvent>, index: number): number {
  for (let i = index - 1; i >= 0; i--) {
    if (events[i]?.type === 'provider_request') return i;
  }
  return -1;
}
