import { createHash } from 'node:crypto';
import { skillInstructions, type AgentToolOutcome, type Skill } from '@moxxy/sdk';
import { MOXXY_TOOLS_NOTE, shortDescriptions } from './agent-skills.js';
import type { McpSkill, McpSkillSource } from './mcp-server.js';

/** The names the Agent Skills format takes; Moxxy takes a few more. */
const PORTABLE_NAME = /^(?=.{1,64}$)[a-z0-9]+(-[a-z0-9]+)*$/;

/** Whether an agent that takes skills from an MCP server takes one of this name. */
export const hasPortableName = (skill: Skill): boolean => PORTABLE_NAME.test(skill.frontmatter.name);

/**
 * Moxxy's skills as the skills of its MCP server, for an agent whose own skill
 * tool opens those too. Each is one SKILL.md; the other files of a skill stay
 * where they are, in the folder its text names. `load` is Moxxy's `load_skill`
 * in the running turn: it decides, and the conversation shows which skill was read.
 */
export function mcpSkillsFrom(
  skills: ReadonlyArray<Skill>,
  load: (name: string) => Promise<AgentToolOutcome>,
  instructions: string,
): McpSkillSource {
  const descriptions = shortDescriptions(skills);
  const files = skills.map((skill, index) => fileOf(skill, descriptions[index]!));
  return {
    instructions,
    list: () => files.map(({ entry }) => entry),
    async read(uri) {
      const file = files.find(({ entry }) => entry.uri === uri);
      if (!file) return undefined;
      const outcome = await load(file.entry.frontmatter.name);
      if (!outcome.ok) throw new Error(outcome.message);
      return file.text;
    },
  };
}

function fileOf(skill: Skill, description: string): { readonly entry: McpSkill; readonly text: string } {
  const { name } = skill.frontmatter;
  const uri = `skill://${name}/SKILL.md`;
  // JSON strings are YAML too, whatever characters they hold.
  const text = `---\nname: ${JSON.stringify(name)}\ndescription: ${JSON.stringify(description)}\n---\n${MOXXY_TOOLS_NOTE}\n\n${skillInstructions(skill)}`;
  const digest = `sha256:${createHash('sha256').update(text).digest('hex')}`;
  return { text, entry: { uri, frontmatter: { name, description }, resources: [{ uri, digest, size: Buffer.byteLength(text) }] } };
}
