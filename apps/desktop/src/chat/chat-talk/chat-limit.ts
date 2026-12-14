import type { ToolCallBlockData } from '@moxxy/chat-model';

export interface PausedMessage {
  readonly recipient: string;
  readonly text: string;
  readonly limit: string;
}

/** A refused delivery is a successful tool result with a plain message, also in older logs. */
export function pausedMessage(call: ToolCallBlockData): PausedMessage | null {
  const { request, outcome } = call;
  if (request.name !== 'message_chat' && !request.name.endsWith('__message_chat')) return null;
  if (outcome?.type !== 'tool_result' || !outcome.ok || typeof outcome.output !== 'string') return null;
  const limit = depthLimit(outcome.output);
  const input = request.input;
  if (!limit || !input || typeof input !== 'object' || !('chat' in input) || !('message' in input)) return null;
  if (typeof input.chat !== 'string' || typeof input.message !== 'string') return null;
  return { recipient: input.chat.trim().replace(/^#/, ''), text: input.message, limit };
}

export function depthLimit(output: unknown): string | undefined {
  if (typeof output !== 'string') return;
  return /^This chain of requests has reached its depth limit of (\d+)\./.exec(output)?.[1];
}
