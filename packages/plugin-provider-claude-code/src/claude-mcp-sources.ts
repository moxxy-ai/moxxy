/**
 * Claude's side of choosing which copy of an MCP server a chat uses: the
 * servers Claude has itself, how they do, and how one is hidden for a chat.
 * The rule itself lives in the agent connection kit (`routeMcpServers`).
 *
 * Claude hides a server for one chat through `disallowedTools` (`mcp__<name>`
 * blocks every tool of that server; checked with Claude Code 2.1.332): set as
 * the chat starts, written nowhere. The rule is matched case and all, so it
 * names the server as Moxxy spells it and as Claude spelled it when last seen
 * (by a chat or by the MCP settings), kept on disk so a restart keeps it.
 */
import { mcpServerKey, toolServerKey, type AgentMcpServer } from '@moxxy/agent-connection-kit';
import { createJsonFileStore, z, type ToolDef } from '@moxxy/sdk';
import { moxxyPath } from '@moxxy/sdk/server';
import { MOXXY_MCP_SERVER } from './translate.js';
import { noMessages } from './no-messages.js';
import type { ClaudeAgentSdk, ClaudeMcpServerStatus } from './sdk-types.js';

/** Claude's own servers that are on, Moxxy's own server aside, with how they do. */
export function claudeMcpServers(statuses: ReadonlyArray<ClaudeMcpServerStatus>): AgentMcpServer[] {
  return statuses
    .filter((server) => server.name !== MOXXY_MCP_SERVER && server.status !== 'disabled')
    .map((server) => ({ name: server.name, status: statusOf(server.status) }));
}

function statusOf(status: string): AgentMcpServer['status'] {
  if (status === 'connected') return 'working';
  if (status === 'failed' || status === 'needs-auth') return 'broken';
  return 'unknown';
}

/** The `disallowedTools` rule for every tool of one server, as Claude names its tools (`mcp__<server>__<tool>`). */
export function claudeServerRule(name: string): string {
  return `mcp__${name.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
}

const storedSpellings = z.object({ items: z.array(z.object({ id: z.string(), name: z.string() })) });

/** How Claude spelled its own servers when last seen, by `mcpServerKey` (`id`). */
function spellingStore() {
  return createJsonFileStore<{ id: string; name: string }>({
    file: moxxyPath('claude-mcp-spellings.json'),
    sharedWithOtherProcesses: true,
    load: (raw) => (raw === null ? [] : storedSpellings.parse(JSON.parse(raw)).items),
  });
}

/** Claude's spelling of each of its servers seen so far, by `mcpServerKey`; empty when unreadable. */
export async function loadClaudeSpellings(): Promise<ReadonlyMap<string, string>> {
  try {
    return new Map((await spellingStore().read()).map(({ id, name }) => [id, name]));
  } catch {
    return new Map();
  }
}

/** Keeps how Claude spells `servers`; writes only when a spelling is new. Never throws. */
export async function rememberClaudeServers(servers: ReadonlyArray<AgentMcpServer>): Promise<void> {
  const known = await loadClaudeSpellings();
  const seen = servers.filter((server) => known.get(mcpServerKey(server.name)) !== server.name);
  if (seen.length === 0) return;
  await spellingStore()
    .mutate((items) => {
      const next = new Map(items.map((item) => [item.id, item.name]));
      for (const server of seen) next.set(mcpServerKey(server.name), server.name);
      return [...next].map(([id, name]) => ({ id, name }));
    })
    // A spelling not kept only means the next chat may keep Claude's copy, as before.
    .catch(() => undefined);
}

const MCP_TOOL = /^mcp__(.+?)__/;

/** The rules that hide, for a new chat, each server the person moved to Moxxy's copy that Moxxy offers. */
export function claudeHiddenRules(
  preferMoxxy: ReadonlyArray<string>,
  lent: ReadonlyArray<ToolDef>,
  spellings: ReadonlyMap<string, string>,
): string[] {
  const preferred = new Set(preferMoxxy.map(mcpServerKey));
  const rules = new Set<string>();
  for (const tool of lent) {
    const key = toolServerKey(tool.name);
    if (key === undefined || !preferred.has(key)) continue;
    const moxxySpelling = MCP_TOOL.exec(tool.name)?.[1];
    if (moxxySpelling) rules.add(claudeServerRule(moxxySpelling));
    const claudeSpelling = spellings.get(key);
    if (claudeSpelling) rules.add(claudeServerRule(claudeSpelling));
  }
  return [...rules];
}

/** How long the MCP settings wait for Claude to finish starting its servers, so one that fails shows as such. */
const SETTLE_MS = 5_000;
const POLL_MS = 250;

/**
 * Claude's own MCP servers in `cwd` without a chat: an Agent SDK `query()`
 * that is sent no message answers `mcpServerStatus()` and is closed, so no
 * turn runs. It is asked again while a server is still starting, up to
 * `settleMs`; one still starting then counts as working. Null when Claude cannot say.
 */
export async function claudeOwnMcp(opts: {
  readonly sdk: ClaudeAgentSdk;
  readonly cwd: string;
  readonly executable?: string;
  readonly settleMs?: number;
}): Promise<AgentMcpServer[] | null> {
  const query = opts.sdk.query({
    prompt: noMessages(),
    options: { cwd: opts.cwd, systemPrompt: '', ...(opts.executable ? { pathToClaudeCodeExecutable: opts.executable } : {}) },
  });
  try {
    const deadline = Date.now() + (opts.settleMs ?? SETTLE_MS);
    let statuses = await query.mcpServerStatus();
    while (statuses.some((server) => server.status === 'pending') && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
      statuses = await query.mcpServerStatus();
    }
    const own = claudeMcpServers(statuses);
    await rememberClaudeServers(own);
    return own;
  } catch {
    return null;
  } finally {
    query.close();
  }
}
