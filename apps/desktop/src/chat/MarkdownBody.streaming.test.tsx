import { act, cleanup, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { MarkdownBody } from './MarkdownBody';

afterEach(() => { cleanup(); vi.useRealTimers(); });

it('keeps a citation label in place through each prefix and enables its complete URL only', () => {
  const citation = '[Mapa portu](https://example.com/port_(south))';
  for (let length = 1; length <= citation.length; length++) {
    const { container, unmount } = render(<MarkdownBody streaming text={'Źródło: ' + citation.slice(0, length)} />);
    const visibleLabel = 'Mapa portu'.slice(0, Math.max(0, length - 1));
    expect(container.textContent?.trimEnd(), citation.slice(0, length)).toBe(('Źródło: ' + visibleLabel).trimEnd());
    const link = container.querySelector('a');
    if (length === citation.length) expect(link).toHaveAttribute('href', 'https://example.com/port_(south)');
    else expect(link).toBeNull();
    unmount();
  }
});

it('leaves literal syntax in examples and the exact finished message recoverable', () => {
  for (const source of ['`[map](https://example`', '\n    [map](https://example', '```md\n[map](https://example', '\\[map](https://example']) {
    const { container, unmount } = render(<MarkdownBody streaming text={source} />);
    expect(container.textContent).toContain('[map](https://example');
    unmount();
  }
  const text = 'Look at [map](https://unfinished';
  const { container, rerender } = render(<MarkdownBody streaming text={text} />);
  expect(container.textContent).toBe('Look at map');
  rerender(<MarkdownBody text={text} />);
  expect(container.textContent).toBe(text);
});

it('reveals a delivered burst over multiple updates even if no next packet comes', () => {
  vi.useFakeTimers();
  const start = 'Wynik';
  const full = start + ' jest już dostępny. Tutaj można przeczytać wszystkie szczegóły.';
  const { container, rerender } = render(<MarkdownBody streaming text={start} />);
  rerender(<MarkdownBody streaming text={full} />);
  const distinct = new Set<string | null>();
  for (let i = 0; i < 20; i++) {
    act(() => vi.advanceTimersByTime(32));
    const text = container.textContent;
    expect(full.startsWith(text ?? '')).toBe(true);
    if (text !== start && text !== full) distinct.add(text);
  }
  expect(distinct.size).toBeGreaterThanOrEqual(2);
  expect(container.textContent).toBe(full);
});

it('keeps a resolved reference active while the rest of the message is streaming', () => {
  const { container } = render(<MarkdownBody streaming text={'[port]: https://example.com/map\n\nSee [port]'} />);
  expect(container.querySelector('a')).toHaveAttribute('href', 'https://example.com/map');
});

it('keeps angle destinations and quoted link titles out of the visible sentence', () => {
  const prefixes = ['<https://example.com/a)b', '<https://example.com/a)b>', 'https://example.com/path "Harbour (map', "https://example.com/path 'port)"];
  for (const destination of prefixes) {
    const { container, unmount } = render(<MarkdownBody streaming text={'See [port](' + destination} />);
    expect(container.textContent).toBe('See port');
    expect(container.querySelector('a')).toBeNull();
    unmount();
  }
});


it('keeps a citation label visible when its destination starts on the next line', () => {
  const { container } = render(<MarkdownBody streaming text={'See [port](\nhttps://example.com/wharf'} />);
  expect(container.textContent).toBe('See port');
  expect(container.querySelector('a')).toBeNull();
});
