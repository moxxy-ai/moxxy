import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { __setApiOverride } from '@moxxy/client-core';
import { wholePictureLink } from '@moxxy/desktop-ipc-contract';
import { asEventId, asSessionId, asTurnId, type MoxxyEvent } from '@moxxy/sdk';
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

  it('leaves a picture from the web as the address it is', async () => {
    installHost();
    render(chat('![Logo](https://example.com/logo.png)'));
    expect((await screen.findByRole('img', { name: 'Logo' })).getAttribute('src')).toBe('https://example.com/logo.png');
  });
});
