/**
 * The composer's @ menu wired to its textarea. What the menu offers is
 * `useMentionPicker` (client-core); the wiring is `useWordMenuInDraft`.
 */

import { useState, type RefObject } from 'react';
import { useMentionPicker, type MentionOption } from '@moxxy/client-core';
import type { SkillInfo } from '@moxxy/sdk';
import type { MenuKey } from './menu-keys';
import { useWordMenuInDraft, type WordMenuInDraft } from './useWordMenuInDraft';

/** The part of a textarea key event the menu reads. */
export type MentionKey = MenuKey;

export type ComposerMentions = WordMenuInDraft<MentionOption>;

export function useComposerMentions(
  skills: ReadonlyArray<SkillInfo> | undefined,
  draft: string,
  setDraft: (text: string) => void,
  textarea: RefObject<HTMLTextAreaElement | null>,
): ComposerMentions {
  const [caret, setCaret] = useState(0);
  const picker = useMentionPicker(skills, draft, caret);
  return useWordMenuInDraft(picker, setDraft, setCaret, textarea);
}
