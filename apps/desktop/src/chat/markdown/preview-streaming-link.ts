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
    const suffix = completion(source.slice(start));
    if (!suffix) return;

    const preview = this.parse(source + suffix) as Root;
    for (const node of rightEdge(preview)) {
      const position = node.position;
      if (node.type === 'link' && position?.end.offset === source.length + suffix.length
        && source[position.start.offset ?? -1] === '[') {
        // ChatLink renders an empty destination as ordinary, noninteractive text.
        node.url = '';
        return preview;
      }
    }
  };
};
