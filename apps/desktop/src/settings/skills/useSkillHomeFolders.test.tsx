import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { __setApiOverride } from '@moxxy/client-core';
import { useSkillHomeFolders } from './useSkillHomeFolders';

// Desktop IPC to the main process is the one boundary stood in here: the config value, kept in memory.
function installHost(initial: boolean, opts: { readonly fail?: boolean } = {}) {
  let enabled = initial;
  const invoke = vi.fn(async (command: string, args?: { enabled: boolean }) => {
    if (command === 'settings.skillHomeFolders') return enabled;
    if (command === 'settings.setSkillHomeFolders' && args) {
      if (opts.fail) throw new Error('config is read-only');
      enabled = args.enabled;
    }
    return undefined;
  });
  __setApiOverride({ invoke, subscribe: () => () => undefined } as never);
  return { invoke, stored: () => enabled };
}

afterEach(() => __setApiOverride(null));

describe('useSkillHomeFolders', () => {
  it('reads the saved choice', async () => {
    installHost(true);
    const { result } = renderHook(() => useSkillHomeFolders(async () => undefined));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.enabled).toBe(true);
  });

  it('saves a change, then has the skill list read again', async () => {
    const host = installHost(false);
    const changed = vi.fn(async () => undefined);
    const { result } = renderHook(() => useSkillHomeFolders(changed));
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(() => result.current.setEnabled(true));

    expect(host.stored()).toBe(true);
    expect(result.current.enabled).toBe(true);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('keeps the old choice and says why when saving fails', async () => {
    installHost(false, { fail: true });
    const changed = vi.fn(async () => undefined);
    const { result } = renderHook(() => useSkillHomeFolders(changed));
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(() => result.current.setEnabled(true));

    expect(result.current).toMatchObject({ enabled: false, busy: false, error: 'config is read-only' });
    expect(changed).not.toHaveBeenCalled();
  });
});
