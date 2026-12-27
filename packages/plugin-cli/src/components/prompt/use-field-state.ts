import { useLayoutEffect, useReducer } from 'react';
import type { PromptField } from './prompt-field.js';
import type { State } from './reducer.js';

/**
 * What the field holds, drawn anew at every change. A held key or an unmarked
 * paste makes many changes in one go. React takes fifty in a row for an endless
 * loop when each drawing leaves an effect behind, as useSyncExternalStore does,
 * so this one subscribes once and leaves none.
 */
export function useFieldState(field: PromptField): State {
  const [, redraw] = useReducer((drawn: number) => drawn + 1, 0);
  useLayoutEffect(() => field.subscribe(redraw), [field]);
  return field.get();
}
