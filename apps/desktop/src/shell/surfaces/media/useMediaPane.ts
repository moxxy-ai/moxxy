import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, toErrorMessage, useChatMedia } from '@moxxy/client-core';
import type { ChatMediaImage, ChatMediaItem } from '@moxxy/desktop-ipc-contract';
import type { ImagePreviewItem } from '../../../chat/image-preview/types';
import {
  filterMedia,
  groupByMonth,
  type MediaKind,
  type MediaOwnerFilter,
  type MonthGroup,
} from './media-library';
import { thumbnails } from './thumbnails/thumbnails';

export interface MediaPreview {
  readonly image: ImagePreviewItem;
  /** "2 of 90" on the shelf as filtered. */
  readonly position: string;
  readonly hasPrevious: boolean;
  readonly hasNext: boolean;
  readonly previous: () => void;
  readonly next: () => void;
  readonly close: () => void;
  /** The image could not be drawn: closes the preview and says so. */
  readonly broken: () => void;
}

export interface MediaPaneState {
  readonly kind: MediaKind;
  readonly setKind: (kind: MediaKind) => void;
  readonly owner: MediaOwnerFilter;
  readonly setOwner: (owner: MediaOwnerFilter) => void;
  readonly query: string;
  readonly setQuery: (query: string) => void;
  readonly loading: boolean;
  readonly error: string | null;
  /** The chat has nothing in its library at all (not just on this shelf). */
  readonly empty: boolean;
  /** The shelf as filtered, newest first. */
  readonly items: ReadonlyArray<ChatMediaItem>;
  /** The same items under their months (the image grid's sections). */
  readonly groups: ReadonlyArray<MonthGroup<ChatMediaItem>>;
  readonly preview: MediaPreview | null;
  readonly openImage: (id: string) => void;
  readonly openFile: (id: string) => Promise<void>;
  /** Why the last open failed, until the next one. */
  readonly notice: string | null;
}

/**
 * The media pane's state: which shelf, whose items, the words searched for, and
 * the image open in the preview. The library itself is `useChatMedia`'s; the
 * pane only draws what this returns.
 */
export function useMediaPane(workspaceId: string | null): MediaPaneState {
  const library = useChatMedia(workspaceId);
  const [kind, setKind] = useState<MediaKind>('image');
  const [owner, setOwner] = useState<MediaOwnerFilter>('all');
  const [query, setQuery] = useState('');
  /** As it was when opened: reading the library again leaves the preview alone. */
  const [opened, setOpened] = useState<{ readonly id: string; readonly image: ImagePreviewItem } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const shownChat = useRef(workspaceId);

  // Another chat is another library: start it from the top.
  if (shownChat.current !== workspaceId) {
    shownChat.current = workspaceId;
    setKind('image');
    setOwner('all');
    setQuery('');
    setOpened(null);
    setNotice(null);
  }

  const { reload } = library;
  useEffect(
    () =>
      thumbnails.subscribe((change) => {
        if (change.repeats && change.workspaceId === workspaceId) reload();
      }),
    [workspaceId, reload],
  );

  const items = useMemo(
    () => filterMedia(library.items, { kind, owner, query }),
    [library.items, kind, owner, query],
  );
  const groups = useMemo(() => groupByMonth(items, new Date()), [items]);
  const images = useMemo(
    () => filterMedia(library.items, { kind: 'image', owner, query }).filter((item) => item.kind === 'image'),
    [library.items, owner, query],
  );
  const show = useCallback((item: ChatMediaImage) => {
    const image = { name: item.name ?? 'Image', src: item.src, small: thumbnails.of(item) ?? undefined };
    setNotice(null);
    setOpened({ id: item.id, image });
  }, []);

  const openImage = useCallback(
    (id: string) => {
      const item = images.find((candidate) => candidate.id === id);
      if (item) show(item);
    },
    [images, show],
  );

  const openFile = useCallback(
    async (id: string) => {
      if (!workspaceId) return;
      setNotice(null);
      try {
        await api().invoke('chat.openMediaFile', { workspaceId, id });
      } catch (e) {
        setNotice(toErrorMessage(e));
      }
    },
    [workspaceId],
  );

  const preview = useMemo((): MediaPreview | null => {
    if (!opened) return null;
    const index = images.findIndex((item) => item.id === opened.id);
    const step = (by: number) => () => {
      const target = images[index + by];
      if (target) show(target);
    };
    return {
      image: opened.image,
      position: index >= 0 ? `${index + 1} of ${images.length}` : '',
      hasPrevious: index > 0,
      hasNext: index >= 0 && index < images.length - 1,
      previous: step(-1),
      next: step(1),
      close: () => setOpened(null),
      broken: () => {
        setNotice('Cannot open this image. The file is unavailable.');
        setOpened(null);
      },
    };
  }, [opened, images, show]);

  return {
    kind,
    setKind,
    owner,
    setOwner,
    query,
    setQuery,
    loading: library.loading,
    error: library.error,
    empty: !library.loading && library.items.length === 0,
    items,
    groups,
    preview,
    openImage,
    openFile,
    notice,
  };
}
