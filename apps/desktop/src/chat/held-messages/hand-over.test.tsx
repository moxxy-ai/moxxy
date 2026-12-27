/**
 * What was not sent in the Mini Chat when it closes: messages waiting for their
 * turn go on in the main window, and what is in a field goes to the field there.
 * Only the IPC transport is replaced.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, renderHook, waitFor } from '@testing-library/react';
import { __setApiOverride, chatStore, ChatStoreBridge, composerDraftStore, connectionStore } from '@moxxy/client-core';
import type { MoxxyApi, UnsentMessages } from '@moxxy/desktop-ipc-contract';
import { setSessionDraft, setSessionFiles } from '../composer/sessionDrafts';
import { HeldMessages } from './HeldMessages';
import { useHandOverOnClose, useTakeOver } from './hand-over';

const FILE = { path: '/work/plan.txt', name: 'plan.txt' };
let calls: Array<[string, unknown]>;
let handlers: Map<string, Set<(payload: unknown) => void>>;

beforeEach(() => {
  localStorage.clear();
  calls = [];
  handlers = new Map();
  __setApiOverride({
    invoke: async (cmd: string, args: { prompt?: string }) => {
      calls.push([cmd, args]);
      if (cmd === 'session.info') {
        return { providers: [{ name: 'p', models: [] }], modes: ['default'], activeProvider: 'p', activeMode: 'default', autoApprove: false };
      }
      if (cmd === 'session.activeTurn') return { turnId: null };
      return cmd === 'session.runTurn' ? { turnId: `turn of ${args.prompt}` } : undefined;
    },
    subscribe: (channel: string, fn: (payload: unknown) => void) => {
      const set = handlers.get(channel) ?? new Set();
      handlers.set(channel, set.add(fn));
      return () => set.delete(fn);
    },
  } as unknown as MoxxyApi);
});

afterEach(() => {
  cleanup();
  for (const id of ['a', 'b', 'c']) {
    chatStore.takeQueue(id);
    chatStore.drop(id);
    composerDraftStore.dropWorkspace(id);
    setSessionDraft(id, '');
    setSessionFiles(id, []);
  }
  __setApiOverride(null);
});

const emit = (channel: string, payload: unknown): void => act(() => handlers.get(channel)?.forEach((fn) => fn(payload)));
const sent = (cmd: string): unknown[] => calls.filter(([name]) => name === cmd).map(([, args]) => args);

describe('the Mini Chat closing', () => {
  const close = (): void => {
    renderHook(() => useHandOverOnClose());
    act(() => void window.dispatchEvent(new Event('pagehide')));
  };

  it('says everything that was not sent in it, chat by chat and in order', () => {
    chatStore.enqueue('a', 'first', [FILE]);
    chatStore.enqueue('a', 'second');
    chatStore.holdQueue('b');
    chatStore.enqueue('b', 'held');
    setSessionDraft('a', 'half a sentence');
    setSessionFiles('a', [FILE]);
    composerDraftStore.giveBack('c', [{ prompt: 'refused' }]);

    close();

    expect(sent('chat.handOver')).toEqual([
      {
        waiting: [
          { workspaceId: 'a', prompt: 'first', attachments: [FILE] },
          { workspaceId: 'a', prompt: 'second' },
          { workspaceId: 'b', prompt: 'held' },
        ],
        written: [
          { workspaceId: 'a', prompt: 'half a sentence', attachments: [FILE] },
          { workspaceId: 'c', prompt: 'refused' },
        ],
      } satisfies UnsentMessages,
    ]);
    // Said once: this window must not send them as well.
    expect([chatStore.getQueue('a'), chatStore.getQueue('b')]).toEqual([[], []]);
  });

  it('leaves a message that was being edited to the field, as written so far', () => {
    chatStore.enqueue('a', 'first');
    const edited = chatStore.enqueue('a', 'second', [FILE]);
    chatStore.startEdit('a', edited);
    chatStore.writeEdit('a', 'second, half edi', [FILE]);
    setSessionDraft('a', 'the next thought');

    close();

    expect(sent('chat.handOver')).toEqual([
      {
        waiting: [{ workspaceId: 'a', prompt: 'first' }],
        written: [
          { workspaceId: 'a', prompt: 'second, half edi', attachments: [FILE] },
          { workspaceId: 'a', prompt: 'the next thought' },
        ],
      } satisfies UnsentMessages,
    ]);
  });

  it('says nothing when everything was sent', () => {
    close();
    expect(calls).toEqual([]);
  });
});

describe('the main window', () => {
  function mainWindow(): void {
    function Window(): JSX.Element {
      useTakeOver();
      return (
        <>
          <ChatStoreBridge />
          <HeldMessages />
        </>
      );
    }
    render(<Window />);
    act(() =>
      connectionStore.setSnapshot('a', {
        phase: { phase: 'connected', socket: '/tmp/a.sock', sessionId: 'a', activeProvider: 'p', activeMode: 'default' },
        cliPath: null,
        attempts: 0,
        log: [],
      }),
    );
  }

  it('sends what waited, after the turn that runs and what waits here already, each once', async () => {
    mainWindow();
    emit('runner.turn.started', { workspaceId: 'a', turnId: 'running' });
    act(() => void chatStore.enqueue('a', 'from here'));

    emit('chat.handedOver', { waiting: [{ workspaceId: 'a', prompt: 'from the Mini Chat', attachments: [FILE] }], written: [] });
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(sent('session.runTurn')).toEqual([]);

    emit('runner.turn.complete', { workspaceId: 'a', turnId: 'running', error: null });
    await waitFor(() => expect(chatStore.getChat('a').activeTurnId).toBe('turn of from here'));
    emit('runner.turn.complete', { workspaceId: 'a', turnId: 'turn of from here', error: null });

    await waitFor(() => expect(sent('session.runTurn')).toHaveLength(2));
    expect(sent('session.runTurn')).toEqual([
      { workspaceId: 'a', prompt: 'from here' },
      { workspaceId: 'a', prompt: 'from the Mini Chat', attachments: [FILE] },
    ]);
  });

  it('sends it at once when the turn it waited for is over', async () => {
    mainWindow();

    emit('chat.handedOver', { waiting: [{ workspaceId: 'a', prompt: 'next' }], written: [] });

    await waitFor(() => expect(sent('session.runTurn')).toEqual([{ workspaceId: 'a', prompt: 'next' }]));
  });

  it('puts what was written in the field of its chat, for the person to send', () => {
    mainWindow();

    emit('chat.handedOver', { waiting: [], written: [{ workspaceId: 'b', prompt: 'half a sentence', attachments: [FILE] }] });

    expect(composerDraftStore.peekDraft('b')).toEqual({ text: 'half a sentence', attachments: [FILE] });
    expect(sent('session.runTurn')).toEqual([]);
  });
});
