/**
 * The composer's # menu: while the caret is in a # word, the other sessions
 * in the same workspace that answer it, a highlighted one, and the draft with
 * a pick put in. DOM-free, so it carries no composer of its own.
 *
 * Unlike the @ skill picker (which is pure — skills are static), the # picker
 * needs the live session list from the desks store, so it takes that as input.
 */

import { useEffect, useMemo, useState } from 'react';
import type { DeskSession } from '@moxxy/desktop-ipc-contract';

/** The # word being typed: where it starts (its `#`), where it ends, and what follows the `#`. */
export interface HashQuery {
  readonly start: number;
  readonly end: number;
  readonly query: string;
}

const TYPED = /(?:^|[\s(])#([\p{L}\p{N}_-]*)$/u;
const REST = /^[\p{L}\p{N}_-]*/u;

/** The # word the caret is in, or null when it is in none. */
export function hashQueryAt(text: string, caret: number): HashQuery | null {
  const typed = TYPED.exec(text.slice(0, caret));
  if (!typed) return null;
  const query = typed[1] ?? '';
  const rest = REST.exec(text.slice(caret))?.[0] ?? '';
  return { start: caret - query.length - 1, end: caret + rest.length, query: query + rest };
}

/** One session the # menu offers: shown by `name`, inserted as `#name`. */
export interface HashOption {
  readonly id: string;
  readonly name: string;
  readonly token: string;
}

/** The sessions that answer a # query, excluding the current one. */
export function hashOptions(
  sessions: ReadonlyArray<DeskSession>,
  currentId: string,
  query: string,
  limit = 8,
): HashOption[] {
  const wanted = query.toLowerCase();
  return sessions
    .filter((s) => s.id !== currentId)
    .filter((s) => s.name.toLowerCase().includes(wanted))
    .slice(0, limit)
    .map((s) => ({ id: s.id, name: s.name, token: s.name }));
}

/** The text with the # word replaced by `#token` and a space, and the caret after that space. */
export function insertHash(text: string, at: HashQuery, token: string): { text: string; caret: number } {
  const after = text.slice(at.end);
  const spaced = /^\s/u.test(after) ? after : ` ${after}`;
  const next = `${text.slice(0, at.start)}#${token}${spaced}`;
  return { text: next, caret: at.start + token.length + 2 };
}

export interface HashPicker {
  readonly open: boolean;
  readonly options: ReadonlyArray<HashOption>;
  readonly active: number;
  /** Moves the highlight, wrapping around the list. */
  move(delta: 1 | -1): void;
  /** The draft with the option (the highlighted one by default) put in, or null when the menu has nothing. */
  pick(index?: number): { text: string; caret: number } | null;
  /** Closes the menu until another # word is started. */
  dismiss(): void;
}

export function useHashPicker(
  sessions: ReadonlyArray<DeskSession>,
  currentId: string,
  draft: string,
  caret: number,
): HashPicker {
  const query = useMemo(() => hashQueryAt(draft, caret), [draft, caret]);
  const options = useMemo(
    () => (query ? hashOptions(sessions, currentId, query.query) : []),
    [query, sessions, currentId],
  );
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);
  const [highlight, setHighlight] = useState({ query: '', index: 0 });
  // Escape closes the menu for one # word: once the caret has left it, a # typed anew opens it again.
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
      return insertHash(draft, query, option.token);
    },
    dismiss: () => {
      if (query) setDismissedAt(query.start);
    },
  };
}