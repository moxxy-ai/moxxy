import { ChatTalkProvider } from './chat-talk/ChatTalkContext';
import { BlockView } from './blocks/BlockView';
/**
 * Pointing a message at other chats of the workspace, as on a messenger: `#`
 * opens a menu of the other chats (never this one, never another workspace's),
 * Enter or Tab puts the pick in without sending, Escape keeps the draft, and
 * "Join chats" in the + menu adds a chat without writing its name. Sending
 * takes the chats with the message. The real composer and stores; only the IPC
 * boundary is replaced.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { __resetDesksStoreForTests, __setApiOverride, chatMentionsStore, chatStore, desksStore, useChat } from '@moxxy/client-core';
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

beforeEach(async () => {
  calls = [];
  __setApiOverride({
    invoke: async (name: string, args: unknown) => {
      calls.push([name, args]);
      if (name === 'desks.list') return DESKS;
      if (name === 'session.enqueueTurn') return { turnId: 't-1' };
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

describe('Composer # menu', () => {
  it('asks a chat about its own history inline, without a context picker or fetching its log', async () => {
    const input = renderComposer();
    fireEvent.click(screen.getByRole('button', { name: /more/i }));
    expect(screen.queryByRole('menuitem', { name: /Use context from/i })).toBeNull();
    fireEvent.keyDown(document, { key: 'Escape' });
    type(input, '#te');
    fireEvent.keyDown(input, { key: 'Tab' });
    type(input, input.value + 'what did we agree about the release?');
    await act(async () => { fireEvent.keyDown(input, { key: 'Enter' }); });
    expect(sentTurns()[0]).toMatchObject({
      prompt: '#Test review what did we agree about the release?',
      chats: [{ sessionId: 'w-b', name: 'Test review' }],
    });
    expect(sentTurns()[0]).not.toHaveProperty('contexts');
    expect(calls.some(([channel]) => channel === 'chat.context')).toBe(false);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('marks a picked multi-word name in place until edited and leaves unpicked hashes as text', () => {
    const input = renderComposer();
    type(input, 'see #123 then ask #te');
    fireEvent.keyDown(input, { key: 'Tab' });
    type(input, input.value + 'to check #Notes');
    const layer = screen.getByTestId('draft-mentions');
    expect(layer).toHaveAttribute('aria-hidden', 'true');
    expect(layer.textContent).toBe(input.value);
    expect(layer.querySelectorAll('mark')).toHaveLength(1);
    expect(layer.querySelector('mark')).toHaveTextContent('#Test review');
    type(input, 'see #123 then ask #Test review2 to check #Notes');
    expect(screen.queryByTestId('draft-mentions')).toBeNull();
  });

  it('offers only the other chats of this workspace, and Enter puts the pick in without sending', () => {
    const input = renderComposer();
    type(input, 'ask #te');
    const menu = screen.getByRole('listbox', { name: 'Write to a chat' });
    expect(menu.textContent).toContain('Test review');
    expect(menu.textContent).toContain('Przegląd testów');
    expect(menu.textContent).not.toContain('Test elsewhere');
    expect(menu.textContent).not.toContain('Release planning');

    fireEvent.keyDown(input, { key: 'Enter' });
    expect(input.value).toBe('ask #Test review ');
    expect(sentTurns()).toEqual([]);
  });

  it('closes on Escape and keeps the draft', () => {
    const input = renderComposer();
    type(input, '#te');
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByRole('listbox', { name: 'Write to a chat' })).toBeNull();
    expect(input.value).toBe('#te');
  });

  it('sends the picked chat with the message, and not once its name is edited away', async () => {
    const input = renderComposer();
    type(input, 'ask #te');
    fireEvent.keyDown(input, { key: 'Tab' });
    type(input, `${input.value}which tests fail?`);
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter' });
    });
    expect(sentTurns()).toEqual([
      expect.objectContaining({ prompt: 'ask #Test review which tests fail?', chats: [{ sessionId: 'w-b', name: 'Test review' }] }),
    ]);

    type(input, 'ask #te');
    fireEvent.keyDown(input, { key: 'Tab' });
    type(input, 'ask #Test revi which tests fail?');
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter' });
    });
    expect(sentTurns()[1]).not.toHaveProperty('chats');
  });

  it('joins a chat from the + menu as a chip, which goes with the message until removed', async () => {
    const input = renderComposer();
    fireEvent.click(screen.getByRole('button', { name: /more/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Join chats/u }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: /Test review/u }));
    const chip = screen.getByTestId('chat-chip');
    expect(chip).toHaveTextContent('#Test review');

    type(input, 'what fails?');
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter' });
    });
    expect(sentTurns()).toEqual([
      expect.objectContaining({ prompt: 'what fails?', chats: [{ sessionId: 'w-b', name: 'Test review' }] }),
    ]);
    expect(screen.queryByTestId('chat-chip')).toBeNull();
  });

  it('drops a joined chat with its ×', () => {
    renderComposer();
    act(() => chatMentionsStore.add('w-a', { sessionId: 'w-c', name: 'Przegląd testów', joined: true }));
    fireEvent.click(within(screen.getByTestId('chat-chip')).getByRole('button', { name: 'Remove #Przegląd testów' }));
    expect(screen.queryByTestId('chat-chip')).toBeNull();
  });

  it('says who a waiting message from another chat is from', () => {
    renderComposer();
    act(() =>
      chatStore.setQueue('w-a', [
        { id: 'q-1', prompt: 'Which tests fail?', from: { chatId: 'w-b', chatName: 'Test review', messageId: 'm', role: 'request' } },
      ]),
    );
    expect(screen.getByText(/#Test review: Which tests fail\?/u)).toBeInTheDocument();
    act(() => chatStore.setQueue('w-a', []));
  });
});

describe('paused chat exchange', () => {
  function paused(chat: string) {
    const input = { chat, message: 'Keep the closing line.' };
    const refusal = 'This chain of requests has reached its depth limit of 10. Stop here. Tell the person what is done and what still needs work.';
    render(
      <ChatTalkProvider workspaceId="w-a" events={[]}>
        <BlockView block={{
          kind: 'tool-call', id: 'retry',
          request: { type: 'tool_call_requested', name: 'message_chat', input, callId: 'retry' } as never,
          outcome: { type: 'tool_result', callId: 'retry', ok: true, output: refusal } as never,
        }} />
        <SendingComposer />
      </ChatTalkProvider>,
    );
    return screen.getByTestId('composer-input') as HTMLTextAreaElement;
  }

  it('lets the person review the unsent message inline and keeps the existing draft', async () => {
    const input = paused('w-b');
    type(input, 'Earlier notes');
    expect(screen.queryByTestId('block-tool')).toBeNull();
    fireEvent.click(screen.getByText('Why did this pause?'));
    expect(screen.getByText(/10 handoffs/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Draft message to #Test review' }));
    expect(input.value).toBe('Earlier notes\n\n#Test review Keep the closing line.');
    expect(sentTurns()).toEqual([]);
    await act(async () => { fireEvent.keyDown(input, { key: 'Enter' }); });
    expect(sentTurns()[0]).toMatchObject({ chats: [{ sessionId: 'w-b', name: 'Test review' }] });
  });

  it('never prepares a message to another workspace and never leaks an opaque id', () => {
    paused('w-x');
    expect(screen.getByText('Message not sent')).toBeVisible();
    expect(screen.queryByRole('button', { name: /Draft message/ })).toBeNull();
    expect(document.body).not.toHaveTextContent('w-x');
  });
});
