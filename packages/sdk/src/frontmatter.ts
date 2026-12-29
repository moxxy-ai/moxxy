/**
 * Canonical minimal Markdown + YAML-subset frontmatter parser.
 *
 * Pure string work, zero dependencies (node builtins only). This is the single
 * home for the mini-parser that was previously copy-pasted into
 * `packages/core/src/skills/parse.ts` and `packages/plugin-memory/src/parse.ts`.
 * The plugin-memory copy had diverged (its inline-array scalar split on bare
 * commas and dropped null/float typing); this module keeps the more-correct
 * `core` behavior — depth/quote-aware inline arrays via {@link splitArray},
 * `null`/`~`, and float parsing — so both packages share one source of truth.
 *
 * Supports a deliberately tiny YAML subset:
 *   - `key: value` scalars (string/number/float/bool/null, with quote stripping)
 *   - inline arrays `key: [a, b, "c d"]` (depth- and quote-aware)
 *   - block-list arrays (`key:` followed by `  - item` lines)
 *   - block scalars (`key: >-` / `key: |` followed by indented lines), the
 *     form Claude Code and Codex skills often give a long `description`
 *   - a plain or quoted value that goes on over indented lines
 *   - a nested map (`metadata:` / `schedule:` followed by indented `key: value`
 *     lines), whose fields stay inside it
 * Comments (`#`) and blank lines are skipped. Anything not recognized is left
 * out of the frontmatter object.
 */

export interface ParsedFrontmatter {
  frontmatter: Record<string, unknown>;
  body: string;
}

const FRONTMATTER_FENCE = '---';
const OPENING_FENCE_LF = FRONTMATTER_FENCE + '\n';
const OPENING_FENCE_CRLF = FRONTMATTER_FENCE + '\r\n';

/**
 * Split a `---`-fenced Markdown document into its parsed frontmatter and body.
 *
 * If the content does not open with a `---` fence (LF or CRLF), or the closing
 * `---` is missing, returns `{ frontmatter: {}, body: <original content> }`
 * unchanged. The body excludes the closing fence and its trailing newline.
 */
export function parseFrontmatterFile(raw: string): ParsedFrontmatter {
  // PowerShell and some editors start a UTF-8 file with a byte order mark.
  const content = raw.startsWith('\uFEFF') ? raw.slice(1) : raw;
  if (!content.startsWith(OPENING_FENCE_LF) && !content.startsWith(OPENING_FENCE_CRLF)) {
    return { frontmatter: {}, body: content };
  }
  const fenceLen = content.startsWith(OPENING_FENCE_CRLF) ? OPENING_FENCE_CRLF.length : OPENING_FENCE_LF.length;
  const rest = content.slice(fenceLen);
  const endMatch = /\r?\n---(?:\r?\n|$)/.exec(rest);
  if (!endMatch) return { frontmatter: {}, body: content };
  return {
    frontmatter: parseFrontmatter(rest.slice(0, endMatch.index)),
    body: rest.slice(endMatch.index + endMatch[0].length),
  };
}

/** Parse the inner text of a frontmatter block into a key/value object. */
export function parseFrontmatter(text: string): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const trimmed = (lines[i] ?? '').trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const colon = trimmed.indexOf(':');
    if (colon === -1) continue;
    const key = trimmed.slice(0, colon).trim();
    const raw = trimmed.slice(colon + 1).trim();

    const block = BLOCK_SCALAR.exec(raw);
    if (block) {
      const keyIndent = indentOf(lines[i] ?? '');
      const blockLines: string[] = [];
      while (i + 1 < lines.length && ((lines[i + 1] ?? '').trim() === '' || indentOf(lines[i + 1] ?? '') > keyIndent)) {
        i += 1;
        blockLines.push(lines[i] ?? '');
      }
      result[key] = blockScalar(blockLines, block[1] === '>', block[2] ?? '');
      continue;
    }

    const more = linesOfValue(lines, i, raw === '');
    i += more.length;
    result[key] = raw === '' ? parseBlock(more) : parseScalar([raw, ...more.map((line) => line.trim())].filter(Boolean).join(' '));
  }
  return result;
}

const LIST_ITEM = /^\s*-(?:\s|$)/;
const MAP_ENTRY = /^\s*[\w-]+:(?:\s|$)/;

/** The lines after line `at` that belong to its value: the deeper-indented ones, and a list written at the key's own indent. */
function linesOfValue(lines: ReadonlyArray<string>, at: number, listAllowed: boolean): string[] {
  const keyIndent = indentOf(lines[at] ?? '');
  const out: string[] = [];
  for (const line of lines.slice(at + 1)) {
    const inside = line.trim() === '' || indentOf(line) > keyIndent || (listAllowed && indentOf(line) === keyIndent && LIST_ITEM.test(line));
    if (!inside) break;
    out.push(line);
  }
  return out;
}

/** What stands under a key with nothing after its colon: a list, a nested map, or text that starts on the next line. */
function parseBlock(block: ReadonlyArray<string>): unknown {
  const lines = block.filter((line) => line.trim() !== '' && !line.trim().startsWith('#'));
  const first = lines[0];
  if (first === undefined) return '';
  if (LIST_ITEM.test(first)) {
    // Only the items' own lines: a map in an item keeps its first field, the rest is not ours to read.
    const items = lines.filter((line) => LIST_ITEM.test(line) && indentOf(line) === indentOf(first));
    return items.map((line) => parseScalar(line.replace(/^\s*-\s*/, '').trim()));
  }
  if (MAP_ENTRY.test(first)) return parseFrontmatter(lines.join('\n'));
  return parseScalar(lines.map((line) => line.trim()).join(' '));
}

/** `|` / `>` with an optional chomping (`-`, `+`) and indentation digit, in either order. */
const BLOCK_SCALAR = /^([|>])(?:([+-])[1-9]?|[1-9]([+-])?)?$/;

function indentOf(line: string): number {
  return line.length - line.trimStart().length;
}

/**
 * A YAML block scalar: `|` keeps line breaks, `>` folds lines into one
 * paragraph (blank and more-indented lines keep their breaks). Chomping:
 * `-` drops the final line break, `+` keeps trailing blank lines, none keeps one.
 */
function blockScalar(raw: ReadonlyArray<string>, folded: boolean, chomp: string): string {
  const first = raw.find((line) => line.trim() !== '');
  const indent = first === undefined ? 0 : indentOf(first);
  const lines = raw.map((line) => (line.trim() === '' ? '' : line.slice(indent)));
  let trailing = 0;
  while (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
    trailing += 1;
  }
  const text = folded ? foldLines(lines) : lines.join('\n');
  if (text === '' || chomp === '-') return text;
  return text + '\n' + (chomp === '+' ? '\n'.repeat(trailing) : '');
}

function foldLines(lines: ReadonlyArray<string>): string {
  let out = '';
  let previous: 'none' | 'text' | 'indented' = 'none';
  let blanks = 0;
  for (const line of lines) {
    if (line === '') {
      blanks += 1;
      continue;
    }
    const indented = /^\s/.test(line);
    const keepsBreak = previous === 'indented' || indented;
    if (previous === 'none') out += '\n'.repeat(blanks);
    else if (blanks > 0) out += '\n'.repeat(keepsBreak ? blanks + 1 : blanks);
    else out += keepsBreak ? '\n' : ' ';
    out += line;
    previous = indented ? 'indented' : 'text';
    blanks = 0;
  }
  return out;
}

function parseScalar(v: string): unknown {
  if (!v) return '';
  if (v.startsWith('[') && v.endsWith(']')) {
    const inner = v.slice(1, -1).trim();
    if (!inner) return [];
    return splitArray(inner).map((s) => parseScalar(s.trim()));
  }
  if (v === 'true') return true;
  if (v === 'false') return false;
  if (v === 'null' || v === '~') return null;
  if (/^-?\d+$/.test(v)) return Number(v);
  if (/^-?\d+\.\d+$/.test(v)) return Number(v);
  return stripQuotes(v);
}

function stripQuotes(s: string): string {
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    try {
      return JSON.parse(s) as string;
    } catch {
      return s.slice(1, -1);
    }
  }
  if (s.length >= 2 && s.startsWith("'") && s.endsWith("'")) {
    return s.slice(1, -1).replaceAll("''", "'");
  }
  return s;
}

/** Split a comma-separated inline-array body, honoring nesting and quotes. */
function splitArray(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let buf = '';
  let inStr: '"' | "'" | null = null;
  for (const c of s) {
    if (inStr) {
      buf += c;
      if (c === inStr) inStr = null;
      continue;
    }
    if (c === '"' || c === "'") {
      inStr = c;
      buf += c;
      continue;
    }
    if (c === '[' || c === '{') depth++;
    if (c === ']' || c === '}') depth--;
    if (c === ',' && depth === 0) {
      out.push(buf);
      buf = '';
      continue;
    }
    buf += c;
  }
  if (buf.trim()) out.push(buf);
  return out;
}

/**
 * Render a frontmatter object back into a `---`-fenced YAML-subset block.
 * Inverse-ish of {@link parseFrontmatter}; `undefined`/`null` values are
 * skipped. (Used by callers that round-trip Markdown documents, e.g. the
 * memory store.)
 */
export function renderFrontmatter(frontmatter: Record<string, unknown>): string {
  const out: string[] = ['---'];
  for (const [k, v] of Object.entries(frontmatter)) {
    if (v === undefined || v === null) continue;
    out.push(`${k}: ${renderValue(v)}`);
  }
  out.push('---');
  return out.join('\n');
}

function renderValue(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string') {
    return needsQuoting(v) ? `"${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"` : v;
  }
  if (typeof v === 'boolean' || typeof v === 'number') return String(v);
  if (Array.isArray(v)) {
    return `[${v.map((x) => renderValue(x)).join(', ')}]`;
  }
  return JSON.stringify(v);
}

function needsQuoting(s: string): boolean {
  return s.includes(':') || s.includes('#') || s.includes('"') || s.startsWith(' ') || s.endsWith(' ');
}
