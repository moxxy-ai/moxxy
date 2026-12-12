/**
 * SkillsView load-effect regression: the skill body is fetched once when a
 * skill is selected, keyed off the STABLE `readSkill` callback — not the whole
 * `useSettings()` return, which is a fresh object literal every render. A
 * re-render with a new `s` (e.g. from an unrelated refresh / session-info push)
 * must NOT re-fetch and clobber the user's in-progress edits.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { SkillsView } from './SkillsView';
import { __setApiOverride, type useSettings } from '@moxxy/client-core';

type Settings = ReturnType<typeof useSettings>;

// One stable readSkill shared across the fresh `s` objects, mirroring the real
// `useCallback([])` in useSettings.
const readSkill = vi.fn(async (name: string) => `body of ${name}`);

function makeSettings(): Settings {
  // Fresh object literal each call — exactly what useSettings() returns.
  return {
    skills: [{ name: 'alpha', editable: true }],
    readSkill,
    refresh: vi.fn(async () => {}),
    writeSkill: vi.fn(async () => {}),
    deleteSkill: vi.fn(async () => {}),
  } as unknown as Settings;
}

// Desktop IPC to the main process is the one boundary stood in here: the home-folders choice, kept in memory.
let homeFolders = false;
let workspaceSkills: unknown[] = [];
const invoke = vi.fn(async (command: string, args?: { enabled: boolean }) => {
  if (command === 'settings.skillHomeFolders') return homeFolders;
  if (command === 'settings.setSkillHomeFolders' && args) homeFolders = args.enabled;
  if (command === 'desks.list') return { activeId: 'w1', desks: [{ id: 'w1', name: 'Shop', cwd: '/work/shop', sessions: [] }] };
  if (command === 'settings.skills') return workspaceSkills;
  return undefined;
});

beforeEach(() => {
  readSkill.mockClear();
  invoke.mockClear();
  homeFolders = false;
  workspaceSkills = [{ name: 'alpha', editable: true }];
  __setApiOverride({ invoke, subscribe: () => () => undefined } as never);
});

afterEach(() => __setApiOverride(null));

describe('SkillsView', () => {
  it('does not re-fetch the body when a fresh settings object is passed', async () => {
    const { rerender } = render(<SkillsView s={makeSettings()} />);

    // Select the skill → one fetch.
    fireEvent.click(screen.getByText('alpha'));
    await waitFor(() => expect(readSkill).toHaveBeenCalledTimes(1));

    // Re-render with a brand-new settings object (same stable readSkill).
    rerender(<SkillsView s={makeSettings()} />);
    rerender(<SkillsView s={makeSettings()} />);

    // Still only one fetch — the effect keys off readSkill, not `s`.
    await waitFor(() => expect(readSkill).toHaveBeenCalledTimes(1));
    expect(readSkill).toHaveBeenCalledTimes(1);
  });

  it('preserves an in-progress edit across an unrelated re-render', async () => {
    const { rerender } = render(<SkillsView s={makeSettings()} />);
    fireEvent.click(screen.getByText('alpha'));
    await waitFor(() => expect(readSkill).toHaveBeenCalledTimes(1));

    // Enter edit mode (the segmented toggle renders lowercase text) and type.
    fireEvent.click(screen.getByRole('tab', { name: 'edit' }));
    const textarea = await screen.findByRole('textbox');
    fireEvent.change(textarea, { target: { value: 'my unsaved edits' } });
    expect((textarea as HTMLTextAreaElement).value).toBe('my unsaved edits');

    // Unrelated re-render with a fresh `s` must not reset the textarea.
    rerender(<SkillsView s={makeSettings()} />);
    await waitFor(() =>
      expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('my unsaved edits'),
    );
  });

  it('opens a skill from ~/.agents/skills read-only, reading it from its own folder', async () => {
    const s = {
      ...makeSettings(),
      skills: [{ name: 'deploy/SKILL.md', editable: false, source: 'agents' }],
    } as unknown as Settings;
    workspaceSkills = s.skills as unknown[];
    render(<SkillsView s={s} />);

    fireEvent.click(screen.getByText('deploy'));

    await waitFor(() => expect(readSkill).toHaveBeenCalledWith('deploy/SKILL.md', { source: 'agents' }));
    expect(screen.queryByRole('tab', { name: 'edit' })).toBeNull();
    expect(screen.queryByLabelText('Delete skill')).toBeNull();
    expect(screen.queryByText('Save')).toBeNull();
  });

  it("lists the active workspace's skills in the workspace box and reads one from that workspace's folder", async () => {
    workspaceSkills = [{ name: 'local/SKILL.md', editable: false, scope: 'workspace' }];
    render(<SkillsView s={makeSettings()} />);

    const box = await screen.findByRole('region', { name: 'Workspace skills' });
    await waitFor(() => expect(box.textContent).toContain('local'));
    fireEvent.click(screen.getByText('local'));

    await waitFor(() =>
      expect(readSkill).toHaveBeenCalledWith('local/SKILL.md', { scope: 'workspace', workspaceId: 'w1' }),
    );
    expect(screen.queryByLabelText('Delete skill')).toBeNull();
  });

  it('turns on the skills of ~/.claude/skills and ~/.agents/skills, then lists the skills again', async () => {
    const s = makeSettings();
    render(<SkillsView s={s} />);
    const toggle = await screen.findByRole('switch', { name: 'Load skills from ~/.claude/skills and ~/.agents/skills' });
    expect(toggle.getAttribute('aria-checked')).toBe('false');

    fireEvent.click(toggle);

    await waitFor(() => expect(invoke).toHaveBeenCalledWith('settings.setSkillHomeFolders', { enabled: true }));
    await waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('true'));
    expect(s.refresh).toHaveBeenCalled();
  });
});
