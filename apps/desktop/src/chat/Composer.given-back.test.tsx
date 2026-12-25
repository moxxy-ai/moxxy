import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __setApiOverride, composerDraftStore } from '@moxxy/client-core';
import { Composer } from './Composer';
import { setSessionDraft } from './composer/sessionDrafts';
import type { AgentSession } from './agent-picker/useAgentSession';

/** What was staged for a chat's field: a text handed over by an app, or messages the chat did not take. */

const WORKSPACE = 'w-given-back';
const FILE = { path: '/work/plan.txt', name: 'plan.txt' };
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
  composerDraftStore.dropWorkspace(WORKSPACE);
  __setApiOverride(null);
});

function renderComposer(workspaceId = WORKSPACE) {
  const onSend = vi.fn();
  render(
    <>
      <textarea aria-label="terminal" />
      <Composer
        agent={agent}
        ready
        sending={false}
        compacting={false}
        activeTurnId={null}
        workspaceId={workspaceId}
        onOpenVoiceCall={() => {}}
        onSend={onSend}
        onAbort={() => {}}
      />
    </>,
  );
  return { input: screen.getByTestId('composer-input') as HTMLTextAreaElement, onSend };
}
const giveBack = (...turns: Parameters<typeof composerDraftStore.giveBack>[1]): void =>
  act(() => composerDraftStore.giveBack(WORKSPACE, turns));

describe('messages given back to the field', () => {
  it('are there to be sent again, texts and files', () => {
    const { input, onSend } = renderComposer();

    giveBack({ prompt: 'first', attachments: [FILE] }, { prompt: 'second' });

    expect(input.value).toBe('first\n\nsecond');
    expect(screen.getByTitle(/plan\.txt/)).toBeTruthy();
    act(() => screen.getByTestId('composer-send').click());
    expect(onSend).toHaveBeenCalledExactlyOnceWith('first\n\nsecond', [FILE]);
  });

  it('come after what is being written, and wait for a chat that is not on screen', () => {
    setSessionDraft(WORKSPACE, 'half a sentence');
    composerDraftStore.giveBack(WORKSPACE, [{ prompt: 'not sent' }]);

    const { input } = renderComposer();

    expect(input.value).toBe('half a sentence\n\nnot sent');
    expect(composerDraftStore.peekDraft(WORKSPACE)).toBeNull();
  });

  /** `/new` empties the chat, and the loader takes the place of the field for a moment. */
  it('stay, texts and files, when the field is drawn again or another chat was open meanwhile', () => {
    renderComposer();
    giveBack({ prompt: 'not sent', attachments: [FILE] });
    cleanup();

    renderComposer('w-other');
    expect(screen.queryByTitle(/plan\.txt/)).toBeNull();
    cleanup();

    const { input, onSend } = renderComposer();
    expect(input.value).toBe('not sent');
    act(() => screen.getByTestId('composer-send').click());
    expect(onSend).toHaveBeenCalledExactlyOnceWith('not sent', [FILE]);
    expect(screen.queryByTitle(/plan\.txt/)).toBeNull();
  });

  it('leave the keyboard to another field that has it', async () => {
    const { input } = renderComposer();
    screen.getByLabelText('terminal').focus();

    giveBack({ prompt: 'not sent' });
    await act(() => new Promise((resolve) => requestAnimationFrame(resolve)));

    expect(document.activeElement).toBe(screen.getByLabelText('terminal'));
    expect(input.value).toBe('not sent');
  });

  it('take the keyboard when no field has it', async () => {
    const { input } = renderComposer();

    giveBack({ prompt: 'not sent' });

    await waitFor(() => expect(document.activeElement).toBe(input));
    expect(input.selectionStart).toBe('not sent'.length);
  });
});
