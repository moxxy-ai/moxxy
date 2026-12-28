/**
 * OpenCode's permission rules, in the words of OpenCode 1: an ordered list in
 * which the last rule matching a permission and input wins.
 */
export interface OpenCodeRule {
  readonly permission: string;
  readonly pattern: string;
  readonly action: 'allow' | 'ask' | 'deny';
}

type Action = OpenCodeRule['action'];

/** The rules of the person's OpenCode agents (`build`, `plan`, `general`), by the agent's name. */
export type AgentRules = ReadonlyMap<string, ReadonlyArray<OpenCodeRule>>;

/** Reads the rules of the `agents` named, and those of every other agent when OpenCode lists them all at once; an agent it cannot say them of is left out. */
export type ReadAgentRules = (opts: { readonly cwd: string; readonly agents: ReadonlyArray<string> }) => Promise<AgentRules>;

/** Reads the names of the person's own MCP servers that are on; `undefined` when the agent cannot say. */
export type ReadAgentMcpServers = (opts: { readonly cwd: string }) => Promise<ReadonlyArray<string> | undefined>;

/** What OpenCode 1 calls a permission OpenCode 2 has another name for. */
const OPENCODE_1_NAME: Readonly<Record<string, string>> = { shell: 'bash' };

/** The rules `opencode debug agent <name>` prints for one agent (OpenCode 1); `undefined` when it prints something else. */
export function rulesOfAgent(printed: unknown): ReadonlyArray<OpenCodeRule> | undefined {
  const { permission } = asRecord(printed);
  return Array.isArray(permission) ? permission.filter(isRule) : undefined;
}

/** The rules `opencode debug agents` prints for every agent (OpenCode 2). */
export function rulesOfAgents(printed: unknown): AgentRules {
  const rules = new Map<string, ReadonlyArray<OpenCodeRule>>();
  for (const { id, permissions } of Array.isArray(printed) ? printed.map(asRecord) : []) {
    if (typeof id !== 'string' || !Array.isArray(permissions)) continue;
    rules.set(
      id,
      permissions
        .map(asRecord)
        .map(({ action, resource, effect }) => ({ permission: OPENCODE_1_NAME[String(action)] ?? action, pattern: resource, action: effect }))
        .filter(isRule),
    );
  }
  return rules;
}

function isRule(value: unknown): value is OpenCodeRule {
  const { permission, pattern, action } = asRecord(value);
  return typeof permission === 'string' && typeof pattern === 'string' && (action === 'allow' || action === 'ask' || action === 'deny');
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

/** Permissions whose rules take an input pattern (a command, a path). */
const PATTERNED = ['edit', 'bash'] as const;
/** Permissions with one action for every input. */
const UNPATTERNED = ['webfetch', 'websearch'] as const;

/** Whether OpenCode edits files and runs commands without asking anyone. */
export function runsWithoutAsking(rules: ReadonlyArray<OpenCodeRule>): boolean {
  return PATTERNED.every((permission) => anyInput(rules, permission) === 'allow');
}

/**
 * Whether the person's own OpenCode runs without asking in `cwd`, from its
 * default `build` agent's rules; `undefined` when OpenCode cannot be asked.
 */
export async function openCodeOwnAutoApprove(cwd: string, readRules: ReadAgentRules): Promise<boolean | undefined> {
  const read = await readRules({ cwd, agents: ['build'] }).catch(() => undefined);
  const rules = read?.get('build');
  return rules ? runsWithoutAsking(rules) : undefined;
}

/**
 * The permission config that makes OpenCode ask before what it would do on its
 * own. Each permission's rules are repeated in their order with every allow
 * turned into an ask, so what the person denied stays denied. Given as the
 * agent's own permissions, they come after every other rule and win.
 */
export function askingRules(rules: ReadonlyArray<OpenCodeRule>): Record<string, Action | Record<string, Action>> {
  const config: Record<string, Action | Record<string, Action>> = {};
  for (const permission of PATTERNED) {
    const patterns = new Map<string, Action>();
    for (const rule of rules) {
      if (rule.permission !== permission && !(rule.pattern === '*' && matches(rule.permission, permission))) continue;
      // An earlier rule for the same pattern never wins over this one.
      patterns.delete(rule.pattern);
      patterns.set(rule.pattern, asked(rule.action));
    }
    if (!patterns.has('*')) patterns.set('*', 'ask');
    config[permission] = Object.fromEntries(patterns);
  }
  for (const permission of UNPATTERNED) config[permission] = asked(anyInput(rules, permission) ?? 'allow');
  return config;
}

/**
 * `OPENCODE_CONFIG_CONTENT` for an OpenCode that asks: the permissions of each
 * agent, nothing written to disk. Inline config the person already passes is
 * kept; its rules are already among those read, so these permissions replace
 * them. OpenCode 2 reads this form too, as its own older one.
 */
export function askingConfig(rules: AgentRules, inline?: string): string {
  let config: { agent?: Record<string, Record<string, unknown>> } & Record<string, unknown> = {};
  try {
    const parsed: unknown = inline ? JSON.parse(inline) : {};
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) config = parsed as typeof config;
  } catch {
    // OpenCode skips inline config it cannot read; so does Moxxy.
  }
  const agents = { ...config.agent };
  for (const [agent, own] of rules) agents[agent] = { ...agents[agent], permission: askingRules(own) };
  return JSON.stringify({ ...config, agent: agents });
}

/**
 * Whether an ask is OpenCode's `external_directory`, which it puts to the
 * person even on its defaults: about a file it names the parent folder
 * (`parentDir`), about a command the folders (`directories`).
 */
export function asksOutsideProject(rawInput: unknown): boolean {
  const { parentDir, directories } = asRecord(rawInput);
  return typeof parentDir === 'string' || Array.isArray(directories);
}

/** The action for an input no narrower rule names. */
function anyInput(rules: ReadonlyArray<OpenCodeRule>, permission: string): Action | undefined {
  return rules.findLast((rule) => rule.pattern === '*' && matches(rule.permission, permission))?.action;
}

function asked(action: Action): Action {
  return action === 'allow' ? 'ask' : action;
}

function matches(pattern: string, name: string): boolean {
  if (!pattern.includes('*')) return pattern === name;
  const source = pattern.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
  return new RegExp(`^${source}$`).test(name);
}
