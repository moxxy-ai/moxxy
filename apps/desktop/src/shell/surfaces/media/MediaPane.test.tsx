import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { __forgetChatMedia, __setApiOverride } from '@moxxy/client-core';
import type { ChatMediaItem, MoxxyApi } from '@moxxy/desktop-ipc-contract';
import { MediaPane } from './MediaPane';

const WHOLE = 'moxxy-app://chat-media/w1/whole/';
const SMALL = 'moxxy-app://chat-media/w1/small/';
const OCT = new Date(`${new Date().getFullYear()}-10-10T10:00:00`).getTime();

const ITEMS: ChatMediaItem[] = [
  {
    kind: 'image',
    id: 't:9:0',
    owner: 'agent',
    seq: 9,
    ts: OCT,
    caption: 'browser_capture cart',
    mediaType: 'image/png',
    name: null,
    bytes: 70,
    src: `${WHOLE}shot`,
    thumbnail: { src: `${SMALL}shot.jpg`, whole: { width: 3840, height: 2160 } },
  },
  {
    kind: 'image',
    id: 'a:2:0',
    owner: 'me',
    seq: 2,
    ts: OCT,
    caption: 'my poster',
    mediaType: 'image/png',
    name: 'poster.png',
    bytes: 70,
    src: `${WHOLE}poster`,
    thumbnail: { src: `${SMALL}poster.jpg`, whole: { width: 3840, height: 2160 } },
  },
  {
    kind: 'link',
    id: 'l:https://tickets.example/visual',
    owner: 'agent',
    seq: 8,
    ts: OCT,
    caption: '',
    url: 'https://tickets.example/visual',
    label: 'Visual Concert tickets',
  },
  {
    kind: 'file',
    id: 'a:2:1',
    owner: 'me',
    seq: 2,
    ts: OCT,
    caption: '',
    name: 'Umowa powierzenia.pdf',
    mediaType: 'application/pdf',
    bytes: 5_536_000,
    path: null,
  },
  {
    kind: 'file',
    id: 'f:/gone.md',
    owner: 'agent',
    seq: 7,
    ts: OCT,
    caption: '',
    name: 'gone.md',
    mediaType: null,
    bytes: null,
    path: '/gone.md',
  },
];

function host(items: ReadonlyArray<ChatMediaItem> = ITEMS) {
  const invoke = vi.fn(async (command: string, args: { id?: string; offset?: number }) => {
    switch (command) {
      case 'chat.media':
        return { items };
      case 'chat.saveMediaThumbnail':
        return { thumbnail: { src: `${SMALL}drawn.jpg`, whole: { width: 9, height: 9 } }, repeats: false };
      case 'chat.openMediaFile':
        return { opened: 'app' };
      default:
        throw new Error(`unexpected ${command} ${JSON.stringify(args)}`);
    }
  });
  __setApiOverride({
    invoke: invoke as unknown as MoxxyApi['invoke'],
    subscribe: (() => () => undefined) as MoxxyApi['subscribe'],
  });
  return invoke;
}

/** What the window's one drawing worker was asked for, and what answers the last question. */
const worker = { asked: [] as string[], answer: (): void => undefined };

/** Stands in for the browser's worker, which the test DOM does not have. */
class DrawingWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  postMessage({ id, src }: { id: number; src: string }): void {
    worker.asked.push(src);
    const drawing = { whole: { width: 9, height: 9 }, mediaType: 'image/jpeg', base64: 'AAAA' };
    worker.answer = () => this.onmessage?.({ data: { id, drawing } });
  }
  terminate(): void {}
}

/**
 * Stands in for the browser's layout: how far outside the visible part of the
 * list each tile is, by its name. As in the browser, a list that scrolls inside
 * the window is widened by `scrollMargin` only; `rootMargin` widens the window.
 */
function tilesAt(distances: Readonly<Record<string, number>>): void {
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(
        private readonly report: (entries: ReadonlyArray<{ isIntersecting: boolean }>) => void,
        private readonly options: { readonly scrollMargin?: string } = {},
      ) {}
      observe(tile: Element): void {
        const distance = distances[tile.getAttribute('aria-label') ?? ''] ?? 0;
        this.report([{ isIntersecting: distance <= Number.parseInt(this.options.scrollMargin ?? '0', 10) }]);
      }
      disconnect(): void {}
    },
  );
}

/** Images of the library by name, the newest first. */
function images(names: ReadonlyArray<string>, thumbnail: boolean): ChatMediaItem[] {
  return names.map((name, at) => ({
    kind: 'image',
    id: `a:${at}:0`,
    owner: 'me',
    seq: names.length - at,
    ts: OCT,
    caption: '',
    mediaType: 'image/png',
    name,
    bytes: 70,
    src: `${WHOLE}${name}`,
    thumbnail: thumbnail ? { src: `${SMALL}${name}`, whole: { width: 9, height: 9 } } : null,
  }));
}

afterEach(() => {
  __setApiOverride(null);
  __forgetChatMedia();
  vi.unstubAllGlobals();
  worker.asked.length = 0;
});

describe('MediaPane', () => {
  it("opens on the chat's images under their month, each drawn from its thumbnail", async () => {
    host();
    render(<MediaPane workspaceId="w1" />);
    const grid = await screen.findByRole('list', { name: 'October' });
    const tiles = within(grid).getAllByRole('button');
    expect(tiles).toHaveLength(2);
    expect(within(tiles[1] as HTMLElement).getByRole('img')).toHaveAttribute('src', `${SMALL}poster.jpg`);
    expect(within(tiles[0] as HTMLElement).getByLabelText('From the agent')).toBeInTheDocument();
  });

  it('lists an image with no thumbnail at once, and draws one for it', async () => {
    vi.stubGlobal('Worker', DrawingWorker);
    const [shot] = ITEMS;
    if (shot?.kind !== 'image') throw new Error('the first item is an image');
    host([{ ...shot, src: `${WHOLE}new`, thumbnail: null }]);
    render(<MediaPane workspaceId="w1" />);
    const tile = within(await screen.findByRole('list', { name: 'October' })).getByRole('button');
    await waitFor(() => expect(worker.asked).toEqual([`${WHOLE}new`]));
    expect(within(tile).queryByRole('img')).toBeNull();
    worker.answer();
    await waitFor(() => expect(within(tile).getByRole('img')).toHaveAttribute('src', `${SMALL}drawn.jpg`));
  });

  it('has an image ready before its tile scrolls into view, and none far from it', async () => {
    tilesAt({ 'seen.png': 0, 'next.png': 400, 'far.png': 5000 });
    host(images(['seen.png', 'next.png', 'far.png'], true));
    render(<MediaPane workspaceId="w1" />);
    await waitFor(() => expect(screen.getAllByRole('img').map((image) => image.getAttribute('alt'))).toEqual(['seen.png', 'next.png']));
  });

  it('draws first for the tiles in view, not for those above them', async () => {
    vi.stubGlobal('Worker', DrawingWorker);
    tilesAt({ 'above.png': 400, 'seen.png': 0 });
    host(images(['above.png', 'seen.png'], false));
    render(<MediaPane workspaceId="w1" />);
    await waitFor(() => expect(worker.asked).toEqual([`${WHOLE}seen.png`]));
    worker.answer();
    await waitFor(() => expect(screen.getByRole('img')).toHaveAttribute('src', `${SMALL}drawn.jpg`));
  });

  it('draws the image itself when its thumbnail is gone, and an icon when that is gone too', async () => {
    host();
    render(<MediaPane workspaceId="w1" />);
    const [tile] = within(await screen.findByRole('list', { name: 'October' })).getAllByRole('button');
    fireEvent.error(within(tile as HTMLElement).getByRole('img'));
    expect(within(tile as HTMLElement).getByRole('img')).toHaveAttribute('src', `${WHOLE}shot`);
    fireEvent.error(within(tile as HTMLElement).getByRole('img'));
    expect(within(tile as HTMLElement).queryByRole('img')).toBeNull();
  });

  it('opens an image in the preview, where it steps to the next', async () => {
    host();
    render(<MediaPane workspaceId="w1" />);
    const grid = await screen.findByRole('list', { name: 'October' });
    fireEvent.click(within(grid).getAllByRole('button')[0] as HTMLElement);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('img')).toHaveAttribute('src', `${WHOLE}shot`);
    expect(screen.getByText('1 of 2')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next image' }));
    expect(await screen.findByText('2 of 2')).toBeInTheDocument();
  });

  it('closes the preview and says so when the image is no longer there', async () => {
    host();
    render(<MediaPane workspaceId="w1" />);
    fireEvent.click(within(await screen.findByRole('list', { name: 'October' })).getAllByRole('button')[0] as HTMLElement);
    fireEvent.error(within(await screen.findByRole('dialog')).getByRole('img'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('Cannot open this image. The file is unavailable.');
  });

  it("shows only the person's images, or the agent's", async () => {
    host();
    render(<MediaPane workspaceId="w1" />);
    await screen.findByRole('list', { name: 'October' });
    fireEvent.click(screen.getByRole('radio', { name: 'You' }));
    expect(within(screen.getByRole('list', { name: 'October' })).getAllByRole('button')).toHaveLength(1);
  });

  it('lists files with their size, opens one through the host, and marks one no longer on the disk', async () => {
    const invoke = host();
    render(<MediaPane workspaceId="w1" />);
    fireEvent.click(await screen.findByTestId('media-kind-file'));
    const contract = await screen.findByRole('button', { name: /Umowa powierzenia\.pdf/ });
    expect(contract).toHaveTextContent('5.3 MB');
    fireEvent.click(contract);
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('chat.openMediaFile', { workspaceId: 'w1', id: 'a:2:1' }),
    );
    expect(screen.getByRole('button', { name: /gone\.md/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /gone\.md/ })).toHaveTextContent('Not on this computer');
  });

  it('lists links that open the way a link in the chat does', async () => {
    host();
    render(<MediaPane workspaceId="w1" />);
    fireEvent.click(await screen.findByTestId('media-kind-link'));
    const ticket = await screen.findByRole('link', { name: /Visual Concert tickets/ });
    expect(ticket).toHaveAttribute('href', 'https://tickets.example/visual');
    expect(ticket).not.toHaveAttribute('target');
    expect(ticket).toHaveAttribute('rel', 'noreferrer noopener');
    expect(ticket).toHaveTextContent('tickets.example');
  });

  it('offers the link menu on a link, so it opens in the default browser and never in a window of the app', async () => {
    const invoke = host();
    render(<MediaPane workspaceId="w1" />);
    fireEvent.click(await screen.findByTestId('media-kind-link'));
    fireEvent.click(await screen.findByRole('link', { name: /Visual Concert tickets/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Open in browser' }));

    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('onboarding.openExternal', { url: 'https://tickets.example/visual' }),
    );
  });

  it('finds by words, and says when nothing matches', async () => {
    host();
    render(<MediaPane workspaceId="w1" />);
    await screen.findByRole('list', { name: 'October' });
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'poster' } });
    expect(within(screen.getByRole('list', { name: 'October' })).getAllByRole('button')).toHaveLength(1);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'nothing like it' } });
    expect(screen.getByText('No images match “nothing like it”.')).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Escape' });
    expect(screen.getByRole('searchbox')).toHaveValue('');
  });

  it('says what will collect here while the chat has nothing', async () => {
    host([]);
    render(<MediaPane workspaceId="w1" />);
    expect(await screen.findByText('Nothing shared in this chat yet')).toBeInTheDocument();
  });
});
