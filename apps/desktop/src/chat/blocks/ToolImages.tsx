import { memo } from 'react';
import type { ToolImage } from '@moxxy/sdk/tool-display';
import { useOpenImagePreview } from '../image-preview/ImagePreviewContext';
import { imagePreviewSrc } from '../image-preview/types';
import type { ResultImage } from '../result-images/result-images';

/** The images a tool returned, as thumbnails like attached images; clicking one opens it in the preview. */
export function ToolImages({ images, tool }: { readonly images: ReadonlyArray<ToolImage>; readonly tool: string }): JSX.Element | null {
  return <ImageStrip images={images.map((image) => ({ tool, image }))} />;
}

/**
 * Thumbnails of pictures tools returned, each named by its tool. MEMOISED: the
 * transcript redraws its rows on every streamed word, and each thumbnail
 * builds a data URL as long as its picture.
 */
export const ImageStrip = memo(function ImageStrip({ images }: { readonly images: ReadonlyArray<ResultImage> }): JSX.Element | null {
  const open = useOpenImagePreview();
  if (images.length === 0) return null;
  return (
    <div className="tool-images">
      {images.map(({ tool, image }, index) => {
        const item = { name: tool, mediaType: image.mediaType, base64: image.base64 };
        const which = images.length === 1 ? 'the image' : `image ${index + 1} of ${images.length}`;
        return (
          <button
            key={index}
            type="button"
            aria-label={`Preview ${which} ${tool} returned`}
            title={tool}
            className="attachment-thumb"
            data-zoomable={open ? 'true' : undefined}
            onClick={() => open?.(item)}
          >
            <img src={imagePreviewSrc(item)} alt={`Image ${tool} returned`} />
          </button>
        );
      })}
    </div>
  );
});
