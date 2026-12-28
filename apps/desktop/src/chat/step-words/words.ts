import { oneLine, truncate } from '@moxxy/chat-model';

const NAME_MAX = 64;

/** Steps of one kind in a row can be told as one line, by how many things they touched. */
export interface StepGroup {
  readonly key: string;
  /** Full paths or patterns: they tell two things apart and are never shown. */
  readonly targets: ReadonlyArray<string>;
  readonly many: (count: number) => string;
}

/** One step of an agent as a person would tell it. */
export interface StepWords {
  readonly now: string;
  readonly done: string;
  readonly group?: StepGroup;
}

export const words = (now: string, done: string, group?: StepGroup): StepWords => ({ now, done, ...(group ? { group } : {}) });

export const shortName = (text: string, max = NAME_MAX): string => truncate(oneLine(text), max);

/** What someone named in their own words, in quotes; nothing stays nothing. */
export const quotedPhrase = (text: string, max?: number): string => {
  const phrase = shortName(text, max);
  return phrase ? `“${phrase}”` : '';
};

const baseName = (path: string): string => path.split(/[\\/]/).filter(Boolean).pop() ?? '';

function fileWords(now: string, done: string, many: string) {
  return (paths: ReadonlyArray<string>): StepWords => {
    const count = new Set(paths).size;
    const name = shortName(baseName(paths[0] ?? '')) || 'a file';
    const what = count > 1 ? `${count} files` : name;
    return words(`${now} ${what}`, `${done} ${what}`, { key: done, targets: paths, many: (n) => `${many} ${n} files` });
  };
}

export const readWords = fileWords('Reading', 'Read', 'Looked through');
export const editWords = fileWords('Editing', 'Edited', 'Edited');
export const writeWords = fileWords('Writing', 'Wrote', 'Wrote');

/** What a search pattern looks for, or nothing when only a machine can read it. */
function plainPattern(pattern: string): string {
  const [first = ''] = pattern.split(/\\?\|/);
  const plain = first.replace(/\\b|^\^|\$$/g, '').replace(/\\([.\-/"'])/g, '$1').trim();
  return /[\\[\](){}*+?]/.test(plain) ? '' : shortName(plain, 48);
}

export function searchWords(pattern: string): StepWords {
  const plain = plainPattern(pattern);
  const what = plain ? `for “${plain}”` : 'the files';
  return words(`Searching ${what}`, `Searched ${what}`, { key: 'search', targets: [pattern], many: (n) => `Searched for ${n} things` });
}

/** A name pattern: its extension as ".ts files", a full name as itself. */
export function findWords(pattern: string): StepWords {
  const name = baseName(pattern);
  const extension = /^\*+(\.[\w.]+)$/.exec(name)?.[1];
  const what = extension ? `${extension} files` : name && !/[*?[\]{}]/.test(name) ? shortName(name) : 'files';
  return words(`Looking for ${what}`, `Looked for ${what}`);
}

/** The host of a web address, and nothing else of it. */
export function hostOf(address: string): string {
  try {
    const url = new URL(address);
    return url.protocol === 'https:' || url.protocol === 'http:' ? shortName(url.hostname) : '';
  } catch {
    return '';
  }
}
