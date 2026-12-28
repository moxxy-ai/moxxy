import type { Skill } from './skill.js';

/** The folder of a skill saved as `<name>/SKILL.md`. A flat `<name>.md` sits beside other skills and has none of its own. */
export function skillFolder(skill: Pick<Skill, 'path'>): string | undefined {
  return /^(.+)[\\/]SKILL\.md$/.exec(skill.path)?.[1];
}

/**
 * What an agent reads when it uses a skill. A folder skill names its own files
 * by paths relative to its folder (`references/…`, `scripts/…`), so the agent
 * is told where that is; it would otherwise search the whole disk for them.
 */
export function skillInstructions(skill: Pick<Skill, 'path' | 'body'>): string {
  const folder = skillFolder(skill);
  if (!folder) return skill.body;
  return `This skill's folder: ${folder}\nA file the skill names (\`references/…\`, \`scripts/…\`) is relative to that folder.\n\n${skill.body}`;
}
