/**
 * The composer's # menu wired to its textarea: where the caret is, the keys the
 * open menu takes before the composer, and a pick put into the draft with the
 * caret after it. What the menu offers is `useHashPicker` (this file).
 */

import { useState, type RefObject } from 'react';
import type { DeskSession } from '@moxxy/desktop-ipc-contract';
import { useHashPicker, type HashOption } from './useHashPicker';

/** The part of a textarea key event the menu reads. */
export interface HashKey {
  readonly key: string;
  readonly shiftKey: boolean;
  readonly nativeEvent: { readonly isComposing: boolean };
  preventDefault(): void;
}

export interface ComposerHash {
  readonly open: boolean;
  readonly options: ReadonlyArray<HashOption>;
  readonly active: number;
  /** Puts the option (the highlighted one by default) into the draft. */
  pick(index?: number): void;
  /** Follows the caret, from the textarea's change and select events. */
  trackCaret(field: { readonly selectionStart: number }): void;
  /** Handles a key the open menu takes (arrows, Enter/Tab, Escape); true when the composer must not handle it. */
  handleKey(event: HashKey): boolean;
}

export function useComposerHash(
  sessions: ReadonlyArray<DeskSession>,
  currentId: string,
  draft: string,
  setDraft: (text: string) => void,
  textarea: RefObject<HTMLTextAreaElement | null>,
): ComposerHash {
  const [caret, setCaret] = useState(0);
  const picker = useHashPicker(sessions, currentId, draft, caret);

  const pick = (index?: number): void => {
    const picked = picker.pick(index);
    if (!picked) return;
    setDraft(picked.text);
    setCaret(picked.caret);
    // The textarea gets its new value on the next render; the caret is placed after it.
    requestAnimationFrame(() => {
      const field = textarea.current;
      if (!field) return;
      field.focus();
      field.selectionStart = field.selectionEnd = picked.caret;
    });
  };

  const handleKey = (event: HashKey): boolean => {
    if (!picker.open || event.nativeEvent.isComposing) return false;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      picker.move(event.key === 'ArrowDown' ? 1 : -1);
      return true;
    }
    if ((event.key === 'Enter' && !event.shiftKey) || event.key === 'Tab') {
      event.preventDefault();
      pick();
      return true;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      picker.dismiss();
      return true;
    }
    return false;
  };

  return {
    open: picker.open,
    options: picker.options,
    active: picker.active,
    pick,
    trackCaret: (field) => setCaret(field.selectionStart),
    handleKey,
  };
}