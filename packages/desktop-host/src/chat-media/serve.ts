/**
 * Answers the window's requests for a chat's pictures (`chat-media-links.ts`):
 * an image of the chat's library whole, or the small copy of one. Reading
 * happens in pieces beside everything else the main process does, and the
 * window draws a picture from its address without it passing through IPC.
 *
 * The window is not trusted, so an address is only a question: the chat has
 * to be one of this desktop's, the picture one its log shows, and the page
 * asking one of the app's own (the sign-in and payment frames share its
 * session). Nothing is ever written, and what is served cannot act as a page.
 */

import { readChatMediaLink } from '@moxxy/desktop-ipc-contract';
import { fileResponse } from '../file-response';
import type { ChatMediaStore } from './store';

export interface ChatMediaService {
  readonly store: ChatMediaStore;
  /** Whether this desktop may read the chat. */
  readonly canRead: (workspaceId: string) => Promise<boolean>;
  /** Where the app's own pages are served from; null while they are opened from files, which name no address. */
  readonly appOrigin: string | null;
}

export async function serveChatMedia(
  request: Pick<Request, 'url' | 'method' | 'referrer'>,
  { store, canRead, appOrigin }: ChatMediaService,
): Promise<Response> {
  const { method } = request;
  if (method !== 'GET' && method !== 'HEAD') return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
  const target = readChatMediaLink(request.url);
  if (!target || !isOwnPage(request.referrer, appOrigin) || !(await canRead(target.workspaceId))) return notFound();
  const picture =
    target.part === 'whole'
      ? await store.whole(target.workspaceId, target.id)
      : await store.thumbnailFile(target.workspaceId, target.file);
  if (!picture) return notFound();
  const headers = {
    'content-type': /^image\/[\w.+-]+$/.test(picture.mediaType) ? picture.mediaType : 'application/octet-stream',
    'x-content-type-options': 'nosniff',
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
  };
  if ('path' in picture) return fileResponse(picture.path, { method, headers });
  const body = method === 'HEAD' ? null : new Uint8Array(picture.bytes);
  return new Response(body, { status: 200, headers: { ...headers, 'content-length': String(picture.bytes.length) } });
}

function isOwnPage(referrer: string, appOrigin: string | null): boolean {
  if (appOrigin === null) return referrer === '' || referrer.startsWith('file:');
  return URL.canParse(referrer) && new URL(referrer).origin === appOrigin;
}

function notFound(): Response {
  return new Response(null, { status: 404 });
}
