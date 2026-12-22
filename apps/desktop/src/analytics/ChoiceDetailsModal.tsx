import { Modal } from '@moxxy/desktop-ui';
import { CHOICE_DETAILS, LEGAL_NOTE, NEVER_COLLECTED, type ChoiceKey } from './analytics-details';

/** The exact data behind one analytics choice. Presentational. */
export function ChoiceDetailsModal({ choice, onClose }: { readonly choice: ChoiceKey; readonly onClose: () => void }): JSX.Element {
  const details = CHOICE_DETAILS[choice];
  return (
    <Modal title={details.label} onClose={onClose} width={460}>
      <div className="privacy-details">
        <h3>What is collected</h3>
        <ul>
          {details.collects.map((line) => <li key={line}>{line}</li>)}
        </ul>
        <h3>Why</h3>
        <p>{details.why}</p>
        <h3>Never collected</h3>
        <p>{NEVER_COLLECTED}</p>
        <h3>How long</h3>
        <p>{details.keptFor}</p>
        <h3>Your consent</h3>
        <p>{LEGAL_NOTE}</p>
      </div>
    </Modal>
  );
}
