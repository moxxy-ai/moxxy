import { storedPictureFile } from '@moxxy/core';
import { base64Bytes, digestKey, imageKey } from './image-key';

/** A picture of a tool result as the library lists it. */
export interface ListedPicture {
  readonly key: string;
  readonly mediaType: string;
  readonly bytes: number;
  /** The file beside the log it is kept in; absent for a picture inside the log. */
  readonly stored?: string;
}

/**
 * The pictures of a tool result as its log line holds them, and the text
 * beside them; `toolImagesOf` (SDK) without reading a picture kept in a file
 * of its own: the file's name is the digest of its bytes, and `storedBytes`
 * says how many there are, or null once the file is gone.
 */
export function listedToolPictures(
  output: unknown,
  storedBytes: (file: string) => number | null,
): { readonly pictures: ReadonlyArray<ListedPicture>; readonly text: string } | null {
  if (!isRecord(output) || typeof output['mediaType'] !== 'string') return null;
  const inline = output['base64'] ?? (output['type'] === 'image' ? output['data'] : undefined);
  if (typeof inline !== 'string' && storedPictureFile(output) === undefined) return null;
  const more: unknown[] = Array.isArray(output['moreImages']) ? output['moreImages'] : [];
  const pictures = [listed(output, inline, storedBytes), ...more.map((image) => listed(image, undefined, storedBytes))].filter(
    (picture) => picture !== null,
  );
  if (pictures.length === 0) return null;
  return { pictures, text: typeof output['forModel'] === 'string' ? output['forModel'] : '' };
}

function listed(
  image: unknown,
  inline: unknown,
  storedBytes: (file: string) => number | null,
): ListedPicture | null {
  if (!isRecord(image) || typeof image['mediaType'] !== 'string') return null;
  const mediaType = image['mediaType'];
  const base64 = inline ?? image['base64'];
  if (typeof base64 === 'string') {
    return base64 === '' ? null : { key: imageKey(base64), mediaType, bytes: base64Bytes(base64) };
  }
  const file = storedPictureFile(image);
  const bytes = file === undefined ? null : storedBytes(file);
  return file === undefined || bytes === null ? null : { key: digestKey(file.slice(0, 64)), mediaType, bytes, stored: file };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
