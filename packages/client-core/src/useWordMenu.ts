/**
 * What the composer's word menus share (@ skills, # chats): while the caret is
 * in a word that opens the menu, the options that answer it, a highlighted one,
 * the draft with a pick put in, and Escape closing it for that word.
 */
import { useEffect, useState } from 'react';

/** The word being typed: where it starts (its opening character), where it ends, and what follows that character. */
export interface WordQuery {
  readonly start: number;
  readonly end: number;
  readonly query: string;
}

export interface WordMenu<O> {
  readonly open: boolean;
  readonly options: ReadonlyArray<O>;
  readonly active: number;
  /** Moves the highlight, wrapping around the list. */
  move(delta: 1 | -1): void;
  /** The draft with the option (the highlighted one by default) put in, or null when the menu has nothing. */
  pick(index?: number): { text: string; caret: number } | null;
  /** The option a pick would put in (the highlighted one by default). */
  optionAt(index?: number): O | undefined;
  /** Closes the menu until another such word is started. */
  dismiss(): void;
}

export function useWordMenu<O>(
  query: WordQuery | null,
  options: ReadonlyArray<O>,
  insert: (query: WordQuery, option: O) => { text: string; caret: number },
): WordMenu<O> {
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);
  const [highlight, setHighlight] = useState({ query: '', index: 0 });
  // Escape closes the menu for one word: once the caret has left it, the word typed anew opens it again.
  useEffect(() => {
    if (query === null) setDismissedAt(null);
  }, [query]);

  const open = query !== null && options.length > 0 && dismissedAt !== query.start;
  // Typing more narrows the list, so the highlight goes back to its top.
  const active = query && highlight.query === query.query ? Math.min(highlight.index, options.length - 1) : 0;

  return {
    open,
    options,
    active,
    move: (delta) => {
      if (!query || options.length === 0) return;
      setHighlight({ query: query.query, index: (active + delta + options.length) % options.length });
    },
    pick: (index = active) => {
      const option = options[index];
      if (!query || !option) return null;
      return insert(query, option);
    },
    optionAt: (index = active) => options[index],
    dismiss: () => {
      if (query) setDismissedAt(query.start);
    },
  };
}
