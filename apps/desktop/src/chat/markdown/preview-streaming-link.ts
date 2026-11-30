import type { Nodes, Root } from 'mdast';
import type { Plugin } from 'unified';

/** Try closing just the trailing label or destination. The actual Markdown parser
 * decides whether it is a link in this context (including escapes and code). */
function completion(prose: string): string {
  const destination = prose.lastIndexOf('](');
  if (destination >= 0) {
    const url = prose.slice(destination + 2);
    let delimiter = '';
    let depth = 1;
    for (let i = 0; i < url.length && depth > 0; i++) {
      if (url[i] === '\\') i++;
      else if (delimiter) {
        if (url[i] === delimiter) delimiter = '';
      } else if (i === 0 && url[i] === '<') delimiter = '>';
      else if (i > 0 && /\s/.test(url.charAt(i - 1)) && (url[i] === '"' || url[i] === "'")) delimiter = url.charAt(i);
      else if (url[i] === '(') depth++;
      else if (url[i] === ')') depth--;
    }
    if (depth > 0 && depth <= 32) return delimiter + ')'.repeat(depth);
  }
  const start = prose.lastIndexOf('[');
  if (start < 0) return '';
  const end = prose.indexOf(']', start + 1);
  if (end < 0) return ']()';
  return end === prose.length - 1 ? '()' : '';
}

function* rightEdge(tree: Root): Generator<Nodes> {
  let node: Nodes | undefined = tree;
  while (node) {
    yield node;
    node = 'children' in node ? node.children.at(-1) : undefined;
  }
}

type OpenKind = 'code' | 'bold' | 'link';
interface Open { readonly kind: OpenKind; readonly at: number; readonly closer: string }

/** Inline Markdown still open at the end of the text being written: a code
 * span, bold, or a link label or destination, innermost first. */
function openInline(prose: string): Open[] {
  let code = -1;
  let bold = -1;
  for (let i = 0; i < prose.length; i++) {
    const c = prose[i];
    if (c === '\\') { i++; continue; }
    if (c === '`') {
      let run = 1;
      while (prose[i + run] === '`') run++;
      if (run === 1) code = code < 0 ? i : -1;
      i += run - 1;
    } else if (code < 0 && c === '*' && prose[i + 1] === '*') {
      bold = bold < 0 ? i : -1;
      i++;
    }
  }
  const open: Open[] = [];
  if (code >= 0) open.push({ kind: 'code', at: code, closer: '`' });
  if (bold >= 0) open.push({ kind: 'bold', at: bold, closer: '**' });
  const link = code < 0 ? completion(prose) : '';
  if (link) open.push({ kind: 'link', at: prose.lastIndexOf('['), closer: link });
  return open.sort((a, b) => b.at - a.at);
}

const nodeType: Record<OpenKind, Nodes['type']> = { code: 'inlineCode', bold: 'strong', link: 'link' };

/** While a message is written, show its unfinished last link, bold text or code
 * span as it will look once finished: a link label as plain text until its
 * destination is complete, bold without its asterisks, code without its
 * backtick. A bare marker at the very end is left out until text follows it. */
export const previewStreamingLink: Plugin<[], Root> = function () {
  return (tree, file) => {
    const source = String(file);
    let start: number | undefined;
    for (const node of rightEdge(tree)) {
      if (node.type === 'paragraph' || node.type === 'heading' || node.type === 'tableCell') start = node.position?.start.offset;
      if (node.position?.end.offset === source.length &&
        (node.type === 'linkReference' || node.type === 'imageReference' || node.type === 'inlineCode')) return;
    }
    if (start === undefined) return;
    const open = openInline(source.slice(start));
    const innermost = open[0];
    if (!innermost) return;

    // Bold and code close before trailing spaces, or the closer would not count.
    let base = innermost.kind === 'link' ? source : source.trimEnd();
    // The first half of the closing pair has arrived.
    if (innermost.kind === 'bold' && base.endsWith('*') && base.length > start + innermost.at + 3) base = base.slice(0, -1);
    if (innermost.kind !== 'link' && start + innermost.at + innermost.closer.length >= base.length) {
      base = source.slice(0, start + innermost.at);
      open.shift();
    }
    let suffix = '';
    let linkEnd = -1;
    for (const construct of open) {
      suffix += construct.closer;
      if (construct.kind === 'link') linkEnd = base.length + suffix.length;
    }
    const preview = this.parse(base + suffix) as Root;
    const outermost = open.at(-1);
    if (!outermost) return preview;

    const end = base.length + suffix.length;
    let closed = false;
    for (const node of rightEdge(preview)) {
      if (node.type === nodeType[outermost.kind] && node.position?.end.offset === end) closed = true;
      // ChatLink renders an empty destination as ordinary, noninteractive text.
      if (node.type === 'link' && node.position?.end.offset === linkEnd
        && base[node.position.start.offset ?? -1] === '[') {
        node.url = '';
        linkEnd = -1;
      }
    }
    return closed && linkEnd < 0 ? preview : undefined;
  };
};
