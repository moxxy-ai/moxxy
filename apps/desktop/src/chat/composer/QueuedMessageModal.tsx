import { useEffect, useId, useRef, type KeyboardEvent } from 'react';
import { Button, Modal, ModalFooter } from '@moxxy/desktop-ui';
import { AttachmentChip } from './AttachmentChip';

export interface QueuedMessageModalProps {
  readonly text: string;
  readonly files: ReadonlyArray<{ readonly path: string; readonly name: string }>;
  /** The message's turn came during the edit: closing the dialog sends it. */
  readonly due: boolean;
  readonly canSave: boolean;
  readonly onText: (text: string) => void;
  readonly onRemoveFile: (path: string) => void;
  readonly onSave: () => void;
  readonly onCancel: () => void;
}

/** A message that waits in the queue, whole, to be changed before it is sent. */
export function QueuedMessageModal({
  text,
  files,
  due,
  canSave,
  onText,
  onRemoveFile,
  onSave,
  onCancel,
}: QueuedMessageModalProps): JSX.Element {
  const hintId = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const input = field.current;
    if (!input) return;
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
    input.scrollTop = input.scrollHeight;
  }, []);

  const save = (): void => {
    if (canSave) onSave();
  };
  // The same keys as in the composer's field, where the message was written.
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    save();
  };

  return (
    <Modal title="Edit queued message" onClose={onCancel} width={560} describedById={hintId}>
      <form
        className="queued-edit"
        onSubmit={(event) => {
          event.preventDefault();
          // React hands a dialog's events to the composer's form around it, which would send its draft.
          event.stopPropagation();
          save();
        }}
      >
        <textarea
          ref={field}
          className="queued-edit__text"
          aria-label="Message"
          value={text}
          onChange={(event) => onText(event.target.value)}
          onKeyDown={onKeyDown}
        />
        {files.length > 0 && (
          <div className="queued-edit__files">
            {files.map((file) => (
              <AttachmentChip
                key={file.path}
                name={file.name}
                path={file.path}
                onRemove={() => onRemoveFile(file.path)}
              />
            ))}
          </div>
        )}
        <p id={hintId} className="queued-edit__hint" aria-live="polite">
          {due
            ? 'The chat is waiting for this message. It is sent as soon as you save or cancel.'
            : 'It keeps its place in the queue and is not sent while you edit it.'}
        </p>
        <ModalFooter>
          <Button variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" disabled={!canSave} style={{ opacity: canSave ? 1 : 0.5 }}>
            Save
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  );
}
