/**
 * A word menu (@ skills, # chats) wired to the composer's textarea: a pick is
 * put into the draft with the caret after it, the caret is followed from the
 * field, and the open menu takes its keys before the composer.
 */
import type { RefObject } from 'react';
import type { WordMenu } from '@moxxy/client-core';
import { handleMenuKey, type MenuKey } from './menu-keys';

export interface WordMenuInDraft<O> {
  readonly open: boolean;
  readonly options: ReadonlyArray<O>;
  readonly active: number;
  /** Puts the option (the highlighted one by default) into the draft. */
  pick(index?: number): void;
  /** Follows the caret, from the textarea's change and select events. */
  trackCaret(field: { readonly selectionStart: number }): void;
  /** Handles a key the open menu takes (arrows, Enter/Tab, Escape); true when the composer must not handle it. */
  handleKey(event: MenuKey): boolean;
}

export function useWordMenuInDraft<O>(
  menu: WordMenu<O>,
  setDraft: (text: string) => void,
  setCaret: (caret: number) => void,
  textarea: RefObject<HTMLTextAreaElement | null>,
  onPicked?: (option: O) => void,
): WordMenuInDraft<O> {
  const pick = (index?: number): void => {
    const option = menu.optionAt(index);
    const picked = menu.pick(index);
    if (!picked || option === undefined) return;
    setDraft(picked.text);
    setCaret(picked.caret);
    onPicked?.(option);
    // The textarea gets its new value on the next render; the caret is placed after it.
    requestAnimationFrame(() => {
      const field = textarea.current;
      if (!field) return;
      field.focus();
      field.selectionStart = field.selectionEnd = picked.caret;
    });
  };
  return {
    open: menu.open,
    options: menu.options,
    active: menu.active,
    pick,
    trackCaret: (field) => setCaret(field.selectionStart),
    handleKey: (event) => handleMenuKey(menu, event, () => pick()),
  };
}
