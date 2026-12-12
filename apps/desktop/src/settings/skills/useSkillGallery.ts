import { useMemo, useState } from 'react';
import type { SkillFile } from '@moxxy/desktop-ipc-contract';
import { filterSkills, splitSkills } from './skill-groups';

export interface SkillGallery {
  readonly query: string;
  readonly setQuery: (next: string) => void;
  /** The skills the search leaves, the chosen workspace's apart from the global ones. */
  readonly workspace: ReadonlyArray<SkillFile>;
  readonly global: ReadonlyArray<SkillFile>;
}

/** The gallery's search and split, so the gallery itself only draws. */
export function useSkillGallery(skills: ReadonlyArray<SkillFile>): SkillGallery {
  const [query, setQuery] = useState('');
  const { workspace, global } = useMemo(() => splitSkills(filterSkills(skills, query)), [skills, query]);
  return { query, setQuery, workspace, global };
}
