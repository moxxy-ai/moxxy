import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __setApiOverride, chatStore } from '@moxxy/client-core';
import { Composer } from './Composer';
import { setSessionDraft } from './composer/sessionDrafts';
import type { AgentSession } from './agent-picker/useAgentSession';

/** Changing a message that waits for its turn, from the chip above the field. */

const WORKSPACE = 'w-queued-edit';
const LONG = 'Rename the button.\n\nThen run the tests, and say which of them failed and why.';
const FILE = { path: '/work/plan.txt', name: 'plan.txt' };

const agent: AgentSession = {
  info: null,
  selectedModel: null,
  modes: [],
  onMode: () => {},
  onPickProviderModel: async () => {},
};

/** The turns the main process was asked to run. */
let runs: unknown[];

beforeEach(() => {
  runs = [];
  __setApiOverride({
    invoke: async (cmd: string, args: unknown) => {
      if (cmd !== 'session.runTurn') return undefined;
      runs.push(args);
      return { turnId: 'next' };
    },
    subscribe: () => () => {},
  } as never);
});

afterEach(() => {
  cleanup();
  setSessionDraft(WORKSPACE, '');
  act(() => chatStore.drop(WORKSPACE));
  __setApiOverride(null);
});

function renderComposer() {
  const onSend = vi.fn();
  act(() => chatStore.dispatch(WORKSPACE, { type: 'send_started', turnId: 'running' }));
  render(
    <Composer
      agent={agent}
      ready
      sending={false}
      compacting={false}
      activeTurnId="running"
      workspaceId={WORKSPACE}
      onOpenVoiceCall={() => {}}
      onSend={onSend}
      onAbort={() => {}}
    />,
  );
  return { onSend, field: screen.getByTestId('composer-input') as HTMLTextAreaElement };
}

const queue = () => chatStore.getQueue(WORKSPACE);
const dialog = () => screen.getByRole('dialog', { name: 'Edit queued message' });
const text = () => within(dialog()).getByRole('textbox', { name: 'Message' }) as HTMLTextAreaElement;
const write = (value: string) => fireEvent.change(text(), { target: { value } });
const press = (name: string | RegExp) => fireEvent.click(within(dialog()).getByRole('button', { name }));
const openEditor = () => fireEvent.click(screen.getByRole('button', { name: 'Edit queued message' }));

describe('editing a queued message', () => {
  it('opens the whole message, ready to type at its end', () => {
    renderComposer();
    act(() => void chatStore.enqueue(WORKSPACE, LONG));

    openEditor();

    expect(text().value).toBe(LONG);
    expect(document.activeElement).toBe(text());
    expect(text().selectionStart).toBe(LONG.length);
  });

  it.each([
    ['the Save button', () => press('Save')],
    ['Enter', () => fireEvent.keyDown(text(), { key: 'Enter' })],
  ])('saves with %s, and leaves what is in the field alone', (_name, save) => {
    const { onSend, field } = renderComposer();
    fireEvent.change(field, { target: { value: 'the next thought' } });
    act(() => void chatStore.enqueue(WORKSPACE, 'first'));
    act(() => void chatStore.enqueue(WORKSPACE, 'last'));

    fireEvent.click(screen.getAllByRole('button', { name: 'Edit queued message' })[0]!);
    write('first, said better');
    save();

    expect(queue().map((turn) => turn.prompt)).toEqual(['first, said better', 'last']);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onSend).not.toHaveBeenCalled();
    expect(field.value).toBe('the next thought');
    expect(document.activeElement).toBe(field);
  });

  it('starts a new line with Shift+Enter, and leaves Enter to an input method', () => {
    renderComposer();
    act(() => void chatStore.enqueue(WORKSPACE, 'first'));
    openEditor();

    expect(fireEvent.keyDown(text(), { key: 'Enter', shiftKey: true })).toBe(true);
    fireEvent.keyDown(text(), { key: 'Enter', isComposing: true });

    expect(dialog()).toBeTruthy();
  });

  it.each([
    ['Cancel', () => press('Cancel')],
    ['Escape', () => fireEvent.keyDown(text(), { key: 'Escape' })],
  ])('keeps the message as it was with %s', (_name, cancel) => {
    renderComposer();
    act(() => void chatStore.enqueue(WORKSPACE, 'first'));
    openEditor();
    write('something else');

    cancel();

    expect(queue().map((turn) => turn.prompt)).toEqual(['first']);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows its files, which can be taken off, and never saves an empty message', () => {
    renderComposer();
    act(() => void chatStore.enqueue(WORKSPACE, 'look at this', [FILE]));
    openEditor();

    write(' ');
    const save = within(dialog()).getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    expect(save.disabled).toBe(false);
    press('Remove plan.txt');
    expect(save.disabled).toBe(true);
    fireEvent.keyDown(text(), { key: 'Enter' });
    expect(dialog()).toBeTruthy();

    write('no file needed');
    press('Save');
    expect(queue()[0]).toMatchObject({ prompt: 'no file needed' });
    expect(queue()[0]!.attachments).toBeUndefined();
  });

  it('says when the chat waits for it, and sends it once it is saved', async () => {
    renderComposer();
    act(() => void chatStore.enqueue(WORKSPACE, 'first'));
    openEditor();
    expect(within(dialog()).getByText(/not sent while you edit it/i)).toBeTruthy();

    act(() => {
      chatStore.dispatch(WORKSPACE, { type: 'turn_complete', turnId: 'running', error: null });
      chatStore.shiftQueue(WORKSPACE);
    });
    expect(within(dialog()).getByText(/chat is waiting for this message/i)).toBeTruthy();
    write('first, said better');
    press('Save');

    await waitFor(() => expect(runs).toEqual([{ workspaceId: WORKSPACE, prompt: 'first, said better' }]));
  });

  it('closes when the message leaves the queue some other way', () => {
    renderComposer();
    act(() => void chatStore.enqueue(WORKSPACE, 'first'));
    openEditor();

    act(() => void chatStore.takeQueue(WORKSPACE));

    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
