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
 * 63 607 tokens looked like 35 438 and the next request was rejected.
 *
 * Counted the way Codex counts: the provider's last count stands for the whole
 * request it measured, and only what was added since (a tool result, the
 * model's reply) is estimated. The added characters are converted with the
 * density of earlier additions (tokens added per character added between two
 * measured requests), which the JSON tool definitions and the instructions do
 * not skew; with fewer than two measurements, with the density of the whole
 * last request. An estimate can only be wrong by part of the added slice.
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
/** No tokenizer packs text looser than six characters per token. */
const MIN_TOKENS_PER_CHAR = 1 / 6;
/** Measurements looked at for the density of additions. */
const DENSITY_WINDOW = 6;
/** A smaller addition says more about message framing than about the tokenizer. */
const MIN_ADDITION_CHARS = 500;

export function forecastRequestTokens(input: ForecastInput): RequestForecast {
  const chars = requestChars(input.request);
  const history = measurements(input.log.slice(), input.provider, input.model);
  const anchor = history[0];
  if (!anchor) {
    return { tokens: Math.ceil(chars * DEFAULT_TOKENS_PER_CHAR), chars, basis: 'estimated' };
  }
  const whole = Math.min(MAX_TOKENS_PER_CHAR, anchor.tokens / anchor.chars);
  const added = chars - anchor.chars;
  if (anchor.rewrittenSince || added < 0) {
    // The context was rewritten (or shrank) since the count: no part of it is
    // known exactly any more, so scale the whole request.
    return {
      tokens: Math.ceil(chars * whole),
      chars,
      basis: anchor.rewrittenSince ? 'estimated' : 'measured',
    };
  }
  const density = additionDensity(history) ?? whole;
  return { tokens: anchor.tokens + Math.ceil(added * density), chars, basis: 'measured' };
}

/**
 * Tokens per character of what was added between consecutive measured
 * requests of the same context, or null when no such pair exists.
 */
function additionDensity(history: ReadonlyArray<Measurement>): number | null {
  let tokens = 0;
  let chars = 0;
  for (let i = 0; i + 1 < history.length; i++) {
    const newer = history[i];
    const older = history[i + 1];
    if (!newer || !older || newer.rewrittenSinceOlder) continue;
    const addedChars = newer.chars - older.chars;
    const addedTokens = newer.tokens - older.tokens;
    if (addedChars < MIN_ADDITION_CHARS || addedTokens <= 0) continue;
    tokens += addedTokens;
    chars += addedChars;
  }
  if (chars === 0) return null;
  return Math.min(MAX_TOKENS_PER_CHAR, Math.max(MIN_TOKENS_PER_CHAR, tokens / chars));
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
  /** A compaction or elision rewrote the context after this request. */
  readonly rewrittenSince: boolean;
  /** A compaction or elision came between the previous measured request and this one. */
  readonly rewrittenSinceOlder: boolean;
}

/**
 * The sizes the provider gave for requests of this provider and model, newest
 * first, each paired with that request's characters: a response's usage, or
 * the size in a rejection for overflowing the window, which is the server's
 * own count too. Stops at a request of another model or one without a size.
 */
function measurements(events: ReadonlyArray<MoxxyEvent>, provider: string, model: string): Measurement[] {
  const found: Array<{ tokens: number; chars: number; requestIndex: number }> = [];
  for (let i = events.length - 1; i >= 0 && found.length < DENSITY_WINDOW; i--) {
    const e = events[i];
    if (!e) continue;
    const tokens = measuredTokens(e, provider, model);
    if (tokens <= 0) continue;
    const requestIndex = requestBefore(events, i);
    const request = requestIndex < 0 ? undefined : events[requestIndex];
    if (request?.type !== 'provider_request' || request.provider !== provider || request.model !== model) break;
    if (!request.requestChars || request.requestChars <= 0) break;
    // A rejection and the response before it can name the same request; keep the newest.
    if (found.some((m) => m.requestIndex === requestIndex)) continue;
    found.push({ tokens, chars: request.requestChars, requestIndex });
  }
  const rewriteBetween = (from: number, to: number): boolean =>
    events.slice(from + 1, to).some((x) => x.type === 'compaction' || x.type === 'elision');
  return found.map((m, i) => {
    const older = found[i + 1];
    return {
      tokens: m.tokens,
      chars: m.chars,
      rewrittenSince: rewriteBetween(m.requestIndex, events.length),
      rewrittenSinceOlder: older ? rewriteBetween(older.requestIndex, m.requestIndex) : true,
    };
  });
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
