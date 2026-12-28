import { memo } from 'react';
import { useMarkdownPicture } from './useMarkdownPicture';

/** A picture inside a message: drawn once it can be (and opened in the preview on a click), or named with a note when it cannot. */
export const MarkdownPicture = memo(function MarkdownPicture({ src, alt }: { readonly src?: string; readonly alt?: string }): JSX.Element {
  const picture = useMarkdownPicture(src, alt);
  const loading = picture.state === 'loading';
  const image = picture.src !== null && picture.state !== 'missing' && (
    <img
      className="markdown-picture"
      src={picture.src}
      alt={alt ?? ''}
      width={picture.size?.width}
      height={picture.size?.height}
      hidden={loading}
      onLoad={picture.onLoad}
      onError={picture.onError}
    />
  );
  return (
    <>
      {picture.state !== 'ready' && (
        <span className="markdown-picture markdown-picture--placeholder" data-state={picture.state}>
          {alt ? `${alt} · ` : ''}
          {loading ? 'loading image…' : 'image not available'}
        </span>
      )}
      {image && picture.open ? (
        <button
          type="button"
          className="markdown-picture-button"
          data-zoomable="true"
          aria-label={`Preview ${alt || 'image'}`}
          hidden={loading}
          onClick={picture.open}
        >
          {image}
        </button>
      ) : (
        image
      )}
    </>
  );
});
