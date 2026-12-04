import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AttachmentReaderContext } from '../attachments/AttachmentReaderContext';
import { UserBlock } from './UserBlock';

describe('UserBlock with attachments whose bytes stayed in the runner', () => {
  it('shows the attachment label when an image has no bytes to preview', () => {
    render(<UserBlock text="photo" attachments={[
      { kind: 'image', content: '', name: 'photo.png', mediaType: 'image/png' },
    ]} />);
    expect(screen.queryByRole('button', { name: 'Preview attached image photo.png' })).toBeNull();
    expect(screen.getByText('photo.png')).toBeTruthy();
  });

  it('labels a left-out document with its real size', () => {
    render(
      <UserBlock
        text="the scan"
        seq={4}
        attachments={[
          { kind: 'document', content: '', mediaType: 'application/pdf', name: 'scan.pdf', omittedBytes: 20 * 1024 * 1024 },
        ]}
      />,
    );
    expect(screen.getByTitle('scan.pdf · 20.0 MB')).toBeTruthy();
  });

  it('reads a left-out image back and shows its thumbnail', async () => {
    const read = vi.fn(async () => 'QUJD');
    render(
      <AttachmentReaderContext.Provider value={read}>
        <UserBlock
          text="a screenshot"
          seq={4}
          attachments={[{ kind: 'image', content: '', mediaType: 'image/png', name: 'shot.png', omittedBytes: 3 * 1024 * 1024 }]}
        />
      </AttachmentReaderContext.Provider>,
    );
    const img = await screen.findByAltText('shot.png');
    expect(img.getAttribute('src')).toBe('data:image/png;base64,QUJD');
    expect(read).toHaveBeenCalledWith(4, 0);
  });

  it('falls back to a labelled chip when the image cannot be read', async () => {
    const read = vi.fn(async () => {
      throw new Error('gone');
    });
    render(
      <AttachmentReaderContext.Provider value={read}>
        <UserBlock
          text="a screenshot"
          seq={4}
          attachments={[{ kind: 'image', content: '', mediaType: 'image/png', name: 'shot.png', omittedBytes: 3 * 1024 * 1024 }]}
        />
      </AttachmentReaderContext.Provider>,
    );
    expect(await screen.findByTitle('shot.png · 3.0 MB')).toBeTruthy();
    expect(screen.queryByAltText('shot.png')).toBeNull();
  });
});

it('reserves the same thumbnail slot while image bytes are loading and after they arrive', async () => {
  let finish: (bytes: string) => void = () => { throw new Error('Image read did not start'); };
  const read = () => new Promise<string>(resolve => { finish = resolve; });
  render(
    <AttachmentReaderContext.Provider value={read}>
      <UserBlock text="illustration" seq={12} attachments={[
        { kind: 'image', name: 'drawing.png', content: '', mediaType: 'image/png', omittedBytes: 2048 },
      ]} />
    </AttachmentReaderContext.Provider>,
  );
  const slot = screen.getByTitle('drawing.png · 2 KB').closest('.attachment-image-slot');
  expect(slot).toBeTruthy();
  finish('iVBORw0KGgo=');
  expect((await screen.findByAltText('drawing.png')).closest('.attachment-image-slot')).toBe(slot);
});
