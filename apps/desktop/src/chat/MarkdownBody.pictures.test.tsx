import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { __setApiOverride } from '@moxxy/client-core';
import { wholePictureLink } from '@moxxy/desktop-ipc-contract';
import { asEventId, asSessionId, asTurnId, type MoxxyEvent } from '@moxxy/sdk';
import { MarkdownBody } from './MarkdownBody';
import { withTranscriptLayout } from './transcript-test-layout';
import { Transcript } from './Transcript';

afterEach(() => {
  cleanup();
  __setApiOverride(null);
});
withTranscriptLayout();

const FILE = '/Users/me/Moxxy Film/Grupa/Rozmowa.png';
/** Where the chat's picture is served from, named by the address the message wrote; the host decodes it (see the media store tests). */
const address = (workspaceId: string): string => wholePictureLink(workspaceId, `p:${FILE.replaceAll(' ', '%20')}`);

// Fake IPC transport: the renderer ↔ main boundary.
function installHost() {
  __setApiOverride({ invoke: async () => null, subscribe: () => () => undefined } as never);
}

const stamp = (seq: number) => ({ id: asEventId(String(seq)), seq, ts: seq * 1000, sessionId: asSessionId('pictures'), turnId: asTurnId('t') });
function chat(content: string, workspaceId: string | undefined = 'pictures', onPreviewImage?: (image: unknown) => void) {
  const events: MoxxyEvent[] = [
    { ...stamp(1), type: 'user_prompt', source: 'user', text: 'Show me the mockup.' },
    { ...stamp(2), type: 'assistant_message', source: 'model', content, stopReason: 'end_turn' },
  ];
  return <Transcript events={events} extensions={[]} streamingText="" workspaceId={workspaceId} onPreviewImage={onPreviewImage} />;
}

describe('a picture a message shows from a file on this computer', () => {
  it('draws the file from the address the host serves it at', async () => {
    installHost();
    const { unmount } = render(chat(`Here it is:\n\n![Group chat](<${FILE}>)`));
    expect(await screen.findByText('Group chat · loading image…')).toBeVisible();
    const picture = screen.getByAltText('Group chat');
    expect(picture).toHaveAttribute('src', address('pictures'));
    expect(picture).not.toBeVisible();

    Object.defineProperties(picture, { naturalWidth: { value: 1600 }, naturalHeight: { value: 900 } });
    fireEvent.load(picture);
    expect(picture).toBeVisible();
    expect(screen.queryByText('Group chat · loading image…')).toBeNull();
    unmount();

    // Scrolled back to: it takes its place at once, so the conversation does not jump.
    render(chat(`Here it is:\n\n![Group chat](<${FILE}>)`));
    const again = await screen.findByRole('img', { name: 'Group chat' });
    expect([again.getAttribute('width'), again.getAttribute('height')]).toEqual(['1600', '900']);
  });

  it('opens the picture in the preview, like every other image in the chat', async () => {
    installHost();
    const opened: unknown[] = [];
    render(chat(`![Group chat](<${FILE}>)`, 'preview-chat', (image) => opened.push(image)));
    fireEvent.load(await screen.findByAltText('Group chat'));
    fireEvent.click(screen.getByRole('button', { name: 'Preview Group chat' }));
    expect(opened).toEqual([{ name: 'Group chat', src: address('preview-chat') }]);
  });

  it('says the picture is missing instead of drawing a broken image', async () => {
    installHost();
    render(chat(`![Group chat](<${FILE}>)`, 'another-chat'));
    fireEvent.error(await screen.findByAltText('Group chat'));
    expect(screen.getByText('Group chat · image not available')).toBeVisible();
    expect(screen.queryByAltText('Group chat')).toBeNull();
  });
});

describe('a picture a message shows from anywhere else', () => {
  const show = (content: string): void => {
    installHost();
    render(<MarkdownBody text={content} />);
  };

  it('names a picture on the web and opens it from a link, loading nothing itself', () => {
    show('![Logo](https://example.com/logo.png)');
    const link = screen.getByRole('link', { name: 'Logo · open image' });
    expect(link).toHaveAttribute('href', 'https://example.com/logo.png');
    expect(document.querySelector('img')).toBeNull();

    fireEvent.click(link);
    expect(screen.getByRole('menuitem', { name: 'Open in browser' })).toBeVisible();
  });

  it('offers the link of a picture on the web that has no description', () => {
    show('![](https://example.com/logo.png)');
    expect(screen.getByRole('link', { name: 'open image' })).toBeVisible();
  });

  it.each([
    ['its description', '[![Build](https://ci.example/badge.svg)](https://ci.example/runs)', 'Build'],
    ['a plain word without one', '[![](https://ci.example/badge.svg)](https://ci.example/runs)', 'image'],
  ])('makes a picture inside a link the text of that link: %s', (_what, content, name) => {
    show(content);
    const links = screen.getAllByRole('link');
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([[name, 'https://ci.example/runs']]);
    expect(document.querySelector('img')).toBeNull();
  });

  it('says a picture at a relative address is not available', () => {
    show('![Chart](images/chart.png)');
    expect(screen.getByText('Chart · image not available')).toBeVisible();
    expect(document.querySelector('img')).toBeNull();
  });
});
