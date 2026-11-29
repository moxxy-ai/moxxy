import type { ClaudeUserMessage } from './sdk-types.js';

/** A prompt that never sends: a query given it stays open only to answer what it is asked (models, MCP servers), and no turn runs. */
export async function* noMessages(): AsyncIterable<ClaudeUserMessage> {
  await new Promise<never>(() => undefined);
}
