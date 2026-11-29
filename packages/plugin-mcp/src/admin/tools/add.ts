import { defineTool, MoxxyError, type ToolDef } from '@moxxy/sdk';
import type { McpServerConfig, McpToolDescriptor } from '../../types.js';
import { mcpConfigPath, mutateMcpConfig, readMcpConfig } from '../config-io.js';
import { addServerInput, validateAddServerInput, type AddServerInput } from '../schema.js';
import type {
  AdminToolRegistryLike,
  McpStoredServer,
} from '../types.js';

export interface AddServerToolDeps {
  readonly registry: AdminToolRegistryLike | null;
  attachServer(server: McpServerConfig): Promise<{
    toolNames: ReadonlyArray<string>;
    descriptors: ReadonlyArray<McpToolDescriptor>;
  }>;
  /** Roll back a hot-attach (unregister its tools + close the client) when
   *  persisting the new entry fails after `attachServer` already succeeded. */
  detachServer(name: string): Promise<boolean>;
  writeMcpUsageSkill(
    server: McpServerConfig,
    descriptors: ReadonlyArray<McpToolDescriptor>,
  ): Promise<{ path: string; skillName: string } | null>;
}

export function buildAddServerTool(deps: AddServerToolDeps): ToolDef {
  const { registry } = deps;
  return defineTool({
    name: 'mcp_add_server',
    description:
      'Register a new MCP server in ~/.moxxy/mcp.json. Pick "stdio" for local commands ' +
      '(npm/uv packages, scripts); pick "http" or "sse" for remote HTTP servers. The new ' +
      'server\'s tools become available after the next moxxy restart. Call mcp_test_server ' +
      'first if you want to verify connectivity before persisting. NEVER pass API keys or ' +
      'tokens in plaintext: request the secret with env_share, then reference ' +
      'it as "${vault:NAME}" in the env/header value — the placeholder is what gets ' +
      'persisted, and it is resolved only at connect time.',
    inputSchema: addServerInput,
    permission: { action: 'prompt' },
    // Mirrors mcp_test_server's honest surface: the hot-attach spawns the
    // user-named stdio command (subprocess + broad fs) or connects to an
    // arbitrary http/sse URL (net: any). On top of that, this tool persists
    // the entry to ~/.moxxy/mcp.json and writes the auto-generated usage
    // skill into ~/.moxxy/skills/.
    isolation: {
      capabilities: {
        subprocess: true,
        fs: {
          read: ['$cwd/**', '/tmp/**', '~/.moxxy/mcp.json'],
          write: ['$cwd/**', '/tmp/**', '~/.moxxy/mcp.json', '~/.moxxy/skills/**'],
        },
        net: { mode: 'any' },
        env: ['PATH', 'HOME', 'USER', 'SHELL', 'LANG', 'LC_ALL', 'TERM'],
        timeMs: 600_000,
      },
    },
    handler: async (input) => {
      const added = await addMcpServer(deps, input);
      if (added.skillError !== undefined) {
        return {
          ok: true,
          name: added.server.name,
          path: mcpConfigPath(),
          attached: registry !== null,
          tools: added.toolNames,
          skill: null,
          skillError: added.skillError,
          note: 'Server attached + persisted; skill creation failed (see skillError).',
        };
      }
      const { toolNames, skill: skillResult } = added;
      return {
        ok: true,
        name: added.server.name,
        path: mcpConfigPath(),
        attached: registry !== null,
        tools: toolNames,
        skill: skillResult,
        note: registry
          ? `Live in this session — ${toolNames.length} tool${toolNames.length === 1 ? '' : 's'} now callable.` +
            (skillResult ? ` Usage skill written to ${skillResult.path}.` : '') +
            ' Persisted; survives restart.'
          : 'Saved to config. Restart moxxy to load the tools (no live registry was wired into the admin plugin).',
      };
    },
  });
}

export interface AddedMcpServer {
  readonly server: McpServerConfig;
  readonly toolNames: ReadonlyArray<string>;
  readonly skill: { path: string; skillName: string } | null;
  /** Set when the usage skill could not be written; the server was still added. */
  readonly skillError?: string;
}

/**
 * Add one MCP server, by the agent (`mcp_add_server`) or by the person
 * (MCP settings): connect and register its tools first, so a broken entry is
 * never written, then save it with its tool list, then write its usage skill.
 */
export async function addMcpServer(deps: AddServerToolDeps, input: AddServerInput): Promise<AddedMcpServer> {
  const { attachServer, detachServer, writeMcpUsageSkill } = deps;
  const server = validateAddServerInput(input);
  const taken = (servers: ReadonlyArray<{ name: string }>) => {
    if (!servers.some((s) => s.name === server.name)) return;
    throw new MoxxyError({
      code: 'CONFIG_INVALID',
      message:
        `mcp_add_server: an MCP server named "${server.name}" already exists. ` +
        `Use mcp_remove_server first, or pick a different name.`,
    });
  };
  taken((await readMcpConfig()).servers);
  // Hot-attach: connect + register tools BEFORE persisting. If attach fails
  // (bad URL, missing command, schema mismatch), no broken entry is written.
  const { toolNames, descriptors } = await attachServer(server);
  // Cache descriptors so the next boot registers lazy stubs without connecting.
  const stored: McpStoredServer = { ...server, cachedTools: descriptors };
  // Persist under the shared config mutex, re-checking the name against the
  // fresh read so two adds of one name cannot both land.
  try {
    await mutateMcpConfig((current) => {
      taken(current.servers);
      return { next: { servers: [...current.servers, stored] }, result: undefined };
    });
  } catch (err) {
    // Roll the live tools back so no callable tool is left without an entry.
    await detachServer(server.name).catch(() => undefined);
    throw err;
  }
  // The usage skill is best-effort: the server is added either way.
  if (input.autoSkill === false) return { server, toolNames, skill: null };
  try {
    return { server, toolNames, skill: await writeMcpUsageSkill(server, descriptors) };
  } catch (err) {
    return { server, toolNames, skill: null, skillError: err instanceof Error ? err.message : String(err) };
  }
}
