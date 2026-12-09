/**
 * AI SDK stream parts (`streamText(...).stream`) → Moxxy `ProviderEvent`s.
 *
 * Tool calls are handed over, never run: provider-executed calls (a vendor's
 * hosted tool) are skipped because Moxxy asked for none. Each reasoning part
 * ends with a replay item carrying its text and provider metadata (signature,
 * encrypted content), which the next request sends back unchanged.
 */
import type { LanguageModelUsage, TextStreamPart, ToolSet, FinishReason } from 'ai';
import type { ProviderEvent, TokenUsage } from '@moxxy/sdk';
import type { StopReason } from '@moxxy/sdk';
import { REPLAY_PROVIDER, type ReasoningReplay } from './messages.js';
import { ABORTED_EVENT, toErrorEvent } from './errors.js';

const STOP_REASONS: Record<FinishReason, StopReason> = {
  stop: 'end_turn',
  'tool-calls': 'tool_use',
  length: 'max_tokens',
  'content-filter': 'end_turn',
  error: 'error',
  interrupted: 'end_turn',
  other: 'end_turn',
};

/** Moxxy counts uncached input apart from cache reads and writes. */
export function toTokenUsage(usage: LanguageModelUsage): TokenUsage {
  const cacheRead = usage.inputTokenDetails.cacheReadTokens ?? 0;
  const cacheWrite = usage.inputTokenDetails.cacheWriteTokens ?? 0;
  const uncached = usage.inputTokenDetails.noCacheTokens ?? Math.max(0, (usage.inputTokens ?? 0) - cacheRead - cacheWrite);
  return {
    inputTokens: uncached,
    outputTokens: usage.outputTokens ?? 0,
    ...(cacheRead > 0 ? { cacheReadTokens: cacheRead } : {}),
    ...(cacheWrite > 0 ? { cacheCreationTokens: cacheWrite } : {}),
  };
}

function parseInput(input: unknown): unknown {
  if (typeof input !== 'string') return input ?? {};
  if (input.trim() === '') return {};
  try {
    return JSON.parse(input);
  } catch {
    return input;
  }
}

export async function* toProviderEvents(
  parts: AsyncIterable<TextStreamPart<ToolSet>>,
  signal?: AbortSignal,
): AsyncIterable<ProviderEvent> {
  const openedTools = new Set<string>();
  const reasoningText = new Map<string, string>();
  try {
    for await (const part of parts) {
      switch (part.type) {
        case 'text-delta':
          if (part.text) yield { type: 'text_delta', delta: part.text };
          break;
        case 'reasoning-start':
          reasoningText.set(part.id, '');
          break;
        case 'reasoning-delta':
          reasoningText.set(part.id, (reasoningText.get(part.id) ?? '') + part.text);
          if (part.text) yield { type: 'reasoning_delta', delta: part.text };
          break;
        case 'reasoning-end': {
          const item: ReasoningReplay = {
            text: reasoningText.get(part.id) ?? '',
            ...(part.providerMetadata ? { providerOptions: part.providerMetadata } : {}),
          };
          reasoningText.delete(part.id);
          yield {
            type: 'reasoning_signature',
            replayItem: { provider: REPLAY_PROVIDER, item: item as unknown as Record<string, unknown> },
          };
          break;
        }
        case 'tool-input-start':
          if (part.providerExecuted) break;
          openedTools.add(part.id);
          yield { type: 'tool_use_start', id: part.id, name: part.toolName };
          break;
        case 'tool-input-delta':
          if (openedTools.has(part.id) && part.delta) {
            yield { type: 'tool_use_delta', id: part.id, partialInput: part.delta };
          }
          break;
        case 'tool-call': {
          if (part.providerExecuted) break;
          if (!openedTools.has(part.toolCallId)) {
            openedTools.add(part.toolCallId);
            yield { type: 'tool_use_start', id: part.toolCallId, name: part.toolName };
          }
          // An input that failed the schema arrives as `invalid`; Moxxy's
          // harness validates it again and answers the model itself.
          yield { type: 'tool_use_end', id: part.toolCallId, input: parseInput(part.input) };
          break;
        }
        case 'finish':
          yield { type: 'message_end', stopReason: STOP_REASONS[part.finishReason], usage: toTokenUsage(part.totalUsage) };
          return;
        case 'abort':
          yield ABORTED_EVENT;
          return;
        case 'error':
          yield toErrorEvent(part.error, signal);
          return;
        default:
          break;
      }
    }
  } catch (err) {
    yield toErrorEvent(err, signal);
  }
}
