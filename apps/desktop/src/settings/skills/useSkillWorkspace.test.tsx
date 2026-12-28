import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { __setApiOverride } from '@moxxy/client-core';
import type { SkillFile } from '@moxxy/desktop-ipc-contract';
import { useSkillWorkspace } from './useSkillWorkspace';

const desk = (id: string, name: string) => ({ id, name, cwd: `/work/${id}`, color: '#000', createdAt: 0, sessions: [], activeSessionId: null });
// One list for every render, as the settings panel passes it: a new one each time reads the skills forever.
const UNCHANGED: ReadonlyArray<SkillFile> = [];
const skillOf = (id: string): SkillFile => ({ name: `${id}/SKILL.md`, editable: false, scope: 'workspace' });

// Desktop IPC to the main process is the one boundary stood in here: two workspaces and their skills.
function installHost() {
  const invoke = vi.fn(async (command: string, args?: { workspaceId?: string }) => {
    if (command === 'desks.list') return { activeId: 'w1', desks: [desk('w1', 'Shop'), desk('w2', 'Blog')] };
    if (command === 'settings.skills') return [skillOf(args?.workspaceId ?? 'active')];
    return undefined;
  });
  __setApiOverride({ invoke, subscribe: () => () => undefined } as never);
  return invoke;
}

afterEach(() => __setApiOverride(null));

describe('useSkillWorkspace', () => {
  it('starts on the active workspace and lists every workspace to pick from', async () => {
    installHost();
    const { result } = renderHook(() => useSkillWorkspace(UNCHANGED));
    await waitFor(() => expect(result.current.skills).toEqual([skillOf('w1')]));
    expect(result.current.selectedId).toBe('w1');
    expect(result.current.options).toEqual([
      { id: 'w1', name: 'Shop', cwd: '/work/w1' },
      { id: 'w2', name: 'Blog', cwd: '/work/w2' },
    ]);
  });

  it("reads the picked workspace's skills", async () => {
    const invoke = installHost();
    const { result } = renderHook(() => useSkillWorkspace(UNCHANGED));
    await waitFor(() => expect(result.current.selectedId).toBe('w1'));

    act(() => result.current.select('w2'));

    await waitFor(() => expect(result.current.skills).toEqual([skillOf('w2')]));
    expect(invoke).toHaveBeenCalledWith('settings.skills', { workspaceId: 'w2' });
  });

  it('reads the list again when the settings list changes (a skill saved or deleted)', async () => {
    const invoke = installHost();
    const { rerender } = renderHook(({ signal }) => useSkillWorkspace(signal), { initialProps: { signal: [] as SkillFile[] } });
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('settings.skills', { workspaceId: 'w1' }));
    const before = invoke.mock.calls.filter(([command]) => command === 'settings.skills').length;

    rerender({ signal: [] });

    await waitFor(() => expect(invoke.mock.calls.filter(([command]) => command === 'settings.skills').length).toBe(before + 1));
  });
});
