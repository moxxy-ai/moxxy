import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { __forgetChatMedia, __setApiOverride } from '@moxxy/client-core';
import type { ChatMediaItem, MoxxyApi } from '@moxxy/desktop-ipc-contract';
import { useMediaPane } from './useMediaPane';

const image = (id: string, owner: 'me' | 'agent', caption = ''): ChatMediaItem => ({
  kind: 'image',
  id,
  owner,
  seq: 1,
  ts: new Date('2026-10-10T10:00:00').getTime(),
  caption,
  mediaType: 'image/png',
  name: `${id}.png`,
  bytes: 1,
  src: `whole-${id}`,
  thumbnail: { src: `small-${id}`, whole: { width: 3840, height: 2160 } },
});

const ITEMS: ChatMediaItem[] = [
  image('i3', 'agent', 'cart page'),
  image('i2', 'me', 'concert poster'),
  image('i1', 'agent'),
  {
    kind: 'link',
    id: 'l:https://a.example/',
    owner: 'me',
    seq: 1,
    ts: 1,
    caption: '',
    url: 'https://a.example/',
    label: null,
  },
  {
    kind: 'file',
    id: 'a:1:0',
    owner: 'me',
    seq: 1,
    ts: 1,
    caption: '',
    name: 'Umowa.pdf',
    mediaType: 'application/pdf',
    bytes: 4,
    path: null,
  },
];

function host({ open = async () => ({ opened: 'app' }) }: { open?: () => Promise<unknown> } = {}) {
  const invoke = vi.fn(async (command: string) => {
    if (command === 'chat.media') return { items: ITEMS };
    if (command === 'chat.openMediaFile') return open();
    throw new Error(`unexpected ${command}`);
  });
  __setApiOverride({
    invoke: invoke as unknown as MoxxyApi['invoke'],
    subscribe: (() => () => undefined) as MoxxyApi['subscribe'],
  });
  return invoke;
}

afterEach(() => {
  __setApiOverride(null);
  __forgetChatMedia();
});

describe('useMediaPane', () => {
  it('opens on the images, everyone’s, and narrows by owner and words', async () => {
    host();
    const { result } = renderHook(() => useMediaPane('w1'));
    await waitFor(() => expect(result.current.items.map((item) => item.id)).toEqual(['i3', 'i2', 'i1']));
    expect(result.current.groups.map((group) => group.items.length)).toEqual([3]);

    act(() => result.current.setOwner('me'));
    expect(result.current.items.map((item) => item.id)).toEqual(['i2']);

    act(() => {
      result.current.setOwner('all');
      result.current.setQuery('cart');
    });
    expect(result.current.items.map((item) => item.id)).toEqual(['i3']);

    act(() => {
      result.current.setQuery('');
      result.current.setKind('file');
    });
    expect(result.current.items.map((item) => item.id)).toEqual(['a:1:0']);
    expect(result.current.empty).toBe(false);
  });

  it('previews an image at once from its small copy and steps through the images on the shelf', async () => {
    host();
    const { result } = renderHook(() => useMediaPane('w1'));
    await waitFor(() => expect(result.current.items).toHaveLength(3));

    act(() => result.current.openImage('i2'));
    expect(result.current.preview).toMatchObject({
      image: { name: 'i2.png', src: 'whole-i2', small: { src: 'small-i2', whole: { width: 3840, height: 2160 } } },
      position: '2 of 3',
      hasPrevious: true,
      hasNext: true,
    });

    act(() => result.current.preview?.next());
    expect(result.current.preview?.image).toMatchObject({ src: 'whole-i1' });
    expect(result.current.preview?.hasNext).toBe(false);

    act(() => result.current.preview?.close());
    expect(result.current.preview).toBeNull();
  });

  it('keeps the image open as it is while the library is read again', async () => {
    host();
    const { result, rerender } = renderHook(() => useMediaPane('w1'));
    await waitFor(() => expect(result.current.items).toHaveLength(3));
    act(() => result.current.openImage('i2'));
    const image = result.current.preview?.image;
    act(() => result.current.setQuery('cart'));
    rerender();
    expect(result.current.preview?.image).toBe(image);
    expect(result.current.preview?.position).toBe('');
  });

  it('opens a file through the host, and says so when it cannot', async () => {
    const invoke = host({
      open: async () => {
        throw new Error('file not found: /x');
      },
    });
    const { result } = renderHook(() => useMediaPane('w1'));
    await waitFor(() => expect(result.current.items).toHaveLength(3));
    await act(async () => result.current.openFile('a:1:0'));
    expect(invoke).toHaveBeenCalledWith('chat.openMediaFile', { workspaceId: 'w1', id: 'a:1:0' });
    expect(result.current.notice).toBe('file not found: /x');
  });

  it('starts over on another chat', async () => {
    host();
    const { result, rerender } = renderHook(({ id }) => useMediaPane(id), { initialProps: { id: 'w1' } });
    await waitFor(() => expect(result.current.items).toHaveLength(3));
    act(() => {
      result.current.setKind('link');
      result.current.setQuery('a.example');
    });
    rerender({ id: 'w2' });
    expect(result.current.kind).toBe('image');
    expect(result.current.query).toBe('');
  });
});
