import { Button, Modal, ModalFooter, TextInput } from '@moxxy/desktop-ui';
import { useNameDraft } from './useNameDraft';

/**
 * Names a session before it is created. The name is how the person finds the
 * chat in the sidebar and how other chats address it with `#`, so a blank one
 * is not accepted; Cancel and Escape create nothing.
 */
export function NameSessionModal({
  onSubmit,
  onCancel,
}: {
  readonly onSubmit: (name: string) => void;
  readonly onCancel: () => void;
}): JSX.Element {
  const draft = useNameDraft();
  return (
    <Modal title="New session" onClose={onCancel} width={420}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (draft.canSubmit) onSubmit(draft.trimmedName);
        }}
        style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
      >
        <p
          style={{
            margin: 0,
            fontSize: 'var(--type-ui)',
            color: 'var(--color-text-muted)',
            lineHeight: 1.55,
          }}
        >
          Other chats in this workspace can reach it as #name.
        </p>
        <label
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
            fontSize: 'var(--type-row)',
            fontWeight: 600,
            color: 'var(--color-text-muted)',
          }}
        >
          Name
          <TextInput
            autoFocus
            placeholder="e.g. Test review"
            value={draft.name}
            onChange={(e) => draft.setName(e.target.value)}
          />
        </label>
        <ModalFooter>
          <Button variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
          <Button
            variant="primary"
            type="submit"
            disabled={!draft.canSubmit}
            style={{ opacity: draft.canSubmit ? 1 : 0.5 }}
          >
            Create
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  );
}
