import type { SkillFile } from '@moxxy/desktop-ipc-contract';
import { skillDisplayName } from './skill-name';

export interface SkillGroup {
  readonly key: 'workspace' | 'global';
  /** Shown only when the workspace has skills of its own; one unnamed group otherwise. */
  readonly title?: string;
  readonly skills: ReadonlyArray<SkillFile>;
}

/** Skills whose name or description holds the query (case-insensitive); all of them for an empty query. */
export function filterSkills(skills: ReadonlyArray<SkillFile>, query: string): ReadonlyArray<SkillFile> {
  const q = query.trim().toLowerCase();
  if (!q) return skills;
  return skills.filter(
    (sk) => skillDisplayName(sk.name).toLowerCase().includes(q) || (sk.description?.toLowerCase().includes(q) ?? false),
  );
}

/** The workspace's own skills first, then the global ones; empty groups are left out. */
export function groupSkills(skills: ReadonlyArray<SkillFile>): ReadonlyArray<SkillGroup> {
  const workspace = skills.filter((sk) => sk.scope === 'workspace');
  const global = skills.filter((sk) => sk.scope !== 'workspace');
  if (workspace.length === 0) return global.length > 0 ? [{ key: 'global', skills: global }] : [];
  return [
    { key: 'workspace', title: 'This workspace', skills: workspace },
    ...(global.length > 0 ? [{ key: 'global' as const, title: 'Global', skills: global }] : []),
  ];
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
