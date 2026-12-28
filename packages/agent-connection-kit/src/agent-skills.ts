import { skillInstructions, skillsWithinReach, type AgentToolOutcome, type SharedSkillFolder, type Skill, type SkillScope } from '@moxxy/sdk';
import type { McpCallResult, McpTool } from './mcp-server.js';

/** Moxxy's own tool that reads a skill; the agent calls it under the same name. */
export const LOAD_SKILL = 'load_skill';

/** Claude Code cuts a tool description at 2048 characters (4096 from 2.1.296); the list stays under that. */
const DESCRIPTION_LIMIT = 2000;
/** The room for a list elsewhere (the tool's input, the server's instructions), which no agent cuts; about 2,000 tokens at most. */
const LONG_LIST_LIMIT = 8000;
/**
 * Claude Code defers MCP tools behind its tool search: the model sees only a
 * name until it searches, so it never reads the skill list. This hint loads the
 * one skill tool with its description; the other agents ignore it. Claude Code
 * keeps the description it read at start for the whole conversation, hence the
 * pointer at the current list in the intro.
 */
export const LOAD_UPFRONT = { 'anthropic/alwaysLoad': true } as const;
const ENTRY_LIMIT = 160;
/** With very many skills each is described in fewer words, down to about its name. */
const ENTRY_MINIMUM = 40;
/** The project's skills first: with many skills, the first ones are the ones an agent reads best. */
const SCOPE_ORDER: ReadonlyArray<SkillScope> = ['project', 'user', 'plugin', 'builtin'];

/** Stands before a skill's own text. */
export const MOXXY_TOOLS_NOTE = "The Moxxy tools this skill names are the ones Moxxy's MCP server gives you.";

const INTRO =
  "Read one of the person's Moxxy skills: a playbook they keep in Moxxy for a kind of task. " +
  'When their request matches one listed here, call this with its name first and follow the instructions it returns. ' +
  'Your own skills are not here: open those with your own skill tool. ' +
  'Skills added later are not listed yet: if the person names one you do not see, call this with no name for the current list.';

/**
 * The Moxxy skills an agent is offered: the person's own (the project's and
 * their user folder's, synthesized ones too), those of a plugin the person
 * installed, and the skill of a Moxxy feature (Moxxy Browser, Computer Use: the
 * skills that carry a label). One that names tools comes only while the agent
 * is lent some of them. Moxxy's other built-in skills, and those of its own
 * plugins, stay out: the agent has its own. The person's or a plugin's skill named like one of the agent's own is left
 * to the agent's, and so is one from a shared `.agents/skills` / `.claude/skills` folder the agent reads itself.
 */
export function skillsForAgent(
  skills: ReadonlyArray<Skill>,
  lentToolNames: ReadonlyArray<string>,
  ownSkillNames: ReadonlyArray<string>,
  /** The shared skill folders the agent reads itself (Claude Code `claude`, Codex `agents`, OpenCode both). */
  readsFolders: ReadonlyArray<SharedSkillFolder>,
): Skill[] {
  const own = new Set(ownSkillNames.map((name) => name.toLowerCase()));
  const offered = skills.filter((skill) => {
    // A skill from a folder the agent reads itself would be listed twice.
    if (skill.sharedFolder && readsFolders.includes(skill.sharedFolder)) return false;
    const agentHasOne = own.has(skill.frontmatter.name.toLowerCase());
    if (skill.scope === 'project' || skill.scope === 'user') return !agentHasOne;
    const withinReach = skillsWithinReach([skill], lentToolNames).length === 1;
    if (skill.plugin !== undefined && !skill.plugin.startsWith('@moxxy/')) return withinReach && !agentHasOne;
    // It is about the Moxxy tools the agent is lent; the agent's own of that name is about the agent's (OpenCode's `browser`).
    return skill.frontmatter.label !== undefined && (skill.frontmatter['allowed-tools'] ?? []).length > 0 && withinReach;
  });
  return offered.sort((a, b) => SCOPE_ORDER.indexOf(a.scope) - SCOPE_ORDER.indexOf(b.scope));
}

/**
 * The skills Moxxy has as well but leaves to the agent's own: not listed, so
 * they are not there twice, yet read out when the agent looks for one here. It
 * sees its own skills and Moxxy's side by side and at times asks in the wrong place.
 */
export function skillsLeftToAgent(skills: ReadonlyArray<Skill>, lentToolNames: ReadonlyArray<string>, offered: ReadonlyArray<Skill>): Skill[] {
  return skillsForAgent(skills, lentToolNames, [], []).filter((skill) => !offered.includes(skill));
}

/** The tool through which the agent reads the offered skills. It names every one of them: what its description cannot hold stands in its input. */
export function skillTool(offered: ReadonlyArray<Skill>): McpTool | undefined {
  if (offered.length === 0) return undefined;
  const entries = offered.map((skill) => entryOf(skill, ENTRY_LIMIT));
  const intro = `${INTRO}\n\nSkills:`;
  const inDescription = listed(entries, DESCRIPTION_LIMIT - intro.length, (rest) => `- and ${rest} more, listed under \`name\`.`);
  return {
    name: LOAD_SKILL,
    description: intro + inDescription.text,
    inputSchema: {
      type: 'object',
      properties: { name: { type: 'string', description: `The name of the skill, as listed. Leave it out for the full list.${restOf(offered.slice(inDescription.count))}` } },
    },
    _meta: LOAD_UPFRONT,
  };
}

/** The same skills for the instructions of Moxxy's MCP server, for an agent that puts those in its prompt but not the tools. */
export function skillsNote(offered: ReadonlyArray<Skill>): string | undefined {
  return offered.length === 0 ? undefined : `About its \`${LOAD_SKILL}\` tool: ${INTRO}\n\nSkills:${roomForAll(offered, LONG_LIST_LIMIT)}`;
}

const REST_INTRO = ' The skills the description has no room for:';

/** The skills after those of the description. */
function restOf(rest: ReadonlyArray<Skill>): string {
  return rest.length === 0 ? '' : REST_INTRO + roomForAll(rest, LONG_LIST_LIMIT - REST_INTRO.length - 100);
}

/** The characters each of `count` skills gets, its name included, when they share `room`. */
const roomForEach = (count: number, room: number): number => Math.min(ENTRY_LIMIT, Math.max(ENTRY_MINIMUM, Math.floor(room / count) - 1));

/** Each skill with a description as long as a list of them all allows, for an agent that makes the list itself. */
export function withShortDescriptions(skills: ReadonlyArray<Skill>): ReadonlyArray<readonly [skill: Skill, description: string]> {
  const each = roomForEach(skills.length, LONG_LIST_LIMIT);
  // One that has no room left beside its name is described by the name.
  return skills.map((skill) => [skill, entryOf(skill, each).slice(`- ${skill.frontmatter.name}: `.length).trim() || skill.frontmatter.name]);
}

/** Each skill described as far as the room for all of them allows. */
function roomForAll(skills: ReadonlyArray<Skill>, room: number): string {
  const each = roomForEach(skills.length, room);
  return listed(skills.map((skill) => entryOf(skill, each)), room, (left) => `- and ${left} more: call this with no name for the full list.`).text;
}

/** As many entries as `room` holds, each on its own line, and a last line that says how many are left. */
function listed(entries: ReadonlyArray<string>, room: number, more: (rest: number) => string): { readonly text: string; readonly count: number } {
  let text = '';
  for (const [index, entry] of entries.entries()) {
    const note = `\n${more(entries.length - index)}`;
    const last = index === entries.length - 1;
    if (text.length + entry.length + 1 + (last ? 0 : note.length) > room) return { text: text + note, count: index };
    text += `\n${entry}`;
  }
  return { text, count: entries.length };
}

/** What the agent gets when it calls the skill tool: an offered skill, or one left to the agent, read by Moxxy's own load_skill in the turn. */
export async function readSkill(
  offered: ReadonlyArray<Skill>,
  input: unknown,
  load: (name: string) => Promise<AgentToolOutcome>,
  leftToAgent: ReadonlyArray<Skill> = [],
): Promise<McpCallResult> {
  const name = (input as { name?: unknown } | null)?.name;
  if (typeof name !== 'string' || name.trim() === '') return { content: [{ type: 'text', text: fullList(offered) }] };
  const skill = [...offered, ...leftToAgent].find((entry) => entry.frontmatter.name === name.trim());
  if (!skill) {
    const known = offered.map((entry) => entry.frontmatter.name).join(', ');
    return { content: [{ type: 'text', text: `No Moxxy skill is named "${name}". If it is one of your own skills, open it with your own skill tool. The Moxxy skills are: ${known}.` }], isError: true };
  }
  const outcome = await load(skill.frontmatter.name);
  if (!outcome.ok) return { content: [{ type: 'text', text: outcome.message }], isError: true };
  const body = (outcome.output as { body?: unknown } | null)?.body;
  const text = typeof body === 'string' ? body : skillInstructions(skill);
  return {
    content: [
      {
        type: 'text',
        text: `# ${skill.frontmatter.name}\n\n${MOXXY_TOOLS_NOTE}\n\n${text}`,
      },
    ],
  };
}

/** Whether two offers read the same to the agent: the same skills, described the same. */
export function sameSkills(a: ReadonlyArray<Skill>, b: ReadonlyArray<Skill>): boolean {
  const signature = (skills: ReadonlyArray<Skill>) => JSON.stringify(skills.map((skill) => [skill.frontmatter.name, skill.frontmatter.description]));
  return signature(a) === signature(b);
}

function fullList(offered: ReadonlyArray<Skill>): string {
  return `Skills:\n${offered.map((skill) => `- ${skill.frontmatter.name}: ${skill.frontmatter.description}`).join('\n')}`;
}

function entryOf(skill: Skill, limit: number): string {
  const name = `- ${skill.frontmatter.name}`;
  // One line each, whatever line breaks the description has.
  const line = `${name}: ${skill.frontmatter.description.replace(/\s+/g, ' ')}`;
  if (line.length <= limit) return line;
  // The name is what the agent calls the skill by: it stays whole.
  return name.length + 10 > limit ? name : `${line.slice(0, limit - 1)}…`;
}
