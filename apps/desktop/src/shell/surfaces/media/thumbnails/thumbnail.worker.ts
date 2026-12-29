/**
 * Draws the small copies of a chat's images, away from the window's own
 * thread: a 4K picture takes a tenth of a second to unpack, several times that
 * on a slow computer. The image is read from its address, so its bytes never
 * pass through the window.
 */
import { readChatMediaLink, wholePictureLink } from '@moxxy/desktop-ipc-contract';
import { hasTransparency, lookOf, thumbnailSize, toBase64, type Drawing, type DrawRequest, type PictureSize } from './drawing';

const JPEG_QUALITY = 0.82;
/** Comparing needs every pixel in memory, four bytes each; a larger image is not compared. */
const COMPARE_MAX_PIXELS = 36_000_000;

const ctx = self as unknown as {
  postMessage: (message: unknown) => void;
  onmessage: ((event: MessageEvent<DrawRequest & { readonly id: number }>) => void) | null;
};

ctx.onmessage = (event) => {
  // A worker's own window sends no origin; a message that names another one is not from it.
  if (event.origin !== '' && event.origin !== self.location.origin) return;
  const { id, ...request } = event.data;
  void draw(request)
    .catch(() => null)
    .then((drawing) => ctx.postMessage({ id, drawing }));
};

/** Null for an image that is gone, of a type only a page can draw (an SVG), or no chat's picture. */
async function draw({ src, compare }: DrawRequest): Promise<Drawing | null> {
  const picture = readChatMediaLink(src);
  if (picture?.part !== 'whole') return null;
  // Made anew from the chat and the picture it names, so nothing but a chat's picture is ever read.
  const response = await fetch(wholePictureLink(picture.workspaceId, picture.id));
  if (!response.ok) return null;
  const image = await createImageBitmap(await response.blob());
  try {
    const whole = { width: image.width, height: image.height };
    const look =
      compare && whole.width * whole.height <= COMPARE_MAX_PIXELS
        ? await lookOf(whole, pixelsOf(canvasOf(image, whole), whole))
        : undefined;
    const size = thumbnailSize(whole);
    const canvas = canvasOf(image, size);
    // An opaque copy is a far smaller JPEG.
    const mediaType = hasTransparency(pixelsOf(canvas, size)) ? 'image/png' : 'image/jpeg';
    const small = await canvas.convertToBlob({ type: mediaType, quality: JPEG_QUALITY });
    return { whole, look, mediaType, base64: toBase64(new Uint8Array(await small.arrayBuffer())) };
  } finally {
    image.close();
  }
}

function canvasOf(image: ImageBitmap, { width, height }: PictureSize): OffscreenCanvas {
  const canvas = new OffscreenCanvas(width, height);
  const context = contextOf(canvas);
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, 0, width, height);
  return canvas;
}

function pixelsOf(canvas: OffscreenCanvas, { width, height }: PictureSize): Uint8ClampedArray<ArrayBuffer> {
  return contextOf(canvas).getImageData(0, 0, width, height).data;
}

function contextOf(canvas: OffscreenCanvas): OffscreenCanvasRenderingContext2D {
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('no 2d canvas');
  return context;
}
