/**
 * useWorkOutput — what a background command prints, read from the host again
 * and again while the command runs and its output is on screen.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { MoxxyApi } from '@moxxy/desktop-ipc-contract';
import { __setApiOverride } from './transport.js';
import { useWorkOutput } from './useWorkOutput.js';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  __setApiOverride(null);
  vi.useRealTimers();
});

/** A host whose command has printed `answer.current`; an error is an unreachable runner. */
function host(first: string | null | Error) {
  const answer: { current: string | null | Error | Promise<string | null> } = { current: first };
  const asked: unknown[] = [];
  __setApiOverride({
    invoke: async (cmd: string, args: unknown) => {
      if (cmd !== 'session.readBackgroundOutput') return undefined;
      asked.push(args);
      if (answer.current instanceof Error) throw answer.current;
      return answer.current;
    },
    subscribe: () => () => undefined,
  } as unknown as MoxxyApi);
  return { answer, asked };
}
const tick = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

describe('useWorkOutput', () => {
  it('reads the output at once and again each second while the command runs', async () => {
    const h = host('compiling\n');
    const { result } = renderHook(() => useWorkOutput('ws-1', 'b1', true));
    expect(result.current).toBeNull();
    await tick(0);
    expect(result.current).toBe('compiling\n');
    expect(h.asked).toEqual([{ workspaceId: 'ws-1', workId: 'b1' }]);

    h.answer.current = 'compiling\nready\n';
    await tick(1000);
    expect(result.current).toBe('compiling\nready\n');
  });

  it('stops asking when the command ended or its output left the screen, and keeps what it last read', async () => {
    const h = host('ready\n');
    const { result, rerender, unmount } = renderHook(({ running }) => useWorkOutput('ws-1', 'b1', running), { initialProps: { running: true } });
    await tick(0);

    rerender({ running: false });
    await tick(5000);
    expect(h.asked).toHaveLength(1);
    expect(result.current).toBe('ready\n');

    rerender({ running: true });
    await tick(0);
    unmount();
    await tick(5000);
    expect(h.asked).toHaveLength(2);
  });

  it('asks again only after the answer before came, and goes on after one that failed', async () => {
    const h = host('one\n');
    let answer: (text: string) => void = () => undefined;
    h.answer.current = new Promise<string | null>((resolve) => (answer = resolve));
    const { result } = renderHook(() => useWorkOutput('ws-1', 'b1', true));
    await tick(5000);
    expect(h.asked).toHaveLength(1);
    answer('one\n');
    await tick(0);
    expect(result.current).toBe('one\n');

    h.answer.current = new Error('runner restarting');
    await tick(1000);
    expect(result.current).toBe('one\n');
    h.answer.current = 'two\n';
    await tick(1000);
    expect(result.current).toBe('two\n');
  });

  it("never shows one command's output under another", async () => {
    const h = host('from b1\n');
    const { result, rerender } = renderHook(({ id }) => useWorkOutput('ws-1', id, true), { initialProps: { id: 'b1' } });
    await tick(0);

    h.answer.current = null;
    rerender({ id: 'b2' });
    expect(result.current).toBeNull();
    await tick(0);
    expect(result.current).toBeNull();
  });
});
