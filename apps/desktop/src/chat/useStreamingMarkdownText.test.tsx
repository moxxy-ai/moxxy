import { useRef } from 'react';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  resolveStreamingParseInterval,
  useStreamingMarkdownText,
  STREAMING_PARSE_INTERVAL_MS,
  STREAMING_PARSE_MAX_INTERVAL_MS,
  MAX_CATCH_UP_MS,
} from './useStreamingMarkdownText';

function Probe({ text, streaming }: { readonly text: string; readonly streaming: boolean }) {
  const cost = useRef(0);
  return <span data-testid="shown">{useStreamingMarkdownText(text, streaming, cost)}</span>;
}

const shown = (): string => screen.getByTestId('shown').textContent ?? '';

describe('useStreamingMarkdownText', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('collapses the deltas that land inside one interval into a single update', () => {
    const { rerender } = render(<Probe text="a" streaming />);
    expect(shown()).toBe('a');

    for (const text of ['ab', 'abc', 'abcd', 'abcde']) rerender(<Probe text={text} streaming />);
    // Nothing published yet: the deltas are riding on one scheduled tick.
    expect(shown()).toBe('a');

    act(() => { vi.advanceTimersByTime(80); });
    expect(shown()).toBe('abcde');
  });

  it('keeps typing what arrived with the end of the message and shows all of it within the catch-up limit', () => {
    // OpenCode sent the last 296 characters 21 ms before it finished: they
    // used to land on screen in one frame.
    const start = 'Strona otwarta w panelu. ';
    const full = start + 'x'.repeat(251);
    const { rerender } = render(<Probe text={start} streaming />);
    rerender(<Probe text={full} streaming={false} />);
    expect(shown()).toBe(start);

    let previous = shown().length;
    let steps = 0;
    while (shown() !== full) {
      act(() => { vi.advanceTimersByTime(STREAMING_PARSE_INTERVAL_MS); });
      steps++;
      expect(full.startsWith(shown())).toBe(true);
      expect(shown().length - previous).toBeLessThanOrEqual(40);
      // Fast enough not to feel held back: all of it within 150 ms.
      expect(steps * STREAMING_PARSE_INTERVAL_MS).toBeLessThanOrEqual(150);
      previous = shown().length;
    }
    expect(steps).toBeGreaterThanOrEqual(6);
  });

  it('never holds back a long answer that arrives at once for longer than the catch-up limit', () => {
    const { rerender } = render(<Probe text="Start. " streaming />);
    const full = 'Start. ' + 'y'.repeat(2_000);
    rerender(<Probe text={full} streaming={false} />);
    act(() => { vi.advanceTimersByTime(150); });
    expect(MAX_CATCH_UP_MS).toBeLessThanOrEqual(150);
    expect(shown()).toBe(full);
  });

  it('adds no wait while text arrives at the pace a model usually writes', () => {
    let text = 'Odpowiedź';
    const { rerender } = render(<Probe text={text} streaming />);
    for (let i = 0; i < 10; i++) {
      text += ' słowo4567';
      rerender(<Probe text={text} streaming />);
      act(() => { vi.advanceTimersByTime(STREAMING_PARSE_INTERVAL_MS); });
      expect(shown()).toBe(text);
    }
  });

  it('shows the end at once when the person asks for reduced motion', () => {
    const matchMedia = window.matchMedia;
    window.matchMedia = ((query: string) => ({ matches: query.includes('reduce') })) as unknown as typeof window.matchMedia;
    try {
      const { rerender } = render(<Probe text="Start. " streaming />);
      rerender(<Probe text={'Start. ' + 'z'.repeat(300)} streaming={false} />);
      expect(shown()).toBe('Start. ' + 'z'.repeat(300));
    } finally {
      window.matchMedia = matchMedia;
    }
  });

  it('shows a finished text that does not continue the streamed one at once', () => {
    const { rerender } = render(<Probe text="draft words" streaming />);
    rerender(<Probe text={'Final answer. ' + 'q'.repeat(200)} streaming={false} />);
    expect(shown()).toBe('Final answer. ' + 'q'.repeat(200));
  });

  it('leaves a message that never streams entirely alone', () => {
    const { rerender } = render(<Probe text="static" streaming={false} />);
    expect(shown()).toBe('static');
    rerender(<Probe text="edited" streaming={false} />);
    expect(shown()).toBe('edited');
  });

  it('keeps publishing across successive intervals while text keeps arriving', () => {
    const { rerender } = render(<Probe text="1" streaming />);
    rerender(<Probe text="12" streaming />);
    act(() => { vi.advanceTimersByTime(80); });
    expect(shown()).toBe('12');

    rerender(<Probe text="123" streaming />);
    act(() => { vi.advanceTimersByTime(80); });
    expect(shown()).toBe('123');
  });
});

describe('resolveStreamingParseInterval', () => {
  it('holds Markdown to a fifth of the thread whatever the parse costs', () => {
    // Nothing measured yet, or a parse so cheap it does not matter: stay fast.
    expect(resolveStreamingParseInterval(0)).toBe(STREAMING_PARSE_INTERVAL_MS);
    expect(resolveStreamingParseInterval(3)).toBe(STREAMING_PARSE_INTERVAL_MS);
    expect(resolveStreamingParseInterval(10)).toBe(50);
    // A parse that costs real time buys proportionally more silence after it,
    // so parsing settles at one part in five of the renderer.
    expect(resolveStreamingParseInterval(40)).toBe(200);
    expect(resolveStreamingParseInterval(200)).toBe(1_000);
    // Never so slow that a long answer visibly stalls.
    expect(resolveStreamingParseInterval(10_000)).toBe(STREAMING_PARSE_MAX_INTERVAL_MS);
    expect(resolveStreamingParseInterval(Number.NaN)).toBe(STREAMING_PARSE_INTERVAL_MS);
    expect(resolveStreamingParseInterval(-5)).toBe(STREAMING_PARSE_INTERVAL_MS);
  });
});
