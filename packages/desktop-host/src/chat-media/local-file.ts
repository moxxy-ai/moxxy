import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Local files only, decoded for the host's filesystem; remote shares stay out. */
export function localMediaFilePath(href: string, windows = process.platform === 'win32'): string | null {
  if (href.startsWith('file:')) {
    try {
      const url = new URL(href);
      if (url.host !== '' && url.host !== 'localhost') return null;
      return fileURLToPath(url, { windows });
    } catch {
      return null;
    }
  }
  if (href.startsWith('//') || href.startsWith('\\\\')) return null;
  // A markdown link escapes its destination (a space becomes %20).
  return (windows ? path.win32 : path.posix).isAbsolute(href) ? decodeEscapes(href) : null;
}

/** A `%` that does not start an escape (`100%.md`) leaves the path as written. */
function decodeEscapes(target: string): string {
  try {
    return decodeURIComponent(target);
  } catch {
    return target;
  }
}

/** Picture files a message may show inline, by extension. */
const PICTURE_TYPES: Readonly<Record<string, string>> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
};

/** The media type of a picture file, or null for any other file. */
export function pictureType(file: string): string | null {
  return PICTURE_TYPES[path.extname(file).toLowerCase()] ?? null;
}

/**
 * The library id of a picture a message shows from a file (`![…](/path.png)`),
 * or null when the address is not a local picture. Both the log and the chat
 * name the picture by this id, so an address written `%20`-escaped, as a
 * `file://` URL or with `/` on Windows still finds the same file.
 */
export function pictureId(href: string, windows = process.platform === 'win32'): string | null {
  const file = localMediaFilePath(href, windows);
  if (!file || !pictureType(file)) return null;
  const paths = windows ? path.win32 : path.posix;
  // `/C:/x`, as an agent often writes a Windows path, is `C:/x`.
  return `p:${paths.normalize(windows ? file.replace(/^[\\/](?=[A-Za-z]:)/u, '') : file)}`;
}
