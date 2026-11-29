import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { __setApiOverride } from '@moxxy/client-core';
import { encodeIpcError } from '@moxxy/desktop-ipc-contract';
import { useMcpPasteAdd } from './useMcpPasteAdd';

// Desktop IPC to the main process is the one boundary stood in here.
function installHost(answer: (args: { text: string }) => unknown) {
  const invoke = vi.fn(async (command: string, args: { text: string }) => {
    if (command !== 'settings.mcpAddServers') return undefined;
    return answer(args);
  });
  __setApiOverride({ invoke, subscribe: () => () => undefined } as never);
  return invoke;
}

it('adds what was pasted, refreshes the list once something was added, and reports each server', async () => {
  const invoke = installHost(() => [
    { name: 'notes', ok: true, toolCount: 3 },
    { name: 'broken', ok: false, error: 'spawn missing-bin ENOENT' },
  ]);
  const onAdded = vi.fn(async () => undefined);
  const { result } = renderHook(() => useMcpPasteAdd('w1', onAdded));

  expect(result.current.canAdd).toBe(false);
  act(() => result.current.setText('{"mcpServers":{}}'));
  expect(result.current.canAdd).toBe(true);
  await act(() => result.current.add());

  expect(invoke).toHaveBeenCalledWith('settings.mcpAddServers', { workspaceId: 'w1', text: '{"mcpServers":{}}' });
  expect(onAdded).toHaveBeenCalledTimes(1);
  expect(result.current.results).toEqual([
    { name: 'notes', ok: true, toolCount: 3 },
    { name: 'broken', ok: false, error: 'spawn missing-bin ENOENT' },
  ]);
  expect(result.current.allAdded).toBe(false);
  expect(result.current.adding).toBe(false);
});

it('shows why nothing could be read, without refreshing, and is done once every server was added', async () => {
  let fail = true;
  installHost(() => {
    if (fail) throw new Error(`Error invoking remote method 'settings.mcpAddServers': Error: ${encodeIpcError({ code: 'runner-error', message: 'Paste a server’s JSON config or its URL.' })}`);
    return [{ name: 'deepwiki', ok: true, toolCount: 2 }];
  });
  const onAdded = vi.fn(async () => undefined);
  const { result } = renderHook(() => useMcpPasteAdd('w1', onAdded));

  act(() => result.current.setText('hello'));
  await act(() => result.current.add());
  expect(result.current.error).toBe('Paste a server’s JSON config or its URL.');
  expect(onAdded).not.toHaveBeenCalled();

  fail = false;
  act(() => result.current.setText('https://mcp.deepwiki.com/mcp'));
  expect(result.current.error).toBe('');
  await act(() => result.current.add());
  expect(result.current.allAdded).toBe(true);
});
