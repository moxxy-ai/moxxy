/**
 * OpenCode's side of choosing which copy of an MCP server a chat uses: the
 * servers OpenCode has itself, and how one is hidden for a chat. The rule
 * itself lives in the agent connection kit (`routeMcpServers`).
 *
 * OpenCode says nothing of how its servers do over ACP, and OpenCode 2's
 * `opencode acp` runs a private server with no API, so its servers count as
 * working: Moxxy's copy is lent where the person chose it, not by itself.
 */

type Entry = { readonly enabled?: unknown; readonly disabled?: unknown } | null;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isOn = (entry: Entry) => entry?.enabled !== false && entry?.disabled !== true;
/** Keys of OpenCode 2's `mcp` that are not servers. */
const MCP_SETTINGS = new Set(['servers', 'timeout']);

/**
 * The names of OpenCode's own servers that are on, from `opencode debug config`:
 * OpenCode 1 prints the merged config, OpenCode 2 each config file it read in
 * order (a later file overriding an earlier one; checked with 2.4.2), servers
 * under `mcp.servers` (off with `disabled`) or, the older way, under `mcp`
 * (off with `enabled: false`). Undefined when the output is neither.
 */
export function openCodeMcpServersFrom(output: unknown): string[] | undefined {
  if (isObject(output)) return Object.entries(isObject(output.mcp) ? output.mcp : {}).flatMap(([name, entry]) => (isOn(entry as Entry) ? [name] : []));
  if (!Array.isArray(output)) return undefined;
  const servers = new Map<string, boolean>();
  for (const layer of output as Array<{ readonly info?: { readonly mcp?: unknown } } | null>) {
    const mcp = layer?.info?.mcp;
    if (!isObject(mcp)) continue;
    for (const [name, entry] of Object.entries(isObject(mcp.servers) ? mcp.servers : {})) servers.set(name, isOn(entry as Entry));
    for (const [name, entry] of Object.entries(mcp)) if (!MCP_SETTINGS.has(name) && isObject(entry)) servers.set(name, isOn(entry as Entry));
  }
  return [...servers].flatMap(([name, on]) => (on ? [name] : []));
}

/**
 * The inline config (`OPENCODE_CONFIG_CONTENT`) with each `hidden` server off
 * for this OpenCode only, nothing written to its config. Each is a whole entry:
 * OpenCode 2 drops an inline entry that only says it is off (checked with 2.4.2).
 */
export function withHiddenMcpServers(inline: string | undefined, hidden: ReadonlyArray<string>): string | undefined {
  if (hidden.length === 0) return inline;
  let config: Record<string, unknown> = {};
  try {
    const parsed: unknown = inline ? JSON.parse(inline) : {};
    if (isObject(parsed)) config = parsed;
  } catch {
    // OpenCode skips inline config it cannot read; so does Moxxy.
  }
  const mcp = isObject(config.mcp) ? config.mcp : {};
  const off = Object.fromEntries(hidden.map((name) => [name, { type: 'local', command: ['true'], enabled: false }]));
  return JSON.stringify({ ...config, mcp: { ...mcp, ...off } });
}
