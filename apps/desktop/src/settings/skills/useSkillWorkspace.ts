import { useEffect, useState } from 'react';
import { api } from '@moxxy/client-core';
import type { SkillFile } from '@moxxy/desktop-ipc-contract';

/** A workspace the Skills view can show the skills of. */
export interface SkillWorkspaceOption {
  readonly id: string;
  readonly name: string;
  readonly cwd: string;
}

export interface SkillWorkspaceState {
  readonly options: ReadonlyArray<SkillWorkspaceOption>;
  /** The workspace whose skills are listed; the active one until another is picked. */
  readonly selectedId: string | null;
  readonly select: (id: string) => void;
  /** The global skills plus the chosen workspace's own. */
  readonly skills: ReadonlyArray<SkillFile>;
}

/**
 * Owns which workspace the Skills view shows and reads its skill list.
 * `changed` is the settings skill list: a new one (a skill saved, deleted or
 * the home folders switched) reads the list again.
 */
export function useSkillWorkspace(changed: ReadonlyArray<SkillFile>): SkillWorkspaceState {
  const [options, setOptions] = useState<ReadonlyArray<SkillWorkspaceOption>>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [skills, setSkills] = useState<ReadonlyArray<SkillFile>>(changed);

  useEffect(() => {
    let current = true;
    void api()
      .invoke('desks.list')
      .then(({ desks, activeId }) => {
        if (!current) return;
        setOptions(desks.map(({ id, name, cwd }) => ({ id, name, cwd })));
        setSelectedId((picked) => picked ?? activeId ?? desks[0]?.id ?? null);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, []);

  useEffect(() => {
    if (selectedId === null) return;
    let current = true;
    void api()
      .invoke('settings.skills', { workspaceId: selectedId })
      .then((list) => {
        if (current) setSkills(list);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [selectedId, changed]);

  return { options, selectedId, select: setSelectedId, skills: selectedId === null ? changed : skills };
}
