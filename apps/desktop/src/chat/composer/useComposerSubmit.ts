/**
 * Composer send orchestration as a focused hook.
 *
 * Owns the send-side callbacks: `submit` (ship the draft + staged
 * attachments, then clear), `startIn` (switch the mode, then
 * submit a prompt in it) and `startGoal` (the one-click goal: `startIn` goal
 * mode — it auto-approves its own tool calls internally and hands back to the
 * previous mode when the objective concludes, so no session-wide auto-approve
 * flip is needed).
 *
 * The composer still owns the draft/attachment STATE and passes the values +
 * clear callbacks in, so this hook stays a thin orchestration layer over
 * `onSend` + the IPC.
 */
import { useCallback } from 'react';
import { sendInMode } from '../modes/send-in-mode';
import type { ComposerAttachment } from './useComposerAttachments';

export interface UseComposerSubmitArgs {
  readonly ready: boolean;
  readonly canSubmit: boolean;
  readonly draft: string;
  readonly attachments: ReadonlyArray<ComposerAttachment>;
  readonly workspaceId: string;
  readonly onSend: (
    prompt: string,
    attachments?: ReadonlyArray<ComposerAttachment>,
  ) => void;
  /** Clear the draft after a successful send. */
  readonly clearDraft: () => void;
  /** Drop the staged attachments after a successful send. */
  readonly clearAttachments: () => void;
  /** Close the goal modal once a goal run starts. */
  readonly closeGoal: () => void;
}

export interface ComposerSubmit {
  readonly submit: () => void;
  /** Switch to `mode`, then send `prompt` in it. */
  readonly startIn: (mode: string, prompt: string) => void;
  readonly startGoal: (objective: string) => void;
}

export function useComposerSubmit({
  ready,
  canSubmit,
  draft,
  attachments,
  workspaceId,
  onSend,
  clearDraft,
  clearAttachments,
  closeGoal,
}: UseComposerSubmitArgs): ComposerSubmit {
  const submit = useCallback(() => {
    if (!canSubmit) return;
    onSend(draft, attachments.length > 0 ? attachments : undefined);
    clearDraft();
    clearAttachments();
  }, [canSubmit, draft, attachments, onSend, clearDraft, clearAttachments]);

  // Switch the mode and start on the typed prompt in it: the one-click goal
  // (the TUI's `/goal <objective>`) and a slash line such as `/plan <prompt>`.
  const startIn = useCallback(
    (mode: string, prompt: string): void => {
      if (!ready) return;
      const trimmed = prompt.trim();
      if (!trimmed) return;
      // Clear the composer up front (the input is consumed).
      clearDraft();
      clearAttachments();
      closeGoal();
      void sendInMode({
        workspaceId,
        modes: [mode],
        prompt: trimmed,
        attachments: attachments.length > 0 ? attachments : undefined,
        onSend,
      });
    },
    [ready, attachments, workspaceId, onSend, clearDraft, clearAttachments, closeGoal],
  );

  // Tool approval needs no flip here — goal mode auto-approves internally
  // for the duration of the run only.
  const startGoal = useCallback((objective: string): void => startIn('goal', objective), [startIn]);

  return { submit, startIn, startGoal };
}
