import type { ShrinkImage } from '@moxxy/client-core';

/** The shorter side of a thumbnail: a library tile at twice the pixel density (as the host's). */
const THUMB_SIDE = 320;
/** The longer side's limit, so a long strip stays small. */
const THUMB_LONGEST = 640;
/** As the host's own thumbnails: an opaque copy is a far smaller JPEG. */
const JPEG_QUALITY = 0.82;

/** The size a thumbnail of a `width` × `height` image is drawn at; a small image keeps its own. */
export function thumbnailSize(width: number, height: number): { readonly width: number; readonly height: number } {
  const scale = Math.min(1, THUMB_SIDE / Math.max(1, Math.min(width, height)), THUMB_LONGEST / Math.max(1, width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Whether any pixel of RGBA data is not fully opaque. */
export function hasTransparency(rgba: Uint8ClampedArray): boolean {
  for (let alpha = 3; alpha < rgba.length; alpha += 4) {
    if (rgba[alpha] !== 255) return true;
  }
  return false;
}

/** The bytes of one slice of an image's base64; a slice is whole groups of four characters. */
export function bytesOfSlice(slice: string): Uint8Array<ArrayBuffer> {
  const binary = atob(slice);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/**
 * Draws a small copy of an image the host could not shrink (Electron's own
 * decoder reads only PNG and JPEG), with the window's decoder, which reads
 * every type a message can show. The copy is a PNG when it has transparency
 * and a JPEG otherwise, types the host can read back and keep. The image goes
 * in as a `blob:` address, so its base64 is never joined into one long
 * string, and the address is freed at once. An image that cannot be decoded,
 * has no size, or cannot be read back from the canvas gives null.
 */
export const shrinkImage: ShrinkImage = async ({ mediaType, parts }) => {
  const url = URL.createObjectURL(new Blob(parts.map(bytesOfSlice), { type: mediaType }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (image.naturalWidth === 0 || image.naturalHeight === 0) return null;
    const size = thumbnailSize(image.naturalWidth, image.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.drawImage(image, 0, 0, size.width, size.height);
    const wanted = hasTransparency(context.getImageData(0, 0, size.width, size.height).data)
      ? 'image/png'
      : 'image/jpeg';
    // A canvas that cannot write the type gives a PNG; take the type it names.
    const [head, base64] = canvas.toDataURL(wanted, JPEG_QUALITY).split(',', 2);
    const written = head === 'data:image/jpeg;base64' ? 'image/jpeg' : head === 'data:image/png;base64' ? 'image/png' : null;
    return written && base64 ? { mediaType: written, base64 } : null;
  } catch {
    // Not an image the window reads, or a canvas it will not read back.
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
};
