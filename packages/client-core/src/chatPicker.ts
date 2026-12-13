/**
 * The composer's # menu: while the caret is in a # word, the other chats of the
 * same workspace that answer it, and the draft with a pick put in. A chat is
 * found by its name without regard to case or accents; two chats with one name
 * are told apart by their id. DOM-free, so every surface can use it.
 */
import { useMemo } from 'react';
import { useWordMenu, type WordMenu, type WordQuery } from './useWordMenu.js';

/** One chat the # menu offers: shown by `name`, inserted as `#name`. */
export interface ChatOption {
  readonly id: string;
  readonly name: string;
  /** Set when another chat has the same name: which one this is. */
  readonly description: string;
}

const TYPED = /(?:^|[\s(])#([\p{L}\p{N}_-]*)$/u;
const REST = /^[\p{L}\p{N}_-]*/u;

/** The # word the caret is in, or null when it is in none. */
export function hashQueryAt(text: string, caret: number): WordQuery | null {
  const typed = TYPED.exec(text.slice(0, caret));
  if (!typed) return null;
  const query = typed[1] ?? '';
  const rest = REST.exec(text.slice(caret))?.[0] ?? '';
  return { start: caret - query.length - 1, end: caret + rest.length, query: query + rest };
}

/** Text as a search compares it (a chat's name, a message): lower case, accents gone. */
export function foldText(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/** The chats that answer a # query, without the current one. */
export function chatOptions(
  sessions: ReadonlyArray<{ readonly id: string; readonly name: string }>,
  currentId: string,
  query: string,
  limit = 8,
): ChatOption[] {
  const wanted = foldText(query);
  const others = sessions.filter((s) => s.id !== currentId);
  const names = new Map<string, number>();
  for (const s of others) names.set(foldText(s.name), (names.get(foldText(s.name)) ?? 0) + 1);
  return others
    .filter((s) => foldText(s.name).includes(wanted))
    .slice(0, limit)
    .map((s) => ({
      id: s.id,
      name: s.name,
      description: (names.get(foldText(s.name)) ?? 0) > 1 ? `id ${s.id.slice(0, 8)}` : '',
    }));
}

/** The text with the # word replaced by `#name` and a space, and the caret after that space. */
export function insertHash(text: string, at: WordQuery, name: string): { text: string; caret: number } {
  const after = text.slice(at.end);
  const spaced = /^\s/u.test(after) ? after : ` ${after}`;
  return { text: `${text.slice(0, at.start)}#${name}${spaced}`, caret: at.start + name.length + 2 };
}

export type ChatPicker = WordMenu<ChatOption>;

export function useChatPicker(
  sessions: ReadonlyArray<{ readonly id: string; readonly name: string }>,
  currentId: string,
  draft: string,
  caret: number,
): ChatPicker {
  const query = useMemo(() => hashQueryAt(draft, caret), [draft, caret]);
  const options = useMemo(
    () => (query ? chatOptions(sessions, currentId, query.query) : []),
    [query, sessions, currentId],
  );
  return useWordMenu(query, options, (at, option) => insertHash(draft, at, option.name));
}
