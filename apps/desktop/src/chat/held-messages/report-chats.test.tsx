/**
 * What a window tells the host about its chats, and what that is for: a chat without a
 * process gets one when a message waits for it. Only the IPC transport is replaced.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { __setApiOverride, chatStore, ChatStoreBridge, ConnectionBridge, connectionStore } from '@moxxy/client-core';
import type { ConnectionPhase, MoxxyApi, WindowChats } from '@moxxy/desktop-ipc-contract';
import { setModelPreference } from '../agent-picker/modelPreferences';
import { useTakeOver } from './hand-over';
import { HeldMessages } from './HeldMessages';
import { useReportChats } from './report-chats';

let calls: Array<[string, unknown]>;
let handlers: Map<string, Set<(payload: unknown) => void>>;
/** What the host does with a report. */
let onReport: (report: WindowChats) => void;

const emit = (channel: string, payload: unknown): void => handlers.get(channel)?.forEach((fn) => fn(payload));
const sent = (cmd: string): unknown[] => calls.filter(([name]) => name === cmd).map(([, args]) => args);
const phaseOf = (workspaceId: string, phase: ConnectionPhase): void => emit('connection.changed', { workspaceId, phase });
const connected = (id: string): ConnectionPhase => ({
  phase: 'connected',
  socket: `/tmp/${id}.sock`,
  sessionId: id,
  activeProvider: 'p',
  activeMode: 'plan',
});

beforeEach(() => {
  localStorage.clear();
  calls = [];
  handlers = new Map();
  onReport = () => undefined;
  __setApiOverride({
    invoke: async (cmd: string, args: unknown) => {
      calls.push([cmd, args]);
      if (cmd === 'window.chats') onReport(args as WindowChats);
      if (cmd === 'connection.snapshotAll') return [];
      if (cmd === 'connection.activeWorkspace') return 'on-screen';
      if (cmd === 'session.info') {
        return { providers: [{ name: 'p', models: [{ id: 'small' }] }], modes: ['default'], activeProvider: 'p', activeMode: 'plan' };
      }
      if (cmd === 'session.activeTurn') return { turnId: null };
      return cmd === 'session.runTurn' ? { turnId: 'T' } : undefined;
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
  for (const id of ['on-screen', 'other', 'gave-back']) {
    chatStore.takeQueue(id);
    chatStore.drop(id);
  }
  __setApiOverride(null);
});

function Window({ name }: { readonly name: WindowChats['window'] }): JSX.Element {
  useTakeOver();
  useReportChats(name);
  return (
    <>
      <ConnectionBridge />
      <ChatStoreBridge />
      <HeldMessages />
    </>
  );
}

describe('a window', () => {
  it('says which chat it shows and which have messages waiting in it, each time that changes', async () => {
    render(<Window name="focus" />);
    await waitFor(() => expect(sent('window.chats').at(-1)).toEqual({ window: 'focus', shown: 'on-screen', waiting: [] }));
    calls = [];

    act(() => void chatStore.enqueue('other', 'later'));
    act(() => void chatStore.enqueue('other', 'and this'));
    act(() => connectionStore.setActive('other'));
    act(() => void chatStore.takeQueue('other'));

    expect(sent('window.chats')).toEqual([
      { window: 'focus', shown: 'on-screen', waiting: ['other'] },
      { window: 'focus', shown: 'other', waiting: ['other'] },
      { window: 'focus', shown: 'other', waiting: [] },
    ]);
  });
});

describe('a message for a chat that gave its process back', () => {
  beforeEach(async () => {
    render(<Window name="main" />);
    await waitFor(() => expect(sent('window.chats')).not.toEqual([]));
    setModelPreference('gave-back', 'p', 'small', 200_000);
    act(() => phaseOf('gave-back', connected('gave-back')));
    act(() => phaseOf('gave-back', { phase: 'idle' }));
    calls = [];
    // As the host does: a chat without a process that a window needs gets one.
    onReport = ({ waiting }) => {
      if (!waiting.includes('gave-back')) return;
      phaseOf('gave-back', { phase: 'resolving-cli' });
      phaseOf('gave-back', connected('gave-back'));
    };
  });

  it('handed over by the Mini Chat starts it, and goes out once on the settings of that chat', async () => {
    act(() => emit('chat.handedOver', { waiting: [{ workspaceId: 'gave-back', prompt: 'hello' }], written: [] }));

    await waitFor(() => expect(sent('session.runTurn')).toHaveLength(1));
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(calls.filter(([cmd]) => cmd === 'session.setModel' || cmd === 'session.runTurn')).toEqual([
      ['session.setModel', { workspaceId: 'gave-back', model: 'small', contextWindow: 200_000 }],
      ['session.runTurn', { workspaceId: 'gave-back', prompt: 'hello', model: 'small' }],
    ]);
    expect(sent('window.chats')).toEqual([
      { window: 'main', shown: 'on-screen', waiting: ['gave-back'] },
      { window: 'main', shown: 'on-screen', waiting: [] },
    ]);
  });
});
