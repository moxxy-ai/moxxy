import { memo } from 'react';
import { useMarkdownPicture } from './useMarkdownPicture';

/** A picture inside a message: drawn once it can be (and opened in the preview on a click), or named with a note when it cannot. */
export const MarkdownPicture = memo(function MarkdownPicture({ src, alt }: { readonly src?: string; readonly alt?: string }): JSX.Element {
  const picture = useMarkdownPicture(src, alt);
  if (picture.state === 'ready') {
    const image = <img className="markdown-picture" src={picture.src} alt={alt ?? ''} />;
    if (!picture.open) return image;
    return (
      <button type="button" className="markdown-picture-button" data-zoomable="true" aria-label={`Preview ${alt || 'image'}`} onClick={picture.open}>
        {image}
      </button>
    );
  }
  return (
    <span className="markdown-picture markdown-picture--placeholder" data-state={picture.state}>
      {alt ? `${alt} · ` : ''}
      {picture.state === 'loading' ? 'loading image…' : 'image not available'}
    </span>
  );
});
