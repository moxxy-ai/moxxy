/**
 * The addresses the window draws a chat's pictures from. They are read-only
 * and served by the host alone (`desktop-host/src/chat-media/serve.ts`), on
 * the app's own scheme, so a picture is never copied into a message between
 * the two.
 *
 *   moxxy-app://chat-media/<chat>/whole/<library id>
 *   moxxy-app://chat-media/<chat>/small/<file name of the thumbnail>
 */

/** The app's own scheme; `moxxy-app://assets/…` on it serves the installed apps' files. */
const SCHEME = 'moxxy-app';
const HOST = 'chat-media';

export type ChatMediaLinkTarget =
  | { readonly workspaceId: string; readonly part: 'whole'; readonly id: string }
  | { readonly workspaceId: string; readonly part: 'small'; readonly file: string };

/** A library image whole. `version` only sets a changed picture's address apart, so the window does not draw the old one. */
export function wholePictureLink(workspaceId: string, id: string, version?: string): string {
  const address = linkTo(workspaceId, 'whole', id);
  return version === undefined ? address : `${address}?v=${encodeURIComponent(version)}`;
}

/** A thumbnail, by the name of its file. */
export function smallPictureLink(workspaceId: string, file: string): string {
  return linkTo(workspaceId, 'small', file);
}

function linkTo(workspaceId: string, part: ChatMediaLinkTarget['part'], name: string): string {
  return `${SCHEME}://${HOST}/${encodeURIComponent(workspaceId)}/${part}/${encodeURIComponent(name)}`;
}

/** What an address names, or null for one that is not a chat's picture. */
export function readChatMediaLink(address: string): ChatMediaLinkTarget | null {
  try {
    const url = new URL(address);
    if (url.protocol !== `${SCHEME}:` || url.hostname !== HOST) return null;
    const [workspaceId, part, name, ...rest] = url.pathname.slice(1).split('/').map(decodeURIComponent);
    if (!workspaceId || !name || rest.length > 0) return null;
    if (part === 'whole') return { workspaceId, part, id: name };
    if (part === 'small') return { workspaceId, part, file: name };
    return null;
  } catch {
    return null;
  }
}
