import { useEffect, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { composerDraftStore, joinTexts, usePendingComposerDraft } from '@moxxy/client-core';
import { isEditableTarget } from '@/hotkeys/chord';
import type { ComposerAttachment } from './useComposerAttachments';

/**
 * Puts what was staged for a chat in its field, for the person to review and
 * send: a text handed over by an app ("Send to chat"), or messages the chat did
 * not take. It comes after what is already being written. One rule for the
 * desktop composer and the Mini Chat's.
 */
export function useStagedDraft(
  workspaceId: string | null,
  inputRef: RefObject<HTMLTextAreaElement>,
  setDraft: Dispatch<SetStateAction<string>>,
  addAttachment: (file: ComposerAttachment) => void,
): void {
  const staged = usePendingComposerDraft(workspaceId);
  useEffect(() => {
    if (!workspaceId || !staged) return;
    composerDraftStore.takeDraft(workspaceId);
    setDraft((current) => joinTexts([current, staged.text]));
    staged.attachments.forEach(addAttachment);
    requestAnimationFrame(() => {
      const input = inputRef.current;
      if (!input) return;
      // Messages can come back at any time: never take the keyboard from another field.
      const active = document.activeElement;
      if (active !== input && isEditableTarget(active)) return;
      input.focus();
      input.selectionStart = input.selectionEnd = input.value.length;
    });
  }, [staged, workspaceId, inputRef, setDraft, addAttachment]);
}
