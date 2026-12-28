import { useCallback, useEffect, useMemo } from 'react';
import { chatStore, endQueuedEdit, useQueuedEdit } from '@moxxy/client-core';
import type { QueuedMessageModalProps } from './QueuedMessageModal';

export interface QueuedMessageEditor {
  /** Open a waiting message of this chat for editing. */
  readonly open: (id: string) => void;
  /** What the dialog shows, or null while nothing is being edited. */
  readonly dialog: QueuedMessageModalProps | null;
}

/**
 * Changing a message that waits for its turn. What is written lives with the
 * queue, so it is still there after another chat was open, and the message
 * cannot be sent half written. `focusField` runs when the edit ends.
 */
export function useQueuedMessageEditor(workspaceId: string | null, focusField: () => void): QueuedMessageEditor {
  const edit = useQueuedEdit(workspaceId);
  const editing = edit !== null;

  useEffect(() => (editing ? focusField : undefined), [editing, focusField]);

  const open = useCallback(
    (id: string): void => {
      if (workspaceId) chatStore.startEdit(workspaceId, id);
    },
    [workspaceId],
  );

  const dialog = useMemo((): QueuedMessageModalProps | null => {
    if (!workspaceId || !edit) return null;
    const { prompt, attachments = [], inlineAttachments = [], due } = edit;
    return {
      text: prompt,
      files: attachments,
      due,
      canSave: prompt.trim().length + attachments.length + inlineAttachments.length > 0,
      onText: (text) => chatStore.writeEdit(workspaceId, text, attachments),
      onRemoveFile: (path) =>
        chatStore.writeEdit(workspaceId, prompt, attachments.filter((file) => file.path !== path)),
      onSave: () => endQueuedEdit(workspaceId, 'save'),
      onCancel: () => endQueuedEdit(workspaceId, 'cancel'),
    };
  }, [workspaceId, edit]);

  return { open, dialog };
}
