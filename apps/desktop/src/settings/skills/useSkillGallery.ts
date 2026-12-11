import { useMemo, useState } from 'react';
import type { SkillFile } from '@moxxy/desktop-ipc-contract';
import { filterSkills, groupSkills, type SkillGroup } from './skill-groups';

export interface SkillGallery {
  readonly query: string;
  readonly setQuery: (next: string) => void;
  /** The skills the search leaves, grouped workspace-first; empty when nothing matches. */
  readonly groups: ReadonlyArray<SkillGroup>;
}

/** The gallery's search and grouping, so the gallery itself only draws. */
export function useSkillGallery(skills: ReadonlyArray<SkillFile>): SkillGallery {
  const [query, setQuery] = useState('');
  const groups = useMemo(() => groupSkills(filterSkills(skills, query)), [skills, query]);
  return { query, setQuery, groups };
}
