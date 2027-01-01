export interface RankedTool {
  readonly name: string;
  readonly description: string;
}

interface Match<T> {
  readonly tool: T;
  readonly found: number;
  readonly inName: number;
  readonly inDescription: number;
}

/** Whether the text right after a word, or right before it, still belongs to that word. */
interface Edges {
  readonly startsInside: RegExp;
  readonly endsInside: RegExp;
}

// Marks count as letters: without them, words in Hindi and many other scripts fall apart.
const WORDS = /[\p{L}\p{M}\p{N}]{3,}/gu;
const WORD_EDGES: Edges = { startsInside: /^[\p{L}\p{M}\p{N}]/u, endsInside: /[\p{L}\p{M}\p{N}]$/u };

// Tools have English names, also for people who write "用telegram发送": Latin letters among others are a word of their own.
const LATIN_WORDS = /[a-z0-9]{3,}/g;
const LATIN_ONLY = /^[a-z0-9]+$/;
const LATIN_EDGES: Edges = { startsInside: /^[a-z0-9]/, endsInside: /[a-z0-9]$/ };

// These two are marks as well, but they belong to an emoji and not to the word after it.
const EMOJI_MARKS = /[\uFE0F\u20E3]/g;

const MAX_SEARCH_LENGTH = 32;

/** The tools that match, best first. */
export function rankTools<T extends RankedTool>(query: string, tools: ReadonlyArray<T>): T[] {
  const words = wordsOf(prepare(query));
  if (words.size === 0) return [];

  const ranked = tools
    .map((tool) => matchTool(words, tool))
    .filter((match) => match.found > 0)
    .sort(compareMatches)
    .map((match) => match.tool);
  return withExactNameFirst(query, ranked);
}

function wordsOf(text: string): ReadonlySet<string> {
  return new Set([...(text.match(WORDS) ?? []), ...(text.match(LATIN_WORDS) ?? [])]);
}

/** Several tools can share a name: all of them move to the front, in the order they had. */
function withExactNameFirst<T extends RankedTool>(query: string, ranked: ReadonlyArray<T>): T[] {
  const named = ranked.filter((tool) => tool.name === query);
  const others = ranked.filter((tool) => tool.name !== query);
  return [...named, ...others];
}

function matchTool<T extends RankedTool>(words: ReadonlySet<string>, tool: T): Match<T> {
  const name = prepare(tool.name);
  const description = prepare(tool.description);
  let found = 0;
  let inName = 0;
  let inDescription = 0;
  for (const word of words) {
    const isInName = hasWord(name, word);
    const isInDescription = hasWord(description, word);
    if (isInName) inName += 1;
    if (isInDescription) inDescription += 1;
    if (isInName || isInDescription) found += 1;
  }
  return { tool, found, inName, inDescription };
}

/**
 * The name says what a tool is for, so it decides first. A long description
 * holds many everyday words ("page", "read", "wait") and would win every
 * request written as a sentence.
 */
function compareMatches(a: Match<unknown>, b: Match<unknown>): number {
  return b.inName - a.inName || b.found - a.found || b.inDescription - a.inDescription;
}

function prepare(text: string): string {
  return text.toLowerCase().replace(EMOJI_MARKS, ' ');
}

/** Looks for the word directly, which is several times faster than cutting the text into words. */
function hasWord(text: string, word: string): boolean {
  // `indexOf` can take quadratic time for a long, repetitive word, so it only gets the beginning.
  const beginning = word.slice(0, MAX_SEARCH_LENGTH);
  const edges = LATIN_ONLY.test(word) ? LATIN_EDGES : WORD_EDGES;
  let at = text.indexOf(beginning);
  while (at !== -1) {
    if (isWholeWordAt(text, word, at, edges)) return true;
    // Anything that starts within this occurrence starts in the middle of a word.
    at = text.indexOf(beginning, at + beginning.length);
  }
  return false;
}

function isWholeWordAt(text: string, word: string, at: number, edges: Edges): boolean {
  // Two code units on each side, because a letter can take up two. The place is checked before the word, which can be very long.
  const end = at + word.length;
  return (
    !edges.endsInside.test(text.slice(Math.max(0, at - 2), at)) &&
    text.startsWith(word, at) &&
    !edges.startsInside.test(text.slice(end, end + 2))
  );
}
