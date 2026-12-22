import { useState } from 'react';
import { ChoiceDetailsModal } from './ChoiceDetailsModal';
import { CHOICE_DETAILS, type ChoiceKey } from './analytics-details';

/** Open/close state for one "Read more" window. */
export function useReadMore() {
  const [open, setOpen] = useState(false);
  return { open, show: () => setOpen(true), hide: () => setOpen(false) };
}

/** A link-style button that opens the exact-data window for one choice. */
export function ReadMore({ choice }: { readonly choice: ChoiceKey }): JSX.Element {
  const { open, show, hide } = useReadMore();
  return (
    <>
      <button type="button" className="privacy-readmore" aria-label={`Read more about ${CHOICE_DETAILS[choice].label}`} onClick={show}>
        Read more
      </button>
      {open && <ChoiceDetailsModal choice={choice} onClose={hide} />}
    </>
  );
}
