import { Button, Icon, Modal, Skeleton, TextInput } from '@moxxy/desktop-ui';
import type { useComposerContexts } from './useComposerContexts';

type Picker = NonNullable<ReturnType<typeof useComposerContexts>['picker']>;

export function ContextPicker({ picker }: { readonly picker: Picker }): JSX.Element {
  return (
    <Modal title={picker.title} onClose={picker.close} width={520}>
      <div className="context-picker">
        <TextInput type="search" autoFocus aria-label="Filter messages" placeholder="Filter messages"
          value={picker.filter} onChange={(e) => picker.setFilter(e.target.value)} />
        {picker.loading ? <Skeleton.Row /> : picker.notice && <p role="status">{picker.notice}</p>}
        <div className="context-picker__list">
          {picker.rows.map((row) => (
            <button type="button" className="context-picker__message" key={row.id}
              onClick={row.toggle} aria-pressed={row.selected} disabled={row.disabled} aria-label={row.label}>
              <span className="context-picker__author">
                {row.author}
                {row.selected && <Icon name="check" size={14} />}
                {row.tooLong && ' · Over 20,000 characters'}
              </span>
              <span>{row.text}</span>
            </button>
          ))}
        </div>
        <Button type="button" variant="primary" onClick={picker.close}>Done</Button>
      </div>
    </Modal>
  );
}
