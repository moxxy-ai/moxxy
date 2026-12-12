/**
 * SkillGallery renderer tests:
 *   1. Cards render one per skill (name + description).
 *   2. Typing in the shared SearchBox filters the cards by name/description,
 *      and a non-matching query shows the empty-match note.
 *
 * Guards the t1-searchbox dedup: the search row is now the shared SearchBox
 * primitive, so the filter must keep working through it.
 */

import { describe, expect, it } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { SkillFile } from '@moxxy/desktop-ipc-contract';
import { SkillGallery } from './SkillGallery';

const SKILLS: ReadonlyArray<SkillFile> = [
  { name: 'web-research', editable: true, description: 'Search the web and synthesize.' },
  { name: 'invoice-parser', editable: true, description: 'Extract line items from PDFs.' },
];

function renderGallery(skills: ReadonlyArray<SkillFile> = SKILLS): void {
  render(
    <SkillGallery skills={skills} onPick={() => undefined} onCreate={() => undefined} onGenerate={() => undefined} />,
  );
}

describe('SkillGallery', () => {
  it('renders one card per skill', () => {
    renderGallery();
    expect(screen.getByText('web-research')).toBeTruthy();
    expect(screen.getByText('invoice-parser')).toBeTruthy();
  });

  it('filters cards as you type in the search box (matches name)', () => {
    renderGallery();
    const search = screen.getByPlaceholderText('Search skills…');
    fireEvent.change(search, { target: { value: 'invoice' } });
    expect(screen.queryByText('web-research')).toBeNull();
    expect(screen.getByText('invoice-parser')).toBeTruthy();
  });

  it('filters by description, case-insensitively', () => {
    renderGallery();
    const search = screen.getByPlaceholderText('Search skills…');
    fireEvent.change(search, { target: { value: 'SYNTHESIZE' } });
    expect(screen.getByText('web-research')).toBeTruthy();
    expect(screen.queryByText('invoice-parser')).toBeNull();
  });

  it('shows the no-match note when nothing matches', () => {
    renderGallery();
    const search = screen.getByPlaceholderText('Search skills…');
    fireEvent.change(search, { target: { value: 'zzz-nope' } });
    expect(screen.queryByText('web-research')).toBeNull();
    expect(screen.queryByText('invoice-parser')).toBeNull();
    expect(screen.getByText(/No skills match/i)).toBeTruthy();
  });

  it('names a folder skill (<name>/SKILL.md) by its folder', () => {
    renderGallery([{ name: 'animate/SKILL.md', editable: true, description: 'Build an animation.' }]);
    expect(screen.getByText('animate')).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText('Search skills…'), { target: { value: 'anim' } });
    expect(screen.getByText('animate')).toBeTruthy();
  });

  it('says when the agent cannot load a skill, and why', () => {
    renderGallery([{ name: 'broken.md', editable: true, problem: 'name: Required' }]);
    expect(screen.getByText(/Agent can't load this skill/)).toBeTruthy();
    expect(screen.getByText(/name: Required/)).toBeTruthy();
  });

  it('names the folder of a skill another agent shares, so it is not mistaken for a Moxxy one', () => {
    renderGallery([{ name: 'deploy/SKILL.md', editable: false, source: 'claude', description: 'Ship it.' }]);
    expect(screen.getByText('~/.claude/skills')).toBeTruthy();
  });

  const WORKSPACES = [
    { id: 'w1', name: 'Shop', cwd: '/work/shop' },
    { id: 'w2', name: 'Blog', cwd: '/work/blog' },
  ];

  function renderWithWorkspace(skills: ReadonlyArray<SkillFile>, onSelect: (id: string) => void = () => undefined): void {
    render(
      <SkillGallery
        skills={skills}
        workspace={{ options: WORKSPACES, selectedId: 'w1', onSelect }}
        onPick={() => undefined}
        onCreate={() => undefined}
        onGenerate={() => undefined}
      />,
    );
  }

  it("shows the chosen workspace's skills in their own box, with the workspace picker and its folder", () => {
    renderWithWorkspace([
      { name: 'global-one.md', editable: true },
      { name: 'ws-one/SKILL.md', editable: false, scope: 'workspace', source: 'agents' },
    ]);
    const workspace = screen.getByRole('region', { name: 'Workspace skills' });
    const global = screen.getByRole('region', { name: 'Global skills' });
    expect((screen.getByRole('combobox', { name: 'Workspace' }) as HTMLSelectElement).value).toBe('w1');
    expect(workspace.textContent).toContain('/work/shop');
    expect(workspace.textContent).toContain('ws-one');
    expect(workspace.textContent).toContain('.agents/skills');
    expect(workspace.textContent).not.toContain('global-one');
    expect(global.textContent).toContain('global-one');
  });

  it('asks for the skills of another workspace when one is picked', () => {
    const picked: string[] = [];
    renderWithWorkspace([], (id) => picked.push(id));
    fireEvent.change(screen.getByRole('combobox', { name: 'Workspace' }), { target: { value: 'w2' } });
    expect(picked).toEqual(['w2']);
  });

  it('says where Moxxy looks when the workspace has no skills of its own', () => {
    renderWithWorkspace([{ name: 'global-one.md', editable: true }]);
    expect(screen.getByRole('region', { name: 'Workspace skills' }).textContent).toMatch(
      /No skills in this workspace.*\.moxxy\/skills.*\.claude\/skills.*\.agents\/skills/,
    );
  });

  it('shows no workspace box without workspaces', () => {
    renderGallery();
    expect(screen.queryByRole('region', { name: 'Workspace skills' })).toBeNull();
  });
});
