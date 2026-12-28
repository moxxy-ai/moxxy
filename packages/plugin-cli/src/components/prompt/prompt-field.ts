import { nextExternalInsertAction, type ExternalInsert } from './external-insert.js';
import { INITIAL, reducer, type Action, type State } from './reducer.js';

/**
 * What is written in the message field. It lives outside the component, so the
 * words stay when a dialog takes the field's place for a while, and whoever owns
 * the field can put other words in it.
 */
export interface PromptField {
  readonly get: () => State;
  readonly subscribe: (onChange: () => void) => () => void;
  readonly dispatch: (action: Action) => void;
  /** Put a dictated text in, once, however often the field is drawn anew. */
  readonly insertOnce: (insert: ExternalInsert | undefined) => void;
}

export function createPromptField(): PromptField {
  let state = INITIAL;
  let lastInsertId: number | null = null;
  const watching = new Set<() => void>();
  const dispatch = (action: Action): void => {
    state = reducer(state, action);
    for (const onChange of watching) onChange();
  };
  return {
    get: () => state,
    subscribe: (onChange) => {
      watching.add(onChange);
      return () => watching.delete(onChange);
    },
    dispatch,
    insertOnce: (insert) => {
      const { lastId, action } = nextExternalInsertAction(lastInsertId, insert);
      lastInsertId = lastId;
      if (action) dispatch(action);
    },
  };
}
