import type { ChatMediaThumbnail } from '@moxxy/desktop-ipc-contract';

/** An image whose bytes the window already holds. */
export interface InlinePreviewImage {
  readonly name: string;
  readonly mediaType: string;
  readonly base64: string;
  readonly byteLength?: number;
}

/** An image the window draws from an address. */
export interface LinkedPreviewImage {
  readonly name: string;
  readonly src: string;
  /** Its small copy, shown in its place until the whole image is there. */
  readonly small?: ChatMediaThumbnail;
}

export type ImagePreviewItem = InlinePreviewImage | LinkedPreviewImage;

export function imagePreviewSrc(image: ImagePreviewItem): string {
  return 'src' in image ? image.src : `data:${image.mediaType};base64,${image.base64}`;
}
