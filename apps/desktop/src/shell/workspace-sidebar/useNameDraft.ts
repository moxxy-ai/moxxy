import { useState } from 'react';

export interface NameDraft {
  readonly name: string;
  readonly trimmedName: string;
  /** False for an empty name or one made only of spaces. */
  readonly canSubmit: boolean;
  readonly setName: (name: string) => void;
}

/** The text of a name field, for dialogs that must not accept a blank name. */
export function useNameDraft(initial = ''): NameDraft {
  const [name, setName] = useState(initial);
  const trimmedName = name.trim();
  return { name, trimmedName, canSubmit: trimmedName.length > 0, setName };
}
