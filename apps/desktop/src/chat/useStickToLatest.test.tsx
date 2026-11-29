import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useStickToLatest } from './useStickToLatest';

// The scroller's measurements are the one thing jsdom cannot give: a plain
// element carries the numbers a real scroller would report.
function scroller(height: number, client = 600) {
  const el = document.createElement('div');
  let top = height - client;
  let total = height;
  Object.defineProperty(el, 'clientHeight', { get: () => client });
  Object.defineProperty(el, 'scrollHeight', { get: () => total });
  Object.defineProperty(el, 'scrollTop', { get: () => top, set: (v: number) => (top = v) });
  return {
    el,
    scrollTo(next: number) {
      top = next;
      el.dispatchEvent(new Event('scroll'));
    },
    grow(by: number) {
      total += by;
    },
    shrink(by: number) {
      total -= by;
      top = Math.min(top, total - client);
      el.dispatchEvent(new Event('scroll'));
    },
  };
}

function setup() {
  const scrollToIndex = vi.fn();
  const view = scroller(2000);
  const hook = renderHook(() => useStickToLatest({ current: { scrollToIndex } } as never));
  act(() => hook.result.current.scrollerRef(view.el));
  return { scrollToIndex, view, hook };
}

const LATEST = { index: 'LAST', align: 'end', behavior: 'auto' };

describe('useStickToLatest', () => {
  it('keeps the newest text in view however much arrives at once', () => {
    const { scrollToIndex, view, hook } = setup();
    view.grow(400);
    hook.result.current.follow();
    expect(scrollToIndex).toHaveBeenCalledWith(LATEST);
  });

  it('stays where the person scrolled up to, and follows again once they are back at the end', () => {
    const { scrollToIndex, view, hook } = setup();
    act(() => view.scrollTo(900));
    view.grow(300);
    hook.result.current.follow();
    expect(scrollToIndex).not.toHaveBeenCalled();

    act(() => view.scrollTo(2300 - 600));
    hook.result.current.follow();
    expect(scrollToIndex).toHaveBeenCalledWith(LATEST);
  });

  it('keeps following when the content above shrinks, as a finished turn folds', () => {
    const { scrollToIndex, view, hook } = setup();
    act(() => view.shrink(500));
    hook.result.current.follow();
    expect(scrollToIndex).toHaveBeenCalledWith(LATEST);
  });

  it('goes to the newest message and follows again when asked to', () => {
    const { scrollToIndex, view, hook } = setup();
    act(() => view.scrollTo(100));
    act(() => hook.result.current.stick());
    expect(scrollToIndex).toHaveBeenCalledWith(LATEST);
    scrollToIndex.mockClear();
    hook.result.current.follow();
    expect(scrollToIndex).toHaveBeenCalledWith(LATEST);
  });
});
