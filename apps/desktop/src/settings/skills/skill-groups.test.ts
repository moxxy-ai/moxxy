import { describe, expect, it } from 'vitest';
import type { SkillFile } from '@moxxy/desktop-ipc-contract';
import { filterSkills, groupSkills, skillKey, skillSourceLabel } from './skill-groups';

const own: SkillFile = { name: 'own.md', editable: true, description: 'Mine' };
const ws: SkillFile = { name: 'local/SKILL.md', editable: false, scope: 'workspace' };
const wsAgents: SkillFile = { name: 'local/SKILL.md', editable: false, scope: 'workspace', source: 'agents' };
const homeClaude: SkillFile = { name: 'deploy/SKILL.md', editable: false, source: 'claude' };

describe('groupSkills', () => {
  it('puts the workspace first and names both groups', () => {
    expect(groupSkills([own, ws, homeClaude]).map((g) => [g.title, g.skills.length])).toEqual([
      ['This workspace', 1],
      ['Global', 2],
    ]);
  });

  it('keeps one unnamed group while there is no workspace skill', () => {
    expect(groupSkills([own])).toEqual([{ key: 'global', skills: [own] }]);
  });

  it('leaves no group for no skills', () => {
    expect(groupSkills([])).toEqual([]);
  });
});

describe('filterSkills', () => {
  it('matches the shown name or the description', () => {
    expect(filterSkills([own, ws], 'LOCAL')).toEqual([ws]);
    expect(filterSkills([own, ws], 'mine')).toEqual([own]);
    expect(filterSkills([own, ws], '  ')).toEqual([own, ws]);
  });
});

describe('skillSourceLabel', () => {
  it('names the folder relative to the workspace or the home', () => {
    expect(skillSourceLabel(own)).toBeUndefined();
    expect(skillSourceLabel(ws)).toBe('.moxxy/skills');
    expect(skillSourceLabel(wsAgents)).toBe('.agents/skills');
    expect(skillSourceLabel(homeClaude)).toBe('~/.claude/skills');
  });
});

describe('skillKey', () => {
  it('tells the same file name apart in different folders', () => {
    expect(new Set([ws, wsAgents, homeClaude].map(skillKey)).size).toBe(3);
  });
});
