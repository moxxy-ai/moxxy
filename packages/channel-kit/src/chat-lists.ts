import type { ClientSession } from '@moxxy/sdk';

/** One row of a `/tools` or `/skills` list. */
export interface ChatListEntry {
  readonly name: string;
  readonly description: string;
}

/** What the list is called in a chat: `noun` is the plural (`tools`), `command` how to ask for it. */
export interface ChatListLabels {
  readonly noun: string;
  readonly command: string;
  /** The reply when there is nothing to list. */
  readonly empty: string;
}

/**
 * The text a chat bot answers `/tools` or `/skills` with. Every description
 * would not fit (hundreds of tools run past any chat message limit many times
 * over), so without a word it lists only the names and says how to see more;
 * with a word it lists the entries whose name or description has it, with
 * their descriptions.
 */
export function listForChat(entries: ReadonlyArray<ChatListEntry>, word: string, labels: ChatListLabels): string {
  if (entries.length === 0) return labels.empty;
  const sorted = [...entries].sort((a, b) => a.name.localeCompare(b.name));
  const filter = word.trim();
  if (!filter) {
    return (
      `${counted(sorted.length, labels.noun)}. Send ${labels.command} <word> to see the ones that match, with what they do.\n\n` +
      sorted.map((e) => e.name).join('\n')
    );
  }
  const needle = filter.toLowerCase();
  const matches = sorted.filter(
    (e) => e.name.toLowerCase().includes(needle) || e.description.toLowerCase().includes(needle),
  );
  if (matches.length === 0) return `No ${labels.noun} match "${filter}". Send ${labels.command} for the whole list.`;
  const verb = matches.length === 1 ? 'matches' : 'match';
  return (
    `${counted(matches.length, labels.noun)} ${verb} "${filter}":\n\n` +
    matches.map((e) => (e.description ? `${e.name} — ${e.description}` : e.name)).join('\n')
  );
}

/** A chat bot's `/tools [word]` answer. */
export function toolsForChat(session: Pick<ClientSession, 'tools'>, word: string): string {
  return listForChat(session.tools.list(), word, { noun: 'tools', command: '/tools', empty: '(no tools registered)' });
}

/** A chat bot's `/skills [word]` answer. */
export function skillsForChat(session: Pick<ClientSession, 'skills'>, word: string): string {
  const skills = session.skills.list().map((s) => ({ name: s.frontmatter.name, description: s.frontmatter.description }));
  return listForChat(skills, word, { noun: 'skills', command: '/skills', empty: '(no skills discovered)' });
}

function counted(count: number, plural: string): string {
  return `${count} ${count === 1 ? plural.replace(/s$/, '') : plural}`;
}

/**
 * Cut plain text into parts no longer than `limit`, so a long reply arrives as
 * several chat messages instead of being refused. Cuts at line ends where it
 * can (dropping that newline), otherwise mid-line, never inside an emoji.
 */
export function splitPlainText(text: string, limit: number): string[] {
  const parts: string[] = [];
  let rest = text;
  while (rest.length > limit) {
    const newline = rest.lastIndexOf('\n', limit);
    if (newline > 0) {
      parts.push(rest.slice(0, newline));
      rest = rest.slice(newline + 1);
      continue;
    }
    const cut = isHighSurrogate(rest.charCodeAt(limit - 1)) ? limit - 1 : limit;
    parts.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  if (rest) parts.push(rest);
  return parts;
}

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}
