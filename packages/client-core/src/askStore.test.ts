/**
 * askStore tests — the optimistic respond() must NOT silently strand the runner
 * if the ask.respond IPC fails. The runner parks blocked on the ask until the
 * response lands, so a swallowed transport/handler rejection would wedge the
 * turn with no way to re-answer; respond() re-surfaces the ask on failure.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AskRequest, AskResponse, MoxxyApi } from '@moxxy/desktop-ipc-contract';
import { assertDefined } from '@moxxy/sdk';
import { __setApiOverride } from './transport.js';
import { askStore, wireAskBridge } from './askStore.js';

function ask(requestId: string): AskRequest {
  return { requestId, workspaceId: 'ws1', kind: 'permission' };
}

const ALLOW: AskResponse = { mode: 'allow' };

afterEach(() => {
  // Clear any leftover asks via a resolving transport, then reset.
  __setApiOverride({ invoke: async () => undefined, subscribe: () => () => {} } as unknown as MoxxyApi);
  for (const a of [...askStore.getAll()]) askStore.respond(a.requestId, ALLOW);
  __setApiOverride(null);
});

describe('askStore.respond', () => {
  it('drops the ask optimistically on a successful round-trip', async () => {
    const invoke = vi.fn(async () => undefined);
    __setApiOverride({ invoke, subscribe: () => () => {} } as unknown as MoxxyApi);
    askStore.add(ask('r1'));
    expect(askStore.getAll().some((a) => a.requestId === 'r1')).toBe(true);

    askStore.respond('r1', ALLOW);
    // Dropped immediately (optimistic).
    expect(askStore.getAll().some((a) => a.requestId === 'r1')).toBe(false);
    await Promise.resolve();
    expect(invoke).toHaveBeenCalledWith('ask.respond', { requestId: 'r1', response: ALLOW });
    // Still gone after the IPC resolves.
    expect(askStore.getAll().some((a) => a.requestId === 'r1')).toBe(false);
  });

  it('re-surfaces the ask when the ask.respond IPC rejects', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const invoke = vi.fn(async () => {
      throw new Error('transport down');
    });
    __setApiOverride({ invoke, subscribe: () => () => {} } as unknown as MoxxyApi);
    askStore.add(ask('r2'));

    askStore.respond('r2', ALLOW);
    // Optimistically dropped first…
    expect(askStore.getAll().some((a) => a.requestId === 'r2')).toBe(false);
    // …then re-inserted once the rejection lands so the user can retry.
    await Promise.resolve();
    await Promise.resolve();
    expect(askStore.getAll().some((a) => a.requestId === 'r2')).toBe(true);
    expect(errSpy).toHaveBeenCalled();
    errSpy.mockRestore();
  });
});

/** A window that was reloaded, or opened while the agent already waits. */
describe('a window that opens after the question was asked', () => {
  function open(pending: () => Promise<unknown>) {
    const handlers = new Map<string, (payload: unknown) => void>();
    const invoke = vi.fn(async (command: string) => (command === 'ask.pending' ? pending() : undefined));
    __setApiOverride({
      invoke,
      subscribe: ((channel: string, handler: (payload: unknown) => void) => {
        handlers.set(channel, handler);
        return () => handlers.delete(channel);
      }) as never,
    } as unknown as MoxxyApi);
    return { off: wireAskBridge(), push: (channel: string, payload: unknown) => handlers.get(channel)!(payload), invoke };
  }
  const shown = () => askStore.getAll().map((a) => a.requestId);

  it('shows what still waits for an answer, which can then be given', async () => {
    const { off, invoke } = open(async () => [ask('late-1'), ask('late-2')]);
    await vi.waitFor(() => expect(shown()).toEqual(['late-1', 'late-2']));

    askStore.respond('late-1', ALLOW);

    expect(invoke).toHaveBeenCalledWith('ask.respond', { requestId: 'late-1', response: ALLOW });
    expect(shown()).toEqual(['late-2']);
    off();
  });

  it('shows a question once, and not at all when it was answered on the way', async () => {
    let tell!: (asks: AskRequest[]) => void;
    const { off, push } = open(() => new Promise((resolve) => (tell = resolve)));
    push('ask.request', ask('late-3'));
    push('ask.resolved', { workspaceId: 'ws1', requestId: 'late-4' });

    tell([ask('late-3'), ask('late-4'), ask('late-5')]);

    await vi.waitFor(() => expect(shown()).toEqual(['late-3', 'late-5']));
    off();
  });

  it('still shows new ones when the read fails', async () => {
    const { off, push } = open(async () => Promise.reject(new Error('no such command')));
    await Promise.resolve();
    push('ask.request', ask('late-6'));
    expect(shown()).toEqual(['late-6']);
    off();
  });
});

describe('wireAskBridge workflow asks', () => {
  it('surfaces a workflow pause as a global ask and resumes it from the answer', async () => {
    const handlers = new Map<string, (payload: unknown) => void>();
    const invoke = vi.fn(async () => ({ ok: true }));
    __setApiOverride({
      invoke,
      subscribe: ((channel: string, handler: (payload: unknown) => void) => {
        handlers.set(channel, handler);
        return () => handlers.delete(channel);
      }) as never,
    } as MoxxyApi);
    const off = wireAskBridge();

    handlers.get('runner.event')?.({
      workspaceId: 'ws-workflows',
      event: {
        id: 'evt-workflow-pause',
        seq: 42,
        ts: 1,
        sessionId: 'session-1',
        turnId: 'turn-1',
        source: 'plugin',
        type: 'plugin_event',
        pluginId: 'workflows',
        subtype: 'workflow_paused',
        payload: {
          runId: 'run-global',
          stepId: 'ask-user',
          workflow: 'meal-plan',
          label: 'Ask for ingredients',
          prompt: 'What ingredients should I use?',
        },
      },
    });

    const globalAsk = askStore.getAll().find((item) => item.requestId.includes('run-global'));
    assertDefined(globalAsk, 'the workflow pause surfaced a global ask');
    expect(globalAsk).toMatchObject({
      workspaceId: 'ws-workflows',
      kind: 'workflow',
      workflow: {
        runId: 'run-global',
        stepId: 'ask-user',
        workflow: 'meal-plan',
        label: 'Ask for ingredients',
        prompt: 'What ingredients should I use?',
      },
    });

    askStore.respond(globalAsk.requestId, { text: 'eggs and tomatoes' });
    await Promise.resolve();

    expect(invoke).toHaveBeenCalledWith('workflows.resume', {
      runId: 'run-global',
      reply: 'eggs and tomatoes',
    });
    expect(askStore.getAll().some((item) => item.requestId === globalAsk.requestId)).toBe(false);

    off();
  });
});
