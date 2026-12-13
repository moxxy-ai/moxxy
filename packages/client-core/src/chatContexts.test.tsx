/**
 * Context from another chat: the person reads another chat's messages (its
 * log, read without a turn there), narrows them with a filter, and takes some
 * into the message being written. Sending takes them with the message. Only
 * the IPC boundary is replaced.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { MoxxyApi } from '@moxxy/desktop-ipc-contract';
import { __setApiOverride } from './transport.js';
import { chatContextsStore, contextCandidates, useChatContextSource } from './chatContexts.js';
import { useChat } from './useChat.js';

afterEach(() => {
  __setApiOverride(null);
  chatContextsStore.take('w-a');
});

const history = [
  { id: '3', turnId: 't2', who: 'agent', text: 'Freeze starts Thursday.' },
  { id: '2', turnId: 't', who: 'agent', text: 'Deploy is on Friday.' },
  { id: '1', turnId: 't', who: 'person', text: 'When is the deploy?' },
] as const;

describe('contextCandidates', () => {
  it('lists what the person and the agent said, newest first, and nothing else', () => {
    expect(contextCandidates(history, '').map((c) => [c.who, c.text])).toEqual([
      ['agent', 'Freeze starts Thursday.'],
      ['agent', 'Deploy is on Friday.'],
      ['person', 'When is the deploy?'],
    ]);
  });

  it('narrows to the messages that hold the filter, ignoring case and accents', () => {
    expect(contextCandidates(history, 'DEPLOY').map((c) => c.text)).toEqual(['Deploy is on Friday.', 'When is the deploy?']);
    expect(contextCandidates(history, 'thursday').map((c) => c.text)).toEqual(['Freeze starts Thursday.']);
  });
});

describe('chatContextsStore', () => {
  it('keeps each part once and lets one be taken out again', () => {
    const part = { sessionId: 'ops', name: 'Ops', turnId: 't', text: 'Deploy is on Friday.' };
    chatContextsStore.add('w-a', part);
    chatContextsStore.add('w-a', part);
    chatContextsStore.add('w-a', { ...part, text: 'Freeze starts Thursday.' });
    expect(chatContextsStore.get('w-a')).toHaveLength(2);
    chatContextsStore.remove('w-a', 0);
    expect(chatContextsStore.get('w-a').map((c) => c.text)).toEqual(['Freeze starts Thursday.']);
  });
});

describe('useChatContextSource', () => {
  it('reads the other chat’s log, without a turn there', async () => {
    const invoke = vi.fn(async (cmd: string) => (cmd === 'chat.context' ? history : undefined));
    __setApiOverride({ invoke: invoke as unknown as MoxxyApi['invoke'], subscribe: () => () => {} } as unknown as MoxxyApi);
    const { result } = renderHook(() => useChatContextSource('w-a', 'ops'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.messages).toHaveLength(history.length);
    expect(invoke).toHaveBeenCalledWith('chat.context', { workspaceId: 'w-a', sourceId: 'ops' });
    expect(invoke.mock.calls.map(([cmd]) => cmd)).not.toContain('session.enqueueTurn');
  });
});

describe('sending', () => {
  it('sends the parts taken from other chats with the message, then forgets them', async () => {
    const invoke = vi.fn(async (cmd: string) => (cmd === 'session.enqueueTurn' ? { turnId: 't-1' } : undefined));
    __setApiOverride({ invoke: invoke as unknown as MoxxyApi['invoke'], subscribe: () => () => {} } as unknown as MoxxyApi);
    chatContextsStore.add('w-a', { sessionId: 'ops', name: 'Ops', turnId: 't', text: 'Deploy is on Friday.' });
    const { result } = renderHook(() => useChat('w-a'));
    await act(async () => {
      await result.current.send('Plan around this');
    });
    expect(invoke).toHaveBeenCalledWith(
      'session.enqueueTurn',
      expect.objectContaining({ contexts: [{ sessionId: 'ops', name: 'Ops', turnId: 't', text: 'Deploy is on Friday.' }] }),
    );
    expect(chatContextsStore.get('w-a')).toEqual([]);
  });
});
