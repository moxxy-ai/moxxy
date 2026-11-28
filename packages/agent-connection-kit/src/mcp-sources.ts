/**
 * Which copy of an MCP server a conversation with a vendor agent uses, when
 * the agent has a server of its own and Moxxy has one of the same name. The
 * rule is the same for every agent; each agent only says which servers it has
 * and how they do, and hides one of its own for a conversation in its own way.
 *
 * By default the agent's own copy wins and Moxxy lends nothing for that server.
 * Moxxy's copy is lent instead when the person chose it for that server (the
 * agent's copy is then hidden for the conversation) or when the agent's copy
 * does not work (failed, needs signing in) while Moxxy offers the server.
 */
import { createJsonFileStore, z, type McpEntrySource, type McpSourceChoice, type ProviderDef } from '@moxxy/sdk';
import { moxxyPath } from '@moxxy/sdk/server';
import { mcpServerKey, toolServerKey } from './moxxy-tools.js';

/** One of the agent's own MCP servers that is on. `unknown` counts as working, as the agent may still be starting it. */
export interface AgentMcpServer {
  readonly name: string;
  readonly status: 'working' | 'broken' | 'unknown';
}

export interface McpRoute {
  /** The agent's own servers that stay its own: Moxxy lends nothing of the same name. */
  readonly native: string[];
  /** The agent's own servers to hide for the conversation, as the person chose Moxxy's copy. */
  readonly hidden: string[];
  /** The agent's own servers Moxxy also offers (spelled as the agent spells them). */
  readonly overlapping: string[];
  /** The agent's own servers that do not work, for which Moxxy lends its copy. */
  readonly fallback: string[];
}

/** Where each of the agent's own servers is served from in one conversation. */
export function routeMcpServers(
  own: ReadonlyArray<AgentMcpServer>,
  tools: ReadonlyArray<{ readonly name: string }>,
  preferMoxxy: ReadonlyArray<string>,
): McpRoute {
  const offered = new Set(tools.map((tool) => toolServerKey(tool.name)));
  const preferred = new Set(preferMoxxy.map(mcpServerKey));
  const route: McpRoute = { native: [], hidden: [], overlapping: [], fallback: [] };
  for (const server of own) {
    const key = mcpServerKey(server.name);
    if (!offered.has(key)) {
      route.native.push(server.name);
      continue;
    }
    route.overlapping.push(server.name);
    if (preferred.has(key)) route.hidden.push(server.name);
    else if (server.status === 'broken') route.fallback.push(server.name);
    else route.native.push(server.name);
  }
  return route;
}

/** The person's MCP servers the agent also has, and which copy a new chat with the agent uses. */
export function mcpSourceChoices(
  names: ReadonlyArray<string>,
  own: ReadonlyArray<AgentMcpServer>,
  tools: ReadonlyArray<{ readonly name: string }>,
  preferMoxxy: ReadonlyArray<string>,
): McpSourceChoice[] {
  const route = routeMcpServers(own, tools, preferMoxxy);
  const keys = (servers: ReadonlyArray<string>) => new Set(servers.map(mcpServerKey));
  const native = keys(route.native);
  const overlapping = keys(route.overlapping);
  const fallback = keys(route.fallback);
  const agentHas = keys(own.map((server) => server.name));
  return names
    .filter((name) => agentHas.has(mcpServerKey(name)))
    .map((name) => {
      const key = mcpServerKey(name);
      const source: McpEntrySource = native.has(key) ? 'agent' : 'moxxy';
      return { name, source, selectable: overlapping.has(key), ...(fallback.has(key) ? { ownBroken: true } : {}) };
    });
}

const stored = z.object({ items: z.array(z.object({ id: z.string() })) });

/** The servers the person moved to Moxxy's copy, shared by every agent. */
function choices() {
  return createJsonFileStore<{ id: string }>({
    file: moxxyPath('mcp-sources.json'),
    sharedWithOtherProcesses: true,
    load: (raw) => (raw === null ? [] : stored.parse(JSON.parse(raw)).items),
  });
}

/** Names (as `mcpServerKey`) of the servers whose Moxxy copy new chats with an agent use. */
export async function loadMcpSourceChoices(): Promise<string[]> {
  try {
    return (await choices().read()).map(({ id }) => id);
  } catch {
    // An unreadable file leaves every agent its own servers, as before any choice.
    return [];
  }
}

export async function setMcpSourceChoice(name: string, source: McpEntrySource): Promise<void> {
  const id = mcpServerKey(name);
  await choices().mutate((items) => {
    const others = items.filter((item) => item.id !== id);
    return source === 'moxxy' ? [...others, { id }] : others;
  });
}

/** What a running chat with the agent knows of its servers. */
export interface McpSourcesChat {
  /** The agent's own servers as the chat saw them; undefined while it has not looked yet. */
  ownMcp(): ReadonlyArray<AgentMcpServer> | undefined;
  /** The copy of the server `name` the chat uses, if it has one. */
  mcpSourceFor(name: string): McpEntrySource | undefined;
}

/**
 * The agent's `mcpSources` for its provider: the open chat's view of the
 * agent's servers when there is one, else `readOwn` (null when the agent
 * cannot say); the person's pick is shared by every agent.
 */
export function agentMcpSources(opts: {
  readonly agent: string;
  readonly chat: (sessionId: string) => McpSourcesChat | undefined;
  readonly readOwn: (cwd: string) => Promise<ReadonlyArray<AgentMcpServer> | null>;
}): NonNullable<ProviderDef['mcpSources']> {
  return {
    agent: opts.agent,
    list: async ({ cwd, names, tools, sessionId }) => {
      if (names.length === 0) return [];
      const chat = sessionId ? opts.chat(sessionId) : undefined;
      const own = chat?.ownMcp() ?? (await opts.readOwn(cwd));
      if (!own) return null;
      const choices = mcpSourceChoices(names, own, tools, await loadMcpSourceChoices());
      if (!chat) return choices;
      return choices.map((choice) => {
        const currentSource = chat.mcpSourceFor(choice.name);
        return currentSource ? { ...choice, currentSource } : choice;
      });
    },
    set: setMcpSourceChoice,
  };
}
