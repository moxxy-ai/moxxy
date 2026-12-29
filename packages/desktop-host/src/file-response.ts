import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { Readable } from 'node:stream';

/** Large reads keep the main process free: a picture of 20 MB is about twenty of them. */
const READ_BYTES = 1024 * 1024;

export interface FileResponseOptions {
  readonly method: string;
  readonly headers: Readonly<Record<string, string>>;
  /** Refuse a file that is a symbolic link itself (where the system can tell). */
  readonly refuseLink?: boolean;
}

/**
 * A regular file streamed as a response, or 404. It is opened once, and its
 * size and bytes come from that one descriptor, so a file swapped in between
 * is not served.
 */
export async function fileResponse(file: string, { method, headers, refuseLink }: FileResponseOptions): Promise<Response> {
  const flags = constants.O_RDONLY | (refuseLink ? (constants.O_NOFOLLOW ?? 0) : 0);
  const handle = await open(file, flags).catch(() => null);
  if (!handle) return new Response(null, { status: 404 });
  const info = await handle.stat().catch(() => null);
  if (!info?.isFile() || method === 'HEAD') await handle.close().catch(() => undefined);
  if (!info?.isFile()) return new Response(null, { status: 404 });
  const init = { status: 200, headers: { ...headers, 'content-length': String(info.size) } };
  if (method === 'HEAD') return new Response(null, init);
  // The stream owns the descriptor: it closes when it ends, fails or is cancelled.
  return new Response(Readable.toWeb(handle.createReadStream({ highWaterMark: READ_BYTES })) as ReadableStream, init);
}
