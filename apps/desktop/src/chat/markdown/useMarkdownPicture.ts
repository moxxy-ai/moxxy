import { useState, type SyntheticEvent } from 'react';
import { wholePictureLink } from '@moxxy/desktop-ipc-contract';
import { useOpenImagePreview } from '../image-preview/ImagePreviewContext';
import { localFilePath } from '../local-file-link';
import { usePictureChat } from './PictureChatContext';

export interface MarkdownPicture {
  readonly state: 'ready' | 'loading' | 'missing';
  /** Where the picture is drawn from; null when there is nowhere. */
  readonly src: string | null;
  /** The size it had when it was drawn before, so it takes its place at once. */
  readonly size?: PictureSize;
  /** Opens the picture in the chat's preview; null where nothing previews. */
  readonly open: (() => void) | null;
  readonly onLoad: (event: SyntheticEvent<HTMLImageElement>) => void;
  readonly onError: () => void;
}

interface PictureSize {
  readonly width: number;
  readonly height: number;
}

/** Pictures this window has drawn: a row scrolled back to does not start as a note and jump. */
const drawnBefore = new Map<string, PictureSize>();

/**
 * What to draw for a picture in a message. An address on the web is drawn as
 * it is; a file on this computer is drawn from the address the host serves it
 * at, since the window cannot load a local path itself, and opens in the same
 * preview as every other picture in the chat.
 */
export function useMarkdownPicture(src: string | undefined, alt: string | undefined): MarkdownPicture {
  const chat = usePictureChat();
  const preview = useOpenImagePreview();
  const [outcome, setOutcome] = useState<{ readonly address: string; readonly state: 'ready' | 'missing' } | null>(null);
  const local = src !== undefined && localFilePath(src) !== null;
  const address = !local ? (src ?? null) : chat ? wholePictureLink(chat, `p:${src}`) : null;
  const size = address === null ? undefined : drawnBefore.get(address);

  const settle = (state: 'ready' | 'missing'): void => {
    if (address !== null) setOutcome({ address, state });
  };
  const onLoad = ({ currentTarget: { naturalWidth: width, naturalHeight: height } }: SyntheticEvent<HTMLImageElement>): void => {
    if (address !== null) drawnBefore.set(address, { width, height });
    settle('ready');
  };
  const handlers = { onLoad, onError: () => settle('missing') };

  if (address === null) return { state: 'missing', src: null, open: null, ...handlers };
  if (!local) return { state: 'ready', src: address, open: null, ...handlers };
  const state = outcome?.address === address ? outcome.state : size ? 'ready' : 'loading';
  const open = preview && (() => preview({ name: alt || 'Image', src: address }));
  return { state, src: address, size, open, ...handlers };
}
