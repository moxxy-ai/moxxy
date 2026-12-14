/** The strip of a turn's pictures redraws only when its pictures change, not on every streamed word. */
import { useState } from 'react';
import { act, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { ResultImage } from '../result-images/result-images';
import { ImageStrip } from './ToolImages';

/** A picture that counts how often its bytes are read: each read builds a data URL as long as the picture. */
function countedPicture(): { readonly images: ReadonlyArray<ResultImage>; readonly reads: () => number } {
  let reads = 0;
  const image = { mediaType: 'image/png' } as { mediaType: string; base64: string };
  Object.defineProperty(image, 'base64', { get: () => (reads++, 'iVBORw0KGgo'), enumerable: true });
  return { images: [{ tool: 'image_generation', image }], reads: () => reads };
}

describe('the image strip', () => {
  it('does not rebuild its pictures when the conversation around it updates', () => {
    const picture = countedPicture();
    let tick: () => void = () => undefined;
    function Around(): JSX.Element {
      const [text, setText] = useState('');
      tick = () => setText((value) => `${value}word `);
      return (
        <>
          <p>{text}</p>
          <ImageStrip images={picture.images} />
        </>
      );
    }
    render(<Around />);
    const first = picture.reads();
    expect(first).toBeGreaterThan(0);
    for (let i = 0; i < 20; i++) act(() => tick());
    expect(picture.reads()).toBe(first);
  });
});
