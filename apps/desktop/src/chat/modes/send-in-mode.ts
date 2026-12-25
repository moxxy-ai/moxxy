import { api, chatStore, composerDraftStore, toErrorMessage } from '@moxxy/client-core';
import { SESSION_INFO_REFRESH_EVENT } from '../agent-picker/types';
import type { ComposerAttachment } from '../composer/useComposerAttachments';

export interface ModeSend {
  readonly workspaceId: string;
  /** Switched to one after another; the prompt runs in the last one. */
  readonly modes: ReadonlyArray<string>;
  readonly prompt: string;
  readonly attachments?: ReadonlyArray<ComposerAttachment>;
  readonly onSend: (prompt: string, attachments?: ReadonlyArray<ComposerAttachment>) => unknown;
}

/**
 * Sends a prompt that is meant for one mode, once the chat is in it. When the
 * chat does not take the mode the prompt is not sent at all, as it would run in
 * another one: it goes back to the field as the line that asks for its mode
 * (`/plan …`), and the reason shows in the chat.
 */
export async function sendInMode({ workspaceId, modes, prompt, attachments, onSend }: ModeSend): Promise<void> {
  try {
    for (const mode of modes) await api().invoke('session.setMode', { workspaceId, mode });
    onSend(prompt, attachments);
  } catch (e) {
    chatStore.dispatch(workspaceId, { type: 'send_failed', message: toErrorMessage(e) });
    composerDraftStore.giveBack(workspaceId, [
      { prompt: `/${modes.at(-1)} ${prompt}`, ...(attachments ? { attachments } : {}) },
    ]);
  } finally {
    // Whatever shows the mode reads it again.
    window.dispatchEvent(new CustomEvent(SESSION_INFO_REFRESH_EVENT));
  }
}
