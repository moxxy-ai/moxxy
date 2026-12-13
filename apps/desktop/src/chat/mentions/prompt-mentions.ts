import { chatMentionRanges } from '@moxxy/client-core';
import type { MentionedChat, UserPromptAttachment } from '@moxxy/sdk';
import { skillMentionRanges } from '@moxxy/sdk/skill-mentions';

type CalledSkill = NonNullable<UserPromptAttachment['skillMention']>;

export type PromptPart = string | {
  readonly start: number;
  readonly text: string;
  readonly label: string;
} & (
  | { readonly kind: 'chat'; readonly chat: MentionedChat }
  | { readonly kind: 'skill'; readonly skill: CalledSkill; readonly icon: 'monitor' | 'globe' | 'spark' }
);

/** Split once, keeping the exact text between mentions, including line breaks. */
export function promptParts(text: string, chats: readonly MentionedChat[], skills: readonly CalledSkill[]): PromptPart[] {
  const ranges = [...chatMentionRanges(text, chats), ...skillMentionRanges(text, skills)];
  const parts: PromptPart[] = [];
  let cursor = 0;
  for (const range of ranges.sort((a, b) => a.start - b.start)) {
    const { start, end } = range;
    if (start < cursor) continue;
    if (start > cursor) parts.push(text.slice(cursor, start));
    const raw = text.slice(start, end);
    if ('chat' in range) {
      parts.push({ start, text: raw, label: raw, kind: 'chat', chat: range.chat });
    } else {
      const { skill } = range;
      const icon = skill.name === 'computer-control' ? 'monitor' : skill.name === 'browser' ? 'globe' : 'spark';
      parts.push({ start, text: raw, label: skill.label || raw.slice(1), kind: 'skill', skill, icon });
    }
    cursor = end;
  }
  if (cursor < text.length) parts.push(text.slice(cursor));
  return parts;
}

function recordedSkill(item: UserPromptAttachment): CalledSkill | undefined {
  if (item.kind !== 'file') return undefined;
  if (item.skillMention) return item.skillMention;
  // Older prompts only recorded the generated file. A file name alone is not evidence of a call.
  if (!item.name?.endsWith(' skill') || !item.content.startsWith('The user called this skill with an @ mention:')) return undefined;
  const name = item.name.slice(0, -' skill'.length);
  if (name === 'computer-control') return { name, label: 'Computer Use', aliases: ['computer_use', 'komputer'] };
  if (name === 'browser') return { name, label: 'Moxxy Browser', aliases: ['moxxy_browser', 'przegladarka'] };
  return { name };
}

export function sentPrompt(text: string, chats: readonly MentionedChat[], attachments: readonly UserPromptAttachment[]) {
  const items = attachments.map((att, index) => ({ att, index, skill: recordedSkill(att) }));
  const parts = promptParts(text, chats, items.flatMap(({ skill }) => skill ? [skill] : []));
  const inline = new Set(parts.flatMap((part) => typeof part === 'string' ? [] : [part.kind === 'chat' ? part.chat : part.skill]));
  return {
    parts,
    chats: chats.filter((chat) => !inline.has(chat)),
    // Keep original positions for loading large attachments from the event log.
    files: items.filter(({ skill }) => !skill || !inline.has(skill)),
  };
}
