import { act, renderHook, waitFor } from '@testing-library/react';
import { expect, it } from 'vitest';
import { withTranscriptLayout } from './transcript-test-layout';
import { useTranscriptViewport, type TranscriptWindowOptions } from './useTranscriptViewport';

withTranscriptLayout();

it('compensates a previously measured offscreen row that grows while scrolling up', async () => {
  const rowKeys = Array.from({ length: 35 }, (_, i) => 'row-' + i);
  const nodes = rowKeys.map(id => ({ kind: 'thinking' as const, id, events: [] }));
  const options: TranscriptWindowOptions = {
    nodes, rowKeys, streaming: false, scrollerRef: () => {}, onAtEnd: () => {}, onNearStart: () => {},
  };
  const scroller = document.createElement('div');
  scroller.className = 'transcript__scroller';
  const items = document.createElement('div');
  items.className = 'transcript__items';
  items.style.height = '4200px';
  scroller.append(items);
  document.body.append(scroller);
  const { result, rerender, unmount } = renderHook(() => useTranscriptViewport(options, false, null));
  try {
    act(() => result.current.attach(scroller));
    rerender();
    const { virtual } = result.current;
    act(() => {
      virtual.resizeItem(2, 135);
      virtual.resizeItem(9, 140);
    });
    function readAt(top: number) {
      scroller.scrollTop = top;
      scroller.dispatchEvent(new Event('scroll'));
    }
    act(() => { readAt(1500); readAt(1200); });
    await waitFor(() => expect(virtual.scrollDirection).toBe('backward'));
    act(() => { virtual.resizeItem(2, 225); });
    expect(scroller.scrollTop).toBe(1290);
    // Resizing the message currently being read below its first line leaves the reader in place.
    const visible = virtual.getVirtualItemForOffset(1290);
    expect(visible?.index).toBe(9);
    if (!visible) throw new Error('Expected a visible message');
    act(() => { virtual.resizeItem(visible.index, visible.size + 90); });
    expect(scroller.scrollTop).toBe(1290);

    // Incoming rows initially have estimates. The first real measurement of a
    // partially exposed estimate must settle the anchor in the same frame.
    const earlier = virtual.getVirtualItemForOffset(800);
    if (!earlier) throw new Error('Expected an estimated row');
    act(() => { readAt(earlier.start + 10); });
    const before = scroller.scrollTop;
    act(() => { virtual.resizeItem(earlier.index, earlier.size + 50); });
    expect(scroller.scrollTop).toBe(before + 50);
  } finally {
    unmount();
    scroller.remove();
  }
});
