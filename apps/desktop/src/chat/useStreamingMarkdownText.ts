import { useEffect, useRef, useState, type MutableRefObject } from 'react';

/** Frame budget for an inexpensive parse while there are words left to reveal. */
export const STREAMING_PARSE_INTERVAL_MS = 16;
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

/** About the pace a model writes at: text arriving faster than this is typed
 * out at this pace instead of landing in one frame. */
export const REVEAL_CHARS_PER_SECOND = 1_500;
/** Everything that arrived is on screen at most this long after it came, so
 * pacing never makes a fast answer feel slow. */
export const MAX_CATCH_UP_MS = 150;

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** Typing out is pointless where nobody watches it or motion is unwelcome. */
function showsAtOnce(interval: number): boolean {
  return interval >= 120 || document.hidden
    || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/** How long typing out what is still pending may take. */
function catchUpTime(pending: number): number {
  return Math.min(MAX_CATCH_UP_MS, (pending * 1000) / REVEAL_CHARS_PER_SECOND);
}

/** The next prefix to show: an even share of what is pending, so it is all on
 * screen by `timeLeft`. A split inside an emoji would paint a broken glyph. */
function nextPrefix(current: string, text: string, interval: number, timeLeft: number): string {
  const pending = text.length - current.length;
  if (pending <= 8 || timeLeft <= interval || !text.startsWith(current) || showsAtOnce(interval)) return text;
  const count = Math.ceil((pending * interval) / timeLeft);
  const tail = text.slice(current.length);
  const segment = graphemes.segment(tail).containing(count - 1);
  return segment ? text.slice(0, current.length + segment.index + segment.segment.length) : text;
}

/**
 * The part of a message to draw while it is written.
 *
 * Text that arrives faster than a model usually writes, including a burst
 * that comes with the end of the message, is typed out over a few frames
 * instead of landing at once, and is all on screen within
 * {@link MAX_CATCH_UP_MS}. A message that was never streamed, a finished text
 * that does not continue the streamed one, a hidden window and reduced motion
 * show the text at once.
 */
export function useStreamingMarkdownText(
  text: string,
  streaming: boolean,
  lastParseMs?: MutableRefObject<number>,
): string {
  const [shown, setShown] = useState(text);
  const current = useRef(text);
  const latest = useRef(text);
  const deadline = useRef(0);
  const written = useRef(streaming);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (streaming) written.current = true;
    latest.current = text;
    const interval = resolveStreamingParseInterval(lastParseMs?.current ?? 0);
    if (!written.current || !text.startsWith(current.current) || (!streaming && showsAtOnce(interval))) {
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = null;
      current.current = text;
      setShown(text);
      return;
    }
    deadline.current = Date.now() + catchUpTime(text.length - current.current.length);
    function schedule(): void {
      if (current.current === latest.current || timer.current !== null) return;
      const wait = resolveStreamingParseInterval(lastParseMs?.current ?? 0);
      timer.current = setTimeout(() => {
        timer.current = null;
        current.current = nextPrefix(current.current, latest.current, wait, deadline.current - Date.now());
        setShown(current.current);
        schedule();
      }, wait);
    }
    schedule();
  }, [text, streaming, lastParseMs]);

  useEffect(() => () => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }, []);

  return streaming || written.current ? shown : text;
}
