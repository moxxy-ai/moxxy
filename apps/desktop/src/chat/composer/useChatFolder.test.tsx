import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The IPC boundary to the main process is the one thing faked here.
const invoke = vi.hoisted(() => vi.fn());
vi.mock('@moxxy/client-core', () => ({
  api: () => ({ invoke }),
  toErrorMessage: (e: unknown) => (e instanceof Error ? e.message : String(e)),
}));

import { useChatFolder } from './useChatFolder';

beforeEach(() => {
  invoke.mockReset();
  invoke.mockResolvedValue(undefined);
});

describe('useChatFolder', () => {
  it('reads the folder the runner reports for the chat', () => {
    const { result } = renderHook(() => useChatFolder('ws', { workingDirectory: '/benchmarks/Kern' }));
    expect(result.current.folder).toBe('/benchmarks/Kern');
    expect(result.current.available).toBe(true);
  });

  it('offers nothing on a runner that cannot give a chat its own folder', () => {
    const { result } = renderHook(() => useChatFolder('ws', {}));
    expect(result.current.folder).toBeNull();
    expect(result.current.available).toBe(false);
  });

  it('asks the main process to show the folder dialog, and to go back to the workspace folder', async () => {
    const { result } = renderHook(() => useChatFolder('ws', { workingDirectory: null }));

    await act(() => result.current.pick());
    await act(() => result.current.clear());

    expect(invoke).toHaveBeenNthCalledWith(1, 'session.pickWorkingDirectory', { workspaceId: 'ws' });
    expect(invoke).toHaveBeenNthCalledWith(2, 'session.clearWorkingDirectory', { workspaceId: 'ws' });
  });

  it('keeps the reason a folder could not be set until it is dismissed', async () => {
    invoke.mockRejectedValueOnce(new Error('working directory does not exist: /gone'));
    const { result } = renderHook(() => useChatFolder('ws', { workingDirectory: null }));

    await act(() => result.current.pick());
    expect(result.current.error).toBe('working directory does not exist: /gone');

    act(() => result.current.dismissError());
    expect(result.current.error).toBeNull();
  });
});
