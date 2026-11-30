/**
 * Markup some agents write into an answer for their own apps, which no
 * Moxxy surface knows:
 *
 *   :codex-file-citation{path="/abs/report.xlsx" purpose="output"}
 *       Codex's document, spreadsheet and PDF skills name a file this way, and
 *       any agent that reads those skills (Claude did) may copy it.
 *   ::browser-complete{title="Checked the page"}
 *       Codex's browser skill closes a browser task with it.
 *   citeturn0search0
 *       An OpenAI web search citation, whose sources only OpenAI's app has.
 *
 * Every surface turns them into what it can show: the chat a link to the
 * file, a messenger or terminal its path, a voice its name; a finished
 * browser task becomes its title and a search citation disappears. Code keeps
 * what was written, and so does anything that is not complete and valid.
 * While an answer streams, markup still being written is left out until it is
 * complete, so its first letters never flash.
 */

export interface AgentMarkupOptions {
  /** The text is still arriving: leave out markup that is not finished yet. */
  readonly streaming?: boolean;
}

/** Markdown with each cited file as a link named after it. */
export function agentMarkupAsMarkdown(text: string, options: AgentMarkupOptions = {}): string {
  return rewrite(text, options.streaming === true, {
    file: (path, local) => (local === null ? escapeText(path) : `[${escapeText(fileName(local))}](<${destination(local)}>)`),
    title: escapeText,
  });
}

/** Text with each cited file as its path: for a messenger, a terminal or the clipboard. */
export function agentMarkupAsText(text: string, options: AgentMarkupOptions = {}): string {
  return rewrite(text, options.streaming === true, { file: (path, local) => local ?? path, title: (title) => title });
}

/** Text with each cited file as its name: what a voice says. */
export function agentMarkupAsSpeech(text: string): string {
  return rewrite(text, false, { file: (path, local) => fileName(local ?? path), title: (title) => title });
}

interface Render {
  /** `local` is the path on this machine, or null for a relative or network one. */
  readonly file: (path: string, local: string | null) => string;
  readonly title: (title: string) => string;
}

type Found =
  | { readonly start: number; readonly end: number; readonly kind: 'file'; readonly value: string }
  | { readonly start: number; readonly end: number; readonly kind: 'title'; readonly value: string }
  | { readonly start: number; readonly end: number; readonly kind: 'drop' };

type Parsed =
  | { readonly kind: 'ok'; readonly end: number; readonly attributes: ReadonlyMap<string, string> }
  | { readonly kind: 'bad' | 'incomplete' };

const DIRECTIVE = /:{1,2}(codex-file-citation|browser-complete)\{/uy;
const OPENERS = [':codex-file-citation{', ':browser-complete{'];
const SEARCH_OPEN = '';
const SEARCH_PREFIX = SEARCH_OPEN + 'cite\ue202';
const SEARCH_CLOSE = '';
/** A directive is one line of attributes; a longer run is not one. */
const MAX_LENGTH = 4096;
const FENCE = /^ {0,3}(`{3,}|~{3,})/u;
const KEY = /[A-Za-z_][\w-]*/uy;

function rewrite(text: string, streaming: boolean, render: Render): string {
  if (!text.includes(':') && !text.includes(SEARCH_OPEN)) return text;
  const { found, tail } = scan(text);
  const end = streaming && tail !== null ? tail : text.length;
  if (found.length === 0) return end === text.length ? text : text.slice(0, end);
  let out = '';
  let at = 0;
  for (const item of found) {
    out += text.slice(at, item.start);
    if (item.kind === 'file') out += render.file(item.value, localPath(item.value));
    else if (item.kind === 'title') out += render.title(item.value);
    at = item.end;
  }
  return out + text.slice(at, end);
}

/** The complete markup outside code, and where unfinished markup at the very end starts. */
function scan(text: string): { readonly found: Found[]; readonly tail: number | null } {
  const found: Found[] = [];
  let tail: number | null = null;
  for (const [from, to] of proseRanges(text)) {
    let at = from;
    while (at < to) {
      const char = text[at];
      if (char === '`') {
        at = afterCodeSpan(text, at, to);
        continue;
      }
      if (char === SEARCH_OPEN) {
        if (!text.startsWith(SEARCH_PREFIX, at)) {
          if (to === text.length && SEARCH_PREFIX.startsWith(text.slice(at))) tail = at;
          at += 1;
          continue;
        }
        const close = text.indexOf(SEARCH_CLOSE, at);
        if (close === -1 || close >= to) {
          if (to === text.length) tail = at;
          break;
        }
        found.push({ start: at, end: close + 1, kind: 'drop' });
        at = close + 1;
        continue;
      }
      if (char === ':') {
        DIRECTIVE.lastIndex = at;
        const name = DIRECTIVE.exec(text)?.[1];
        if (name !== undefined && text[at - 1] !== ':' && text[at - 1] !== '\\') {
          const parsed = parseAttributes(text, DIRECTIVE.lastIndex, to);
          if (parsed.kind === 'incomplete') {
            if (to === text.length) tail = at;
            break;
          }
          const item = parsed.kind === 'ok' ? directive(name, at, parsed) : null;
          if (item !== null) {
            found.push(item);
            at = item.end;
            continue;
          }
        }
      }
      at += 1;
    }
  }
  return { found, tail: tail ?? partialOpener(text) };
}

function directive(name: string, start: number, parsed: Extract<Parsed, { kind: 'ok' }>): Found | null {
  if (name === 'browser-complete') {
    return { start, end: parsed.end, kind: 'title', value: parsed.attributes.get('title') ?? '' };
  }
  const path = parsed.attributes.get('path');
  return path ? { start, end: parsed.end, kind: 'file', value: path } : null;
}

/** The parts of the text outside fenced code blocks. */
function proseRanges(text: string): Array<readonly [number, number]> {
  const ranges: Array<readonly [number, number]> = [];
  let start = 0;
  let fence: string | null = null;
  let line = 0;
  for (;;) {
    const next = text.indexOf('\n', line);
    const lineEnd = next === -1 ? text.length : next;
    const marker = FENCE.exec(text.slice(line, lineEnd))?.[1];
    if (fence === null && marker) {
      ranges.push([start, line]);
      fence = marker;
    } else if (fence !== null && marker && marker[0] === fence[0] && marker.length >= fence.length) {
      fence = null;
      start = lineEnd;
    }
    if (next === -1) break;
    line = next + 1;
  }
  if (fence === null) ranges.push([start, text.length]);
  return ranges;
}

/** Past an inline code span that opens at `at`, or past its backticks when it never closes. */
function afterCodeSpan(text: string, at: number, to: number): number {
  let run = 1;
  while (text[at + run] === '`') run += 1;
  const ticks = '`'.repeat(run);
  let close = text.indexOf(ticks, at + run);
  while (close !== -1 && close < to) {
    let length = run;
    while (text[close + length] === '`') length += 1;
    if (length === run) return close + run;
    close = text.indexOf(ticks, close + length);
  }
  return at + run;
}

function parseAttributes(text: string, from: number, to: number): Parsed {
  const limit = Math.min(to, from + MAX_LENGTH);
  const ran = (): Parsed => ({ kind: limit === text.length ? 'incomplete' : 'bad' });
  const attributes = new Map<string, string>();
  let at = from;
  for (;;) {
    while (text[at] === ' ' || text[at] === '\t') at += 1;
    if (at >= limit) return ran();
    if (text[at] === '}') return { kind: 'ok', end: at + 1, attributes };
    KEY.lastIndex = at;
    const key = KEY.exec(text)?.[0];
    if (!key) return { kind: 'bad' };
    at += key.length;
    if (at >= limit) return ran();
    if (text[at] !== '=') return { kind: 'bad' };
    at += 1;
    if (at >= limit) return ran();
    let value = '';
    if (text[at] === '"') {
      at += 1;
      for (;;) {
        if (at >= limit) return ran();
        const char = text[at];
        if (char === '\n') return { kind: 'bad' };
        if (char === '\\' && text[at + 1] === '"') {
          value += '"';
          at += 2;
          continue;
        }
        at += 1;
        if (char === '"') break;
        value += char;
      }
      if (at >= limit) return ran();
      if (text[at] !== ' ' && text[at] !== '\t' && text[at] !== '}') return { kind: 'bad' };
    } else {
      while (at < limit && !/[\s}]/u.test(text[at] ?? '')) value += text[at++];
      if (at >= limit) return ran();
      if (value === '' || text[at] === '\n') return { kind: 'bad' };
    }
    if (!attributes.has(key)) attributes.set(key, value);
  }
}

/** Where the text ends in the first letters of a directive (`:co`, `::browser-c`), if it does. */
function partialOpener(text: string): number | null {
  const colon = text.lastIndexOf(':');
  if (colon === -1 || text.length - colon < 3) return null;
  const rest = text.slice(colon);
  if (!OPENERS.some((opener) => opener.startsWith(rest))) return null;
  const start = text[colon - 1] === ':' ? colon - 1 : colon;
  return text[start - 1] === ':' || text[start - 1] === '\\' ? null : start;
}

/**
 * The path on this machine a citation names: an absolute path, a Windows drive
 * path or a local `file:` URL. A relative path has no folder to resolve against
 * here, and a network path (`//server/share`) would make Windows sign in to
 * that server when opened, so neither is one.
 */
function localPath(path: string): string | null {
  if (path.startsWith('file:')) {
    try {
      const url = new URL(path);
      if (url.host !== '' && url.host !== 'localhost') return null;
      const pathname = decodeURIComponent(url.pathname);
      if (/^[\\/]{2}/u.test(pathname)) return null;
      return pathname.replace(/^\/(?=[A-Za-z]:\/)/u, '');
    } catch {
      return null;
    }
  }
  if (/^[A-Za-z]:[\\/]/u.test(path)) return path.replaceAll('\\', '/');
  return path.startsWith('/') && !path.startsWith('//') ? path : null;
}

function fileName(path: string): string {
  const parts = path.replaceAll('\\', '/').split('/').filter((part) => part !== '');
  return parts.at(-1) ?? path;
}

/** A Markdown link destination that reads back as exactly this path once its escapes are decoded. */
function destination(path: string): string {
  return path.replace(/[%&<>\\]/gu, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`);
}

/** Text that Markdown shows as written. */
function escapeText(text: string): string {
  return text.replace(/[\\`*_[\]<>&~|]/gu, '\\$&');
}
