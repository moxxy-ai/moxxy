import { useEffect, useState } from 'react';
import { useOpenImagePreview } from '../image-preview/ImagePreviewContext';
import { imagePreviewSrc } from '../image-preview/types';
import { localFilePath } from '../local-file-link';
import { usePictureReader, type Picture } from './PictureReaderContext';

export type MarkdownPicture =
  | {
      readonly state: 'ready';
      readonly src: string;
      /** Opens the picture in the chat's preview; null where nothing previews. */
      readonly open: (() => void) | null;
    }
  | { readonly state: 'loading' }
  | { readonly state: 'missing' };

/**
 * What to draw for a picture in a message. An address on the web is drawn as
 * it is; a file on this computer is read through the host, since the window
 * cannot load a local path itself (it drew a broken image), and opens in the
 * same preview as every other picture in the chat.
 */
export function useMarkdownPicture(src: string | undefined, alt: string | undefined): MarkdownPicture {
  const read = usePictureReader();
  const preview = useOpenImagePreview();
  const local = src !== undefined && localFilePath(src) !== null;
  const [loaded, setLoaded] = useState<{ readonly src: string; readonly picture: Picture | null } | null>(null);

  useEffect(() => {
    if (!local || !src || !read) return undefined;
    let live = true;
    read(src).then(
      (picture) => live && setLoaded({ src, picture }),
      () => live && setLoaded({ src, picture: null }),
    );
    return () => {
      live = false;
    };
  }, [local, src, read]);

  if (!src) return { state: 'missing' };
  if (!local) return { state: 'ready', src, open: null };
  if (!read) return { state: 'missing' };
  if (loaded?.src !== src) return { state: 'loading' };
  const picture = loaded.picture;
  if (!picture) return { state: 'missing' };
  const item = { name: alt || 'Image', mediaType: picture.mediaType, base64: picture.base64 };
  return { state: 'ready', src: imagePreviewSrc(item), open: preview ? () => preview(item) : null };
}
