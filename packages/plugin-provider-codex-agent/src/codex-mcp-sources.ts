/**
 * Codex's side of choosing which copy of an MCP server a chat uses: the
 * servers Codex has itself and how they start. The rule itself lives in the
 * agent connection kit (`routeMcpServers`), shared by every agent.
 */
import type { AgentMcpServer } from '@moxxy/agent-connection-kit';
import { MOXXY_MCP_SERVER } from './constants.js';
import type { CodexConfigRead } from './protocol.js';

/** Codex's own MCP servers that are on in its effective config, Moxxy's own server aside. */
export function enabledCodexServers(config: CodexConfigRead['config'] | undefined): string[] {
  return Object.entries(config?.mcp_servers ?? {})
    .filter(([name, server]) => name !== MOXXY_MCP_SERVER && server.enabled !== false)
    .map(([name]) => name);
}

/** Codex's `mcpServer/startupStatus/updated`: one of its servers started, failed or stopped starting. */
export interface CodexMcpStartup {
  readonly name: string;
  readonly status: AgentMcpServer['status'];
}

export function codexMcpStartup(params: unknown): CodexMcpStartup | undefined {
  const note = params as { name?: unknown; status?: unknown } | null;
  if (typeof note?.name !== 'string') return undefined;
  const status = note.status === 'ready' ? 'working' : note.status === 'failed' ? 'broken' : 'unknown';
  return { name: note.name, status };
}

/** The thread config that hides each server Moxxy also offers and the person moved to Moxxy's copy, for this thread only. */
export function codexThreadEntries(overlapping: ReadonlyArray<string>, hidden: ReadonlyArray<string>): Record<string, { enabled: boolean }> {
  const hide = new Set(hidden);
  return Object.fromEntries(overlapping.map((name) => [name, { enabled: !hide.has(name) }]));
}
