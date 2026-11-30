import { useEffect, useRef, useState, type MutableRefObject } from 'react';

/** Frame budget for an inexpensive parse while there are words left to reveal. */
export const STREAMING_PARSE_INTERVAL_MS = 32;
/** Slowest, so a very long answer still visibly advances while it is written. */
export const STREAMING_PARSE_MAX_INTERVAL_MS = 1_500;
/**
 * How much thread time a parse is allowed to claim: one part parsing to four
 * parts everything else, so Markdown can take at most a fifth of the renderer
 * however large the message gets.
 */
const PARSE_BUDGET_RATIO = 5;

/**
 * How long to wait before re-parsing, given what the last parse actually cost.
 *
 * Throttling by a fixed interval bounds how OFTEN we parse but not how much
 * each parse costs, and a single parse of a long answer is expensive on its own
 * — a profile of a 300-item list mid-stream still had Markdown at half the
 * window with a fixed interval in place. Guessing from the character count was
 * no better: cost depends on structure, and three hundred list items are far
 * dearer than the same characters of prose.
 *
 * So the interval is derived from the measured cost of the previous parse. If a
 * parse takes 200ms the next one is 1000ms away, and Markdown settles at a
 * fifth of the thread no matter how the answer is shaped.
 */
export function resolveStreamingParseInterval(lastParseMs: number): number {
  const cost = Number.isFinite(lastParseMs) ? Math.max(0, lastParseMs) : 0;
  return Math.min(
    STREAMING_PARSE_MAX_INTERVAL_MS,
    Math.max(STREAMING_PARSE_INTERVAL_MS, cost * PARSE_BUDGET_RATIO),
  );
}

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** Drain incoming bursts over a few frames; costly parses and background tabs
 * catch up in one pass. A split inside an emoji would paint a broken glyph. */
function nextPrefix(current: string, text: string, interval: number): string {
  const pending = text.length - current.length;
  if (pending <= 8 || !text.startsWith(current) || interval >= 120
    || document.hidden || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return text;
  const count = Math.max(5, Math.ceil(pending * interval / 120));
  const tail = text.slice(current.length);
  const segment = graphemes.segment(tail).containing(count - 1);
  return segment ? text.slice(0, current.length + segment.index + segment.segment.length) : text;
}

export function useStreamingMarkdownText(
  text: string,
  streaming: boolean,
  lastParseMs?: MutableRefObject<number>,
): string {
  const [shown, setShown] = useState(text);
  const current = useRef(text);
  const latest = useRef(text);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    latest.current = text;
    if (!streaming) {
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = null;
      current.current = text;
      setShown(text);
      return;
    }
    function schedule(): void {
      if (current.current === latest.current || timer.current !== null) return;
      const interval = resolveStreamingParseInterval(lastParseMs?.current ?? 0);
      timer.current = setTimeout(() => {
        timer.current = null;
        current.current = nextPrefix(current.current, latest.current, interval);
        setShown(current.current);
        schedule();
      }, interval);
    }
    schedule();
  }, [text, streaming, lastParseMs]);

  useEffect(() => () => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }, []);

  return streaming ? shown : text;
}
