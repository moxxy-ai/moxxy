import { randomUUID } from 'node:crypto';
import {
  SAY_FIRST_NOTE,
  SELF_REFERENCE_NOTE,
  toolOutputForModel,
  zodToJsonSchema,
  type AgentStepHost,
  type AgentToolOutcome,
  type Skill,
  type ToolDef,
} from '@moxxy/sdk';
import { LOAD_SKILL, readSkill, skillsNote, skillTool } from './agent-skills.js';
import type { LentWorkingPictures } from './lent-pictures.js';
import type { McpCallResult, McpContent, McpTool, McpToolHandler } from './mcp-server.js';
import { hasPortableName, mcpSkillsFrom } from './mcp-skills.js';
import { CALL_TOOL, DESCRIBE_TOOLS, FIND_TOOLS, callCatalogTool, catalogTools, isCatalogTool } from './tool-catalog.js';

/** A Moxxy tool result as an MCP tool result: what the model would see, pixels included. */
export function toMcpResult(outcome: AgentToolOutcome): McpCallResult {
  if (!outcome.ok) return { content: [{ type: 'text', text: outcome.message }], isError: true };
  const { text, images } = toolOutputForModel(outcome.output);
  const content: McpContent[] = [{ type: 'text', text }, ...images.map((image): McpContent => ({ type: 'image', data: image.data, mimeType: image.mediaType }))];
  return { content };
}

export function mcpToolsFrom(tools: ReadonlyArray<ToolDef>): McpTool[] {
  return tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    inputSchema: tool.inputJsonSchema ?? zodToJsonSchema(tool.inputSchema),
  }));
}

const NO_TURN = 'No Moxxy turn is running, so the tool cannot run now.';

const ABOUT_MOXXY =
  'Moxxy is the app the person talks to you through. The tools of this server are its own: each runs in the ' +
  "person's Moxxy conversation, asks them first when their Moxxy settings say so, and shows in their chat.";

const ABOUT_BROWSER =
  "The browser_* tools drive Moxxy's browser. In the Moxxy desktop app its pages open in the browser panel next " +
  'to the chat, where the person watches you work and can take over; outside the desktop it is a browser with no ' +
  'window. It opens public http(s) pages. A page on this computer, such as an app you are building on ' +
  'localhost:5173, opens only after the person allows that exact address and port through browser_allow_site; ' +
  'other private addresses never open. Use it when seeing or acting on ' +
  'a real page helps, such as checking a site or filling in a form for the person. Whether to use it or your own ' +
  'tools is your choice.';

const ABOUT_CATALOG =
  `Moxxy's tools are reached through three of them: ${FIND_TOOLS} lists them by group and finds one by what it does, ` +
  `${DESCRIBE_TOOLS} shows a tool's input, and ${CALL_TOOL} runs it.`;

/** For an agent that reaches the tools of an MCP server through its own `execute`, under the name the server has in its session. */
const aboutExecute = (namespace: string): string =>
  `They may not be in your list of tools: then they are inside your \`execute\` tool, as \`await tools.${namespace}.<name>({...})\`, ` +
  `and \`search({ query: "<name>", namespace: "${namespace}" })\` there shows what each takes. When a message asks for one of ` +
  'them by name, such as `goal_complete` or `ask_user`, call it that way. In plan mode, first read the files the plan is about, ' +
  'then hand it over through `plan_complete` instead of writing it as a message.';

/** For an agent that lists Moxxy's skills with its own (see mcp-skills.ts). */
const aboutOwnSkillTool = (namespace: string): string =>
  `The person's Moxxy skills are among your own skills, as \`${namespace}:<name>\`: open them with your own skill tool.`;

/** The only two of Moxxy's own rules a vendor agent gets: how she speaks of herself, and a first sentence before the tools. */
const AGENT_RULES = [SELF_REFERENCE_NOTE, SAY_FIRST_NOTE].join('\n\n');

/** The same rules for the first message of a session, when the agent does not put an MCP server's instructions in its prompt. */
export const AGENT_RULES_NOTE =
  'Moxxy is the app the person writes to you through. Two rules hold for this whole conversation; there is no need to bring them up.\n\n' +
  AGENT_RULES;

export function moxxyInstructions(toolNames: ReadonlyArray<string>, catalog = false, executeNamespace?: string): string {
  const browser = toolNames.some((name) => name.startsWith('browser_'));
  const about = executeNamespace === undefined ? ABOUT_MOXXY : `${ABOUT_MOXXY} ${aboutExecute(executeNamespace)}`;
  return [about, AGENT_RULES, ...(catalog ? [ABOUT_CATALOG] : []), ...(browser ? [ABOUT_BROWSER] : [])].join('\n\n');
}

export interface MoxxyToolsOptions {
  /**
   * Lend the tools behind `find_tools` / `describe_tools` / `call_tool`, so
   * their full descriptions are not sent with every request (see tool-catalog.ts).
   */
  readonly catalog?: boolean;
  /** Told about every working screenshot a tool returns, for an agent that reports them again (see lent-pictures.ts). */
  readonly lentPictures?: LentWorkingPictures;
  /**
   * The name of Moxxy's server inside the agent's `execute` tool, for an agent that reaches MCP tools
   * through it. Its prompt holds the server's instructions but not the tools, so the instructions say
   * how to call them and name the skills too. When it takes skills from an MCP server, it gets them
   * that way instead (see mcp-skills.ts).
   */
  readonly executeNamespace?: string;
  /** The skills the agent has itself and Moxxy too: not listed, read out when it asks for one here (see agent-skills.ts). */
  readonly leftToAgent?: ReadonlyArray<Skill>;
}

/**
 * The MCP handler for one turn: the agent calls a Moxxy tool and the turn runs
 * it through the permission flow. MCP calls carry no id, so each gets its own.
 * Agents read the list once, so it holds every tool of the conversation and
 * stays the same between modes; the turn refuses what its mode does not offer.
 * The `skills` offered to the agent come as one more tool, `load_skill`.
 */
export function moxxyToolsHandler(
  tools: ReadonlyArray<ToolDef>,
  host: Pick<AgentStepHost, 'runTool'>,
  skills: ReadonlyArray<Skill> = [],
  options: MoxxyToolsOptions = {},
): McpToolHandler {
  const skill = skillTool(skills);
  const lent = options.catalog ? catalogTools(tools) : mcpToolsFrom(tools);
  const listed = skill ? [...lent, skill] : lent;
  const run = async (name: string, input: unknown) => {
    const outcome = await host.runTool({ callId: `mcp_${randomUUID()}`, name, input });
    if (outcome.ok) options.lentPictures?.note(outcome.output);
    return outcome;
  };
  const about = moxxyInstructions([...tools.map((tool) => tool.name), ...(skill ? [skill.name] : [])], options.catalog && lent.length > 0, options.executeNamespace);
  const loadSkill = (name: string) => run(LOAD_SKILL, { name });
  const namespace = options.executeNamespace;
  const [portable, others] = [skills.filter(hasPortableName), skills.filter((entry) => !hasPortableName(entry))];
  const told = (...parts: ReadonlyArray<string | undefined>) => [about, ...parts].filter(Boolean).join('\n\n');
  return {
    instructions: namespace === undefined ? about : told(skillsNote(skills)),
    ...(namespace === undefined
      ? {}
      : { skills: mcpSkillsFrom(portable, loadSkill, told(portable.length > 0 ? aboutOwnSkillTool(namespace) : undefined, skillsNote(others))) }),
    list: () => listed,
    call: async (name, input) => {
      if (skill && name === LOAD_SKILL) return readSkill(skills, input, loadSkill, options.leftToAgent);
      if (options.catalog && isCatalogTool(name)) return callCatalogTool(tools, name, input, run, toMcpResult);
      return toMcpResult(await run(name, input));
    },
  };
}

/** Between turns: the same list, so an agent that reads it then sees no change, and every call refused. */
export function idleToolsHandler(tools: ReadonlyArray<ToolDef>, skills: ReadonlyArray<Skill> = [], options: MoxxyToolsOptions = {}): McpToolHandler {
  return moxxyToolsHandler(tools, { runTool: async () => ({ ok: false, message: NO_TURN }) }, skills, options);
}

/** A server name as agents compare it: case aside, and characters other than letters, digits, `_` and `-` as `_` (OpenCode's tool names). */
export const mcpServerKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9_-]/g, '_');
/** Moxxy names an MCP server's tools `mcp__<server>__<tool>`. */
const MCP_TOOL = /^mcp__(.+?)__/;

export function toolServerKey(toolName: string): string | undefined {
  const server = MCP_TOOL.exec(toolName)?.[1];
  return server === undefined ? undefined : mcpServerKey(server);
}

/**
 * The tools to lend without those of an MCP server the agent has itself: a
 * server set up both in Moxxy and in the agent would otherwise reach it twice.
 */
export function withoutOwnMcpServers(tools: ReadonlyArray<ToolDef>, ownServers: ReadonlyArray<string>): ToolDef[] {
  const own = new Set(ownServers.map(mcpServerKey));
  return tools.filter((tool) => {
    const server = toolServerKey(tool.name);
    return server === undefined || !own.has(server);
  });
}

/** Whether two tool lists name the same tools, whatever their order. */
export function sameToolNames(a: ReadonlyArray<ToolDef>, b: ReadonlyArray<ToolDef>): boolean {
  const names = (tools: ReadonlyArray<ToolDef>) => tools.map((tool) => tool.name).sort().join('\n');
  return names(a) === names(b);
}

