import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { __setApiOverride } from '@moxxy/client-core';
import { asEventId, asSessionId, asTurnId, type MoxxyEvent } from '@moxxy/sdk';
import { withTranscriptLayout } from './transcript-test-layout';
import { Transcript } from './Transcript';

afterEach(() => {
  cleanup();
  __setApiOverride(null);
});
withTranscriptLayout();

const PICTURE = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const FILE = '/Users/me/Moxxy Film/Grupa/Rozmowa.png';
/** How the message names the file; the host decodes it (see the media store tests). */
const ID = `p:${FILE.replaceAll(' ', '%20')}`;

// Fake IPC transport — the renderer ↔ main boundary. The host holds one picture of the chat.
function installHost(pictures: Readonly<Record<string, string>>) {
  const invoke = vi.fn(async (command: string, args: { id?: string; offset?: number }): Promise<unknown> => {
    if (command !== 'chat.readMediaImage') return null;
    const base64 = args.id === undefined ? undefined : pictures[args.id];
    if (base64 === undefined) return null;
    return { mediaType: 'image/png', data: base64.slice(args.offset ?? 0), total: base64.length };
  });
  __setApiOverride({ invoke, subscribe: () => () => undefined } as never);
  return invoke;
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
  it('draws the file the host reads for this chat', async () => {
    const invoke = installHost({ [ID]: PICTURE });
    render(chat(`Here it is:\n\n![Group chat](<${FILE}>)`));
    const picture = await screen.findByRole('img', { name: 'Group chat' });
    await waitFor(() => expect(picture.getAttribute('src')).toBe(`data:image/png;base64,${PICTURE}`));
    expect(invoke).toHaveBeenCalledWith('chat.readMediaImage', { workspaceId: 'pictures', id: ID, offset: 0 });
  });

  it('opens the picture in the preview, like every other image in the chat', async () => {
    installHost({ [ID]: PICTURE });
    const opened: unknown[] = [];
    render(chat(`![Group chat](<${FILE}>)`, 'preview-chat', (image) => opened.push(image)));
    await screen.findByRole('img', { name: 'Group chat' });
    fireEvent.click(screen.getByRole('button', { name: 'Preview Group chat' }));
    expect(opened).toEqual([{ name: 'Group chat', mediaType: 'image/png', base64: PICTURE }]);
  });

  it('says the picture is missing instead of drawing a broken image', async () => {
    installHost({});
    render(chat(`![Group chat](<${FILE}>)`, 'another-chat'));
    expect(await screen.findByText('Group chat · image not available')).toBeVisible();
    expect(screen.queryByRole('img', { name: 'Group chat' })).toBeNull();
  });

  it('leaves a picture from the web as the address it is', async () => {
    installHost({});
    render(chat('![Logo](https://example.com/logo.png)'));
    expect((await screen.findByRole('img', { name: 'Logo' })).getAttribute('src')).toBe('https://example.com/logo.png');
  });
});
