import { defaultSharedUserSkillsDirs, type SharedSkillDir } from '@moxxy/core';
import type { MoxxyConfig } from '@moxxy/config';

/**
 * The home `~/.claude/skills` and `~/.agents/skills` folders, only when the
 * config turns them on (`skills.includeHomeFolders`). They belong to Claude
 * Code and Codex and can hold many skills, each one costing prompt space.
 */
export function homeSharedSkillDirs(skills: MoxxyConfig['skills']): SharedSkillDir[] {
  return skills?.includeHomeFolders === true ? defaultSharedUserSkillsDirs() : [];
}
