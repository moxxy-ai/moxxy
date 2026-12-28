import { useCallback, useState, type CSSProperties, type SyntheticEvent } from 'react';
import type { ImagePreviewItem } from './types';

/** What the preview leaves around an image, above and below. */
const VERTICAL_MARGIN = '158px';

/**
 * Lets an image open at once: its small copy lies behind it, in the shape and
 * at the size the whole image will have, until that one can be painted.
 */
export function useImagePlaceholder(image: ImagePreviewItem | null): {
  readonly style: CSSProperties;
  readonly onLoad: (event: SyntheticEvent<HTMLImageElement>) => void;
} {
  const [painted, setPainted] = useState<ImagePreviewItem | null>(null);
  const onLoad = useCallback(
    (event: SyntheticEvent<HTMLImageElement>) => {
      event.currentTarget.decode().then(
        () => setPainted(image),
        () => undefined,
      );
    },
    [image],
  );
  const small = image && 'src' in image ? image.small : undefined;
  if (!small?.whole) return { style: {}, onLoad };
  const { width, height } = small.whole;
  return {
    style: {
      width: `min(100%, 1440px, ${width}px, calc((100vh - ${VERTICAL_MARGIN}) * ${width / height}))`,
      aspectRatio: `${width} / ${height}`,
      backgroundImage: painted === image ? undefined : `url(${JSON.stringify(small.src)})`,
      backgroundSize: '100% 100%',
    },
    onLoad,
  };
}
