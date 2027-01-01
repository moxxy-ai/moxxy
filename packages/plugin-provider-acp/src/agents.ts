import type { SessionVerdict } from '@moxxy/agent-connection-kit';
import type { SharedSkillFolder } from '@moxxy/sdk';
import { MOXXY_MCP_SERVER, OPENCODE_DEFAULT_MODEL, OPENCODE_PROVIDER_ID } from './constants.js';
import { openCodeSavedSession, type SessionLookup } from './opencode-saved-session.js';

/** What differs between agents that speak ACP. */
export interface AcpAgentSpec {
  readonly providerId: string;
  /** The agent's name in messages ("OpenCode stopped."). */
  readonly label: string;
  readonly defaultModel: string;
  /** The name Moxxy's MCP server has in the agent's session. */
  readonly mcpServerName: string;
  /** How the agent names a tool of Moxxy's MCP server: those calls are recorded by Moxxy when it runs them. */
  readonly moxxyToolPrefix: string;
  /** Lend the searchable tool catalog instead of sending every schema to the agent. */
  readonly catalog?: boolean;
  /**
   * Send Moxxy's two rules (`AGENT_RULES_NOTE`) beside the first message of a session, for an agent
   * that does not put the instructions of an MCP server in its prompt.
   */
  readonly rulesWithFirstMessage?: boolean;
  /** The agent reaches the tools of an MCP server through its own `execute`, so the server's instructions say how and name the Moxxy skills. */
  readonly toolsThroughExecute?: boolean;
  /** The agent can have work it never lists (commands, timers it set), so its chat counts as in use as long as it runs. */
  readonly hidesBackgroundWork?: boolean;
  /**
   * The agent says how a command it left running ended with a later update of
   * its call, also between turns, and then goes on by itself. It closes each of
   * its steps with a `usage_update`, sent just before the calls of that step,
   * and gives each message an id of its own.
   */
  readonly saysHowCommandsEnd?: boolean;
  /** A mode in which the agent delegates permissions to its ACP client. */
  readonly interactiveMode?: string;
  /** Moxxy tools the agent has its own of, so they are not lent over MCP; the person's Moxxy skills come as a `load_skill` of their own. */
  readonly ownTools: ReadonlySet<string>;
  /** What the person runs to sign the agent in to a model provider. */
  readonly loginCommand: string;
  /** The shared skill folders the agent reads itself, so Moxxy does not offer their skills again. */
  readonly skillFolders: ReadonlyArray<SharedSkillFolder>;
  /**
   * What became of a session the agent failed to load, from its error; `lookUp` asks the HTTP API of
   * OpenCode 1 for the session. An agent without this keeps every session: none is replaced unasked.
   */
  readonly savedSession?: (error: unknown, sessionId: string, lookUp?: () => Promise<SessionLookup | undefined>) => Promise<SessionVerdict>;
}

/**
 * OpenCode (`opencode acp`). It has its own file, shell, web-fetch, todo,
 * skill and sub-agent tools. It has no question tool over ACP, no plan hand-off
 * and no goal, so Moxxy lends `ask_user`, `plan_complete` and the goal tools,
 * and `recall`, which searches Moxxy's record of the whole conversation.
 */
export const OPENCODE_AGENT: AcpAgentSpec = {
  providerId: OPENCODE_PROVIDER_ID,
  label: 'OpenCode',
  defaultModel: OPENCODE_DEFAULT_MODEL,
  mcpServerName: MOXXY_MCP_SERVER,
  moxxyToolPrefix: `${MOXXY_MCP_SERVER}_`,
  ownTools: new Set([
    'Read', 'Edit', 'Write', 'Bash', 'Grep', 'Glob', 'Sleep', 'Wait', 'StopJob',
    'web_fetch', 'session_recall',
    'load_skill', 'reload_skills', 'synthesize_skill', 'load_tool',
  ]),
  loginCommand: 'opencode auth login',
  // opencode.ai/docs/tools: OpenCode 2 reaches MCP tools through its `execute`; only the server's instructions are in the prompt.
  toolsThroughExecute: true,
  // opencode.ai/docs/skills: `.claude/skills` and `.agents/skills`, global and project.
  skillFolders: ['claude', 'agents'],
  savedSession: openCodeSavedSession,
};
