import { ChatLink } from '../ChatLink';
import { useInsideLink } from './InsideLinkContext';

/**
 * A picture on the web, named with a link that opens it. The window never loads
 * it itself, so reading a chat contacts no other site. Inside a link it is the
 * text of that link.
 */
export function WebPicture({ url, alt }: { readonly url: string; readonly alt?: string }): JSX.Element {
  const insideLink = useInsideLink();
  if (insideLink) return <>{alt || 'image'}</>;
  return (
    <span className="markdown-picture markdown-picture--placeholder">
      <ChatLink link={{ kind: 'web', url }} href={url}>
        {alt ? `${alt} · ` : ''}open image
      </ChatLink>
    </span>
  );
}
