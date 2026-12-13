/**
 * The chat's @ menu: while the caret is in an @ word, the skills that answer it
 * (Computer Use, Moxxy Browser, …), a highlighted one, and the draft with a pick
 * put in. DOM-free, so it carries no composer of its own; what a
 * mention does is decided by the runner when the prompt arrives, not here.
 */

import { useMemo } from 'react';
import type { SkillInfo } from '@moxxy/sdk';
import { useWordMenu, type WordMenu } from './useWordMenu.js';
// The subpath, not the barrel: the barrel reaches node-only modules a renderer cannot bundle.
import { insertMention, mentionOptions, mentionQueryAt, type MentionOption } from '@moxxy/sdk/skill-mentions';

export type { MentionOption } from '@moxxy/sdk/skill-mentions';
/** The skills that answer a typed word, for a menu other than the @ one (the composer's slash menu). */
export { mentionOptions } from '@moxxy/sdk/skill-mentions';

/** The @ menu: the skills that answer the @ word the caret is in. */
export type MentionPicker = WordMenu<MentionOption>;

export function useMentionPicker(
  skills: ReadonlyArray<SkillInfo> | undefined,
  draft: string,
  caret: number,
): MentionPicker {
  const query = useMemo(() => mentionQueryAt(draft, caret), [draft, caret]);
  const options = useMemo(
    () => (query && skills ? mentionOptions(skills, query.query) : []),
    [query, skills],
  );
  return useWordMenu(query, options, (at, option) => insertMention(draft, at, option.token));
}
