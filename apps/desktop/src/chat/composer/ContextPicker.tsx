import { Button, Icon, Modal, Skeleton, TextArea, TextInput } from '@moxxy/desktop-ui';
import type { useComposerContexts } from './useComposerContexts';

type Picker = NonNullable<ReturnType<typeof useComposerContexts>['picker']>;

export function ContextPicker({ picker }: { readonly picker: Picker }): JSX.Element {
  const { passage } = picker;
  if (passage) return (
    <Modal title={picker.title} onClose={picker.close} width={520}>
      <div className="context-picker">
        <span role="status">{passage.notice}</span>
        <TextArea readOnly autoFocus rows={8} value={passage.text} aria-label="Select a passage"
          onSelect={({ currentTarget }) => passage.select(currentTarget.selectionStart, currentTarget.selectionEnd)} />
        <div className="context-picker__actions">
          <Button type="button" variant="ghost" onClick={passage.back}>Back</Button>
          <Button type="button" variant="primary" disabled={passage.disabled} onClick={passage.take}>Quote selection</Button>
        </div>
      </div>
    </Modal>
  );
  return (
    <Modal title={picker.title} onClose={picker.close} width={520}>
      <div className="context-picker">
        <TextInput type="search" autoFocus aria-label="Filter messages" placeholder="Filter messages"
          value={picker.filter} onChange={(e) => picker.setFilter(e.target.value)} />
        {picker.loading ? <Skeleton.Row /> : picker.notice && <p role="status">{picker.notice}</p>}
        <div className="context-picker__list">
          {picker.rows.map((row) => (
            <div className="context-picker__row" key={row.id}>
              <button type="button" className="context-picker__message"
                onClick={row.toggle} aria-pressed={row.selected} disabled={row.disabled} aria-label={row.label}>
                <span className="context-picker__author">
                  {row.author}
                  {row.selected && <Icon name="check" size={14} />}
                  {row.tooLong && ' · Over 20,000 characters'}
                </span>
                <span>{row.text}</span>
              </button>
              {row.select && <Button type="button" variant="ghost" size="sm" className="context-picker__select"
                onClick={row.select} aria-label={row.selectLabel}>Select text</Button>}
            </div>
          ))}
        </div>
        <Button type="button" variant="primary" onClick={picker.close}>Done</Button>
      </div>
    </Modal>
  );
}
