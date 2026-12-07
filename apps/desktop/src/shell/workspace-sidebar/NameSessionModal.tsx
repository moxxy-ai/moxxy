import { useState } from 'react';
import { Button, Modal, ModalFooter, TextInput } from '@moxxy/desktop-ui';

/**
 * Naming dialog shown when the user creates a new session (chat).
 * The name is required — an empty name leaves the Create button disabled,
 * so nothing is created until the user confirms a name.
 */
export function NameSessionModal({
  defaultName,
  onSubmit,
  onCancel,
}: {
  readonly defaultName?: string;
  readonly onSubmit: (name: string) => void;
  readonly onCancel: () => void;
}): JSX.Element {
  const [name, setName] = useState(defaultName ?? '');
  const canSubmit = name.trim().length > 0;
  return (
    <Modal title="New session" onClose={onCancel}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (canSubmit) onSubmit(name);
        }}
        style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
      >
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
          <TextInput autoFocus value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <ModalFooter>
          <Button variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
          <Button
            variant="primary"
            type="submit"
            disabled={!canSubmit}
            style={{ opacity: canSubmit ? 1 : 0.5 }}
          >
            Create
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  );
}