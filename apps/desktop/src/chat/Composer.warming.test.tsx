import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __setApiOverride, chatStore, learnAutoApprove, reportAutoApprove } from '@moxxy/client-core';
import { Composer } from './Composer';
import { setSessionDraft } from './composer/sessionDrafts';
import type { AgentSession } from './agent-picker/useAgentSession';

/**
 * The composer of a chat that is still starting: the conversation is on
 * screen, its runner is not there yet. Plain messages can be written and
 * handed over; what needs the runner to be understood stays in the field.
 */

const WORKSPACE = 'w-warming';
const HELD_NOTICE = /still starting.*will be sent/i;
const LATER_NOTICE = /commands and goals/i;

/** The runner has told nothing yet: no modes, no skills, no actions. */
const agent: AgentSession = {
  info: null,
  selectedModel: null,
  modes: [],
  onMode: () => {},
  onPickProviderModel: async () => {},
};

beforeEach(() => {
  __setApiOverride({ invoke: async () => undefined, subscribe: () => () => {} } as never);
});

afterEach(() => {
  cleanup();
  setSessionDraft(WORKSPACE, '');
  act(() => {
    chatStore.drop(WORKSPACE);
    reportAutoApprove(WORKSPACE, false);
  });
  __setApiOverride(null);
});

function renderComposer(props: Partial<Parameters<typeof Composer>[0]> = {}) {
  const onSend = vi.fn();
  const composer = (over: Partial<Parameters<typeof Composer>[0]> = {}): JSX.Element => (
    <Composer
      agent={agent}
      ready={false}
      warmingUp
      sending={false}
      compacting={false}
      activeTurnId={null}
      workspaceId={WORKSPACE}
      onOpenVoiceCall={() => {}}
      onSend={onSend}
      onAbort={() => {}}
      {...props}
      {...over}
    />
  );
  const view = render(composer());
  return {
    input: screen.getByTestId('composer-input') as HTMLTextAreaElement,
    onSend,
    update: (over: Partial<Parameters<typeof Composer>[0]>) => view.rerender(composer(over)),
  };
}

const type = (input: HTMLTextAreaElement, value: string) =>
  fireEvent.change(input, { target: { value, selectionStart: value.length, selectionEnd: value.length } });
const enter = (input: HTMLTextAreaElement) => fireEvent.keyDown(input, { key: 'Enter' });

describe('Composer while the chat is starting', () => {
  it('can be written in, and says the chat is starting', () => {
    const { input } = renderComposer();

    expect(input.disabled).toBe(false);
    expect(input.placeholder).toMatch(/starting/i);
  });

  it('stays locked while the chat is not on screen or was lost', () => {
    const { input } = renderComposer({ warmingUp: false });

    expect(input.disabled).toBe(true);
    type(input, 'hello');
    expect(screen.getByTestId('composer-send')).toBeDisabled();
  });

  it('hands a message over on Enter and clears the field', () => {
    const { input, onSend } = renderComposer();

    type(input, 'hello');
    enter(input);

    expect(onSend).toHaveBeenCalledExactlyOnceWith('hello', undefined);
    expect(input.value).toBe('');
  });

  it('says the message is on its way while it waits, until the chat has it', () => {
    renderComposer();
    expect(screen.queryByText(HELD_NOTICE)).toBeNull();

    act(() => {
      chatStore.holdQueue(WORKSPACE);
      chatStore.enqueue(WORKSPACE, 'hello');
    });
    expect(screen.getByRole('status')).toHaveTextContent(HELD_NOTICE);
    expect(screen.getByText('hello').parentElement?.title).toMatch(/chat is ready/i);

    act(() => {
      chatStore.shiftQueue(WORKSPACE);
      chatStore.resumeQueue(WORKSPACE);
    });
    expect(screen.queryByText(HELD_NOTICE)).toBeNull();
  });

  it('does not call a chat that was lost or could not start "still starting"', () => {
    const { update } = renderComposer({ warmingUp: false });
    act(() => {
      chatStore.holdQueue(WORKSPACE);
      chatStore.enqueue(WORKSPACE, 'hello');
    });

    expect(screen.queryByText(HELD_NOTICE)).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent(/not connected.*waits/i);

    update({ warmingUp: false, ready: true });
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('keeps the words, the caret and the keyboard when the chat becomes ready', () => {
    const { input, update } = renderComposer();
    input.focus();
    type(input, 'half a sentence');
    input.setSelectionRange(4, 4);

    update({ ready: true, warmingUp: false });

    expect(screen.getByTestId('composer-input')).toBe(input);
    expect(input.value).toBe('half a sentence');
    expect(input.selectionStart).toBe(4);
    expect(document.activeElement).toBe(input);
  });

  /** `/plan …` sent as words would run the wrong thing: only the runner knows which commands exist. */
  it('keeps a line that starts with a slash in the field, and says why', () => {
    const { input, onSend, update } = renderComposer();

    type(input, '/plan the release');
    enter(input);

    expect(onSend).not.toHaveBeenCalled();
    expect(input.value).toBe('/plan the release');
    expect(screen.getByTestId('composer-send')).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent(LATER_NOTICE);

    update({ ready: true, warmingUp: false, agent: { ...agent, modes: ['default', 'plan'] } });
    expect(input.value).toBe('/plan the release');
    expect(onSend).not.toHaveBeenCalled();
    expect(screen.queryByText(LATER_NOTICE)).toBeNull();
  });

  it('shows the auto-approve the conversation was left with, and lets it be switched off', async () => {
    const calls: unknown[] = [];
    __setApiOverride({
      invoke: async (cmd: string, args: unknown) => {
        if (cmd !== 'session.setAutoApprove') return undefined;
        calls.push(args);
        throw new Error('no active session');
      },
      subscribe: () => () => {},
    } as never);
    const workspaceId = 'w-warming-approve';
    learnAutoApprove(workspaceId, true);
    renderComposer({ workspaceId });
    expect(screen.getByTestId('composer-auto-approve')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'More tools' }));
    await act(async () => fireEvent.click(screen.getByText('Auto-approve ON')));

    expect(calls).toEqual([{ workspaceId, enabled: false }]);
    expect(screen.queryByTestId('composer-auto-approve')).toBeNull();
  });

  /** A new chat, or one where nobody chose: only its agent's own setup says it, once it runs. */
  it('says that it cannot tell yet whether tools will ask first, when it cannot', () => {
    const hold = (workspaceId: string): void =>
      act(() => {
        chatStore.holdQueue(workspaceId);
        chatStore.enqueue(workspaceId, 'hello');
      });
    const { update } = renderComposer({ workspaceId: 'w-unknown' });
    hold('w-unknown');
    expect(screen.getByRole('status')).toHaveTextContent(/not known yet whether tools will ask/i);

    learnAutoApprove('w-known', false);
    update({ workspaceId: 'w-known' });
    hold('w-known');
    expect(screen.getByRole('status')).toHaveTextContent(HELD_NOTICE);
    expect(screen.getByRole('status')).not.toHaveTextContent(/whether tools/i);
  });

  /** Half a menu is worse than none: Enter on `/a` would switch auto-approve on. */
  it('opens no slash menu before the commands are known', () => {
    const { input } = renderComposer();

    type(input, '/a');
    expect(screen.queryByRole('listbox')).toBeNull();
    enter(input);

    expect(screen.queryByTestId('composer-auto-approve')).toBeNull();
    expect(input.value).toBe('/a');
  });

  it('keeps a goal armed instead of starting it or sending its words', () => {
    const { input, onSend } = renderComposer();
    fireEvent.click(screen.getByRole('button', { name: 'More tools' }));
    fireEvent.click(screen.getByText('Set a goal'));

    type(input, 'ship it');
    enter(input);

    expect(onSend).not.toHaveBeenCalled();
    expect(input.value).toBe('ship it');
    expect(screen.getByTestId('composer-goal-armed')).toBeTruthy();
    expect(screen.getByText(LATER_NOTICE)).toBeTruthy();
  });
});
