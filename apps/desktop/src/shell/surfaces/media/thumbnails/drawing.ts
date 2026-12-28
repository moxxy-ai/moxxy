/** The shorter side of a thumbnail: a library tile at twice the pixel density. */
const THUMB_SIDE = 320;
/** The longer side's limit, so a long strip stays small. */
const THUMB_LONGEST = 640;

export interface PictureSize {
  readonly width: number;
  readonly height: number;
}

/** What is asked of the worker. */
export interface DrawRequest {
  /** The address the whole image is read from. */
  readonly src: string;
  /** Also say what the whole image looks like, so two captures of one screen are told to be the same. */
  readonly compare: boolean;
}

/** A small copy of an image, in a type the host keeps. */
export interface Drawing {
  readonly whole: PictureSize;
  readonly look?: string;
  readonly mediaType: 'image/png' | 'image/jpeg';
  readonly base64: string;
}

/** The size a thumbnail of a `width` × `height` image is drawn at; a small image keeps its own. */
export function thumbnailSize({ width, height }: PictureSize): PictureSize {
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

/** A digest of an image's shape and pixels, however it was encoded: 32 hex digits. */
export async function lookOf({ width, height }: PictureSize, rgba: Uint8ClampedArray<ArrayBuffer>): Promise<string> {
  const pixels = await sha256(rgba);
  return (await sha256(new TextEncoder().encode(`${width}x${height} ${pixels}`))).slice(0, 32);
}

async function sha256(bytes: BufferSource): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return [...digest].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
