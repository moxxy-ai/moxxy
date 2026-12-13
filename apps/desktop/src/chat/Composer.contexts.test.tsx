/**
 * Taking context from another chat into a message: "Use context from a chat"
 * in the + menu opens that chat's messages (read from its log, so it runs no
 * turn), a filter narrows them, and each one taken shows as a chip that goes
 * with the message. The real composer and stores; only the IPC boundary is
 * replaced.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { __resetDesksStoreForTests, __setApiOverride, chatContextsStore, chatMentionsStore, desksStore, useChat } from '@moxxy/client-core';
import { Composer } from './Composer';
import type { AgentSession } from './agent-picker/useAgentSession';
import type { SessionInfo } from './agent-picker/types';

const info = { activeProvider: 'p', activeMode: 'default', skills: [] } as unknown as SessionInfo;
const agent: AgentSession = { info, selectedModel: null, modes: [], onMode: () => {}, onPickProviderModel: async () => {} };

const session = (id: string, name: string, model: string | null = null) => ({ id, name, createdAt: 1, model });
const DESKS = {
  activeId: 'd-1',
  desks: [
    {
      id: 'd-1',
      name: 'Project',
      cwd: '/p',
      color: '#888',
      createdAt: 1,
      activeSessionId: 'w-a',
      sessions: [session('w-a', 'Release planning'), session('w-b', 'Test review', 'gpt-6-luna'), session('w-c', 'Przegląd testów')],
    },
    { id: 'd-2', name: 'Other', cwd: '/o', color: '#888', createdAt: 1, activeSessionId: 'w-x', sessions: [session('w-x', 'Test elsewhere')] },
  ],
};

let calls: Array<[string, unknown]>;
const HISTORY = [
  { id: '3', turnId: 't2', who: 'agent', text: 'Freeze starts Thursday.' },
  { id: '2', turnId: 't', who: 'agent', text: 'Deploy is on Friday.' },
  { id: '1', turnId: 't', who: 'person', text: 'When is the deploy?' },
];

beforeEach(async () => {
  calls = [];
  __setApiOverride({
    invoke: async (name: string, args: unknown) => {
      calls.push([name, args]);
      if (name === 'desks.list') return DESKS;
      if (name === 'session.enqueueTurn') return { turnId: 't-1' };
      if (name === 'chat.context') return HISTORY;
      return undefined;
    },
    subscribe: () => () => {},
  } as never);
  await act(async () => {
    await desksStore.refresh();
  });
});

afterEach(() => {
  cleanup();
  chatMentionsStore.take('w-a', '');
  chatContextsStore.take('w-a');
  __resetDesksStoreForTests();
  __setApiOverride(null);
});

function SendingComposer(): JSX.Element {
  const chat = useChat('w-a');
  return (
    <Composer
      agent={agent}
      ready
      sending={false}
      compacting={false}
      activeTurnId={null}
      workspaceId="w-a"
      onOpenVoiceCall={() => {}}
      onSend={(prompt) => void chat.send(prompt)}
      onAbort={() => {}}
    />
  );
}

function renderComposer() {
  render(<SendingComposer />);
  return screen.getByTestId('composer-input') as HTMLTextAreaElement;
}

const type = (input: HTMLTextAreaElement, value: string) =>
  fireEvent.change(input, { target: { value, selectionStart: value.length, selectionEnd: value.length } });

const sentTurns = () => calls.filter(([name]) => name === 'session.enqueueTurn').map(([, args]) => args);

function openContextFrom(name: RegExp) {
  fireEvent.click(screen.getByRole('button', { name: /more/i }));
  fireEvent.click(screen.getByRole('menuitem', { name: /Use context from a chat/u }));
  fireEvent.click(screen.getByRole('menuitemradio', { name }));
}

describe('Composer, context from another chat', () => {
  it('quotes just the selected range with the original turn and never runs the source chat', async () => {
    const input = renderComposer();
    openContextFrom(/Test review/u);
    fireEvent.click(await screen.findByRole('button', { name: 'Select text: Deploy is on Friday.' }));
    const field = screen.getByRole('textbox', { name: 'Select a passage' }) as HTMLTextAreaElement;
    expect(field).toHaveAttribute('readonly');
    const take = screen.getByRole('button', { name: 'Quote selection' });
    expect(take).toBeDisabled();
    field.focus();
    field.setSelectionRange(13, 19);
    fireEvent.select(field);
    fireEvent.click(take);
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.getByTestId('context-chip')).toHaveTextContent('Friday');
    expect(screen.getByTestId('context-chip')).not.toHaveTextContent('Deploy');
    expect(sentTurns()).toEqual([]);
    type(input, 'Plan around this');
    await act(async () => { fireEvent.keyDown(input, { key: 'Enter' }); });
    expect(sentTurns()).toEqual([expect.objectContaining({
      contexts: [{ sessionId: 'w-b', name: 'Test review', turnId: 't', text: 'Friday' }],
    })]);
  });

  it('can quote from a long message, keeping the original line endings and the quote limit', async () => {
    const long = { id: '4', turnId: 't4', who: 'person', text: 'x'.repeat(20_001) + '\r\nFirst\r\nSecond' };
    HISTORY.push(long);
    try {
      renderComposer();
      openContextFrom(/Test review/u);
      fireEvent.click(await screen.findByRole('button', { name: /^Select text: xxx/ }));
      const field = screen.getByRole('textbox', { name: 'Select a passage' }) as HTMLTextAreaElement;
      const take = screen.getByRole('button', { name: 'Quote selection' });
      field.focus();
      field.setSelectionRange(0, 20_001);
      fireEvent.select(field);
      expect(take).toBeDisabled();
      field.setSelectionRange(20_002, field.value.length);
      fireEvent.select(field);
      fireEvent.click(take);
      expect(chatContextsStore.get('w-a')).toEqual([
        { sessionId: 'w-b', name: 'Test review', turnId: 't4', text: 'First\r\nSecond' },
      ]);
    } finally {
      HISTORY.pop();
    }
  });

  it('reads the other chat’s messages without a turn there, narrows them, and takes one as a chip', async () => {
    const input = renderComposer();
    openContextFrom(/Test review/u);
    const dialog = await screen.findByRole('dialog', { name: 'Context from #Test review' });
    await within(dialog).findByText('Deploy is on Friday.');
    expect(calls).toContainEqual(['chat.context', { workspaceId: 'w-a', sourceId: 'w-b' }]);

    fireEvent.change(within(dialog).getByRole('searchbox', { name: 'Filter messages' }), { target: { value: 'friday' } });
    expect(within(dialog).queryByText('Freeze starts Thursday.')).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Take: Deploy is on Friday.' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    const chip = screen.getByTestId('context-chip');
    expect(chip).toHaveTextContent('#Test review');
    expect(chip).toHaveTextContent('Deploy is on Friday.');

    type(input, 'Plan around this');
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter' });
    });
    expect(sentTurns()).toEqual([
      expect.objectContaining({
        prompt: 'Plan around this',
        contexts: [{ sessionId: 'w-b', name: 'Test review', turnId: 't', text: 'Deploy is on Friday.' }],
      }),
    ]);
    expect(screen.queryByTestId('context-chip')).toBeNull();
  });

  it('drops a taken part with its ×', () => {
    renderComposer();
    act(() => chatContextsStore.add('w-a', { sessionId: 'w-b', name: 'Test review', turnId: 't', text: 'Deploy is on Friday.' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove context from #Test review' }));
    expect(screen.queryByTestId('context-chip')).toBeNull();
  });
});
