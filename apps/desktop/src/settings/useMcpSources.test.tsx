import { renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { __setApiOverride } from '@moxxy/client-core';
import type { McpSourcesView } from '@moxxy/sdk';
import { useMcpSources } from './useMcpSources';

// Desktop IPC to the main process is the one boundary stood in here: the agent answers when `answer` is called.
function installHost() {
  let answer: (view: McpSourcesView) => void = () => undefined;
  const invoke = vi.fn(async (command: string) => {
    if (command === 'settings.mcpSources') return new Promise<McpSourcesView>((resolve) => (answer = resolve));
    return undefined;
  });
  __setApiOverride({ invoke, subscribe: () => () => undefined } as never);
  return { answer: (view: McpSourcesView) => answer(view) };
}

const servers = [{ name: 'godot-ai', connected: true }] as never;

it('says it is still checking until the agent answers which copy new chats use', async () => {
  const host = installHost();
  const { result } = renderHook(() => useMcpSources(servers, 'w1'));
  await waitFor(() => expect(result.current.checking).toBe(true));

  host.answer({ agent: 'Claude Code', choices: [{ name: 'godot-ai', source: 'moxxy', selectable: true, ownBroken: true }] });
  await waitFor(() => expect(result.current.checking).toBe(false));
  expect(result.current.choices).toEqual([{ name: 'godot-ai', source: 'moxxy', selectable: true, ownBroken: true }]);
});
