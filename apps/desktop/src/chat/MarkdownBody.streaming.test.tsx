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
  const full = start + ' jest już dostępny. Tutaj można przeczytać wszystkie szczegóły.'.repeat(3);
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

it('keeps typing the end of an answer with its links shown as labels until each is complete', () => {
  vi.useFakeTimers();
  const start = 'Źródła: ';
  const full = start + '[RFC 3339](https://www.rfc-editor.org/rfc/rfc3339) oraz [RFC 9557](https://www.rfc-editor.org/rfc/rfc9557).';
  const { container, rerender } = render(<MarkdownBody streaming text={start} />);
  rerender(<MarkdownBody text={full} />);
  act(() => vi.advanceTimersByTime(32));
  expect(container.firstElementChild).toHaveClass('streaming');
  expect(container.textContent).not.toBe('Źródła: RFC 3339 oraz RFC 9557.');
  for (let i = 0; i < 12; i++) {
    act(() => vi.advanceTimersByTime(32));
    expect(container.textContent).not.toMatch(/\]\(|https?:/);
  }
  expect(container.textContent).toBe('Źródła: RFC 3339 oraz RFC 9557.');
  expect(container.querySelectorAll('a')).toHaveLength(2);
  expect(container.firstElementChild).not.toHaveClass('streaming');
});

it('shows an unfinished bold label as bold, without its asterisks, while it is written', () => {
  const source = 'Wynik:\n\n**Pierwszy nagłówek:** Example Domains';
  for (let length = 'Wynik:\n\n'.length + 1; length <= source.length; length++) {
    const { container, unmount } = render(<MarkdownBody streaming text={source.slice(0, length)} />);
    expect(container.textContent, source.slice(0, length)).not.toContain('*');
    unmount();
  }
  const { container } = render(<MarkdownBody streaming text={'**Pierwszy nag'} />);
  expect(container.querySelector('strong')?.textContent).toBe('Pierwszy nag');
});

it('shows an unfinished code span without its backtick while it is written', () => {
  const source = 'Strona otwarta (`https://www.iana.org/help`) w panelu.';
  for (let length = 1; length <= source.length; length++) {
    const { container, unmount } = render(<MarkdownBody streaming text={source.slice(0, length)} />);
    expect(container.textContent, source.slice(0, length)).not.toContain('`');
    unmount();
  }
});

it('leaves asterisks and backticks that are text, or a finished message, exactly as written', () => {
  for (const source of ['2 * 3 = 6', 'Gwiazdka: \\*\\*nie pogrubiaj', '```\nconst a = `x\n']) {
    const { container, unmount } = render(<MarkdownBody streaming text={source} />);
    expect(container.textContent).toContain(source.includes('```') ? 'const a = `x' : source.replace(/\\/g, ''));
    unmount();
  }
  const { container } = render(<MarkdownBody text={'**niedokończone'} />);
  expect(container.textContent).toBe('**niedokończone');
});

it('keeps a link inside unfinished bold text as a plain label with no markers', () => {
  const source = '**Zobacz [RFC 2606](https://www.iana.org/go/rfc2606) teraz**';
  for (let length = 3; length <= source.length; length++) {
    const { container, unmount } = render(<MarkdownBody streaming text={source.slice(0, length)} />);
    expect(container.textContent, source.slice(0, length)).not.toMatch(/\*|\]\(|https?:/);
    unmount();
  }
});
