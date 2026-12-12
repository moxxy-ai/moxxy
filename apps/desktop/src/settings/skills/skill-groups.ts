import type { SkillFile } from '@moxxy/desktop-ipc-contract';
import { skillDisplayName } from './skill-name';

/** Skills whose name or description holds the query (case-insensitive); all of them for an empty query. */
export function filterSkills(skills: ReadonlyArray<SkillFile>, query: string): ReadonlyArray<SkillFile> {
  const q = query.trim().toLowerCase();
  if (!q) return skills;
  return skills.filter(
    (sk) => skillDisplayName(sk.name).toLowerCase().includes(q) || (sk.description?.toLowerCase().includes(q) ?? false),
  );
}

/** The chosen workspace's own skills apart from the global ones. */
export function splitSkills(skills: ReadonlyArray<SkillFile>): {
  readonly workspace: ReadonlyArray<SkillFile>;
  readonly global: ReadonlyArray<SkillFile>;
} {
  return {
    workspace: skills.filter((sk) => sk.scope === 'workspace'),
    global: skills.filter((sk) => sk.scope !== 'workspace'),
  };
}

/** The folder a skill comes from, when it is not `~/.moxxy/skills`: `.agents/skills` in the workspace, `~/.claude/skills` in the home. */
export function skillSourceLabel(skill: Pick<SkillFile, 'scope' | 'source'>): string | undefined {
  const folder = skill.source === 'claude' ? '.claude/skills' : skill.source === 'agents' ? '.agents/skills' : '.moxxy/skills';
  if (skill.scope === 'workspace') return folder;
  return skill.source ? `~/${folder}` : undefined;
}

/** Unique across groups: the same file name can sit in several folders. */
export function skillKey(skill: Pick<SkillFile, 'name' | 'scope' | 'source'>): string {
  return `${skill.scope ?? 'global'}:${skill.source ?? 'moxxy'}:${skill.name}`;
}
