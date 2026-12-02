import type { MoxxyEvent } from './events.js';
import { asPluginId } from './ids.js';

/**
 * Screenshots a tool takes so the agent can see where to act next (Computer
 * Use, Moxxy Browser) are working pictures, not results. One Calculator task
 * left seven of them; a long conversation was mostly them.
 *
 * A working screenshot stays **open** while its work may still need it: the
 * turn is running, or it stopped (Stop, an error, a lost runner) and may be
 * continued. When a turn finishes normally the runtime records it
 * ({@link TURN_SETTLED_SUBTYPE}), and every open working screenshot is
 * settled: the newest is **kept** (what the work ended on), the others are
 * **closed**. A closed screenshot is sent to the model as a fixed note and its
 * file is deleted; a kept one stays a picture like any other.
 *
 * Decided from the log alone, so the model request, the context estimate and
 * the cleanup of files agree, and the request changes only when a turn ends.
 */
export const WORKING_SCREENSHOTS_PLUGIN_ID = asPluginId('@moxxy/working-screenshots');
/** Recorded when a turn finished normally: not stopped, not failed. */
export const TURN_SETTLED_SUBTYPE = 'turn_settled';

/** What a tool sets on an image result it took only to see where to act next. */
export const WORKING_RETENTION = 'working';

const CLOSED_NOTE = '[The screenshot from this step was not kept.]';

/** Whether a tool output is a picture its tool marked as working. */
export function isWorkingScreenshot(output: unknown): boolean {
  if (typeof output !== 'object' || output === null) return false;
  const o = output as { mediaType?: unknown; retention?: unknown };
  return typeof o.mediaType === 'string' && o.retention === WORKING_RETENTION;
}

/** Whether an event records that a turn finished normally. */
export function isTurnSettled(event: MoxxyEvent): boolean {
  return event.type === 'plugin_event' && event.pluginId === WORKING_SCREENSHOTS_PLUGIN_ID && event.subtype === TURN_SETTLED_SUBTYPE;
}

export interface WorkingScreenshotFates {
  /** Seqs of working screenshots no longer sent or kept. */
  readonly closed: ReadonlySet<number>;
  /** Seqs of working screenshots kept as the picture their work ended on. */
  readonly kept: ReadonlySet<number>;
}

const NONE: WorkingScreenshotFates = { closed: new Set(), kept: new Set() };
const memo = new WeakMap<ReadonlyArray<MoxxyEvent>, WorkingScreenshotFates>();

/**
 * Which working screenshots of a log are closed and which are kept. Memoized
 * on the array's identity, like the elision fold: a log snapshot never changes.
 */
export function workingScreenshotFates(events: ReadonlyArray<MoxxyEvent>): WorkingScreenshotFates {
  const cached = memo.get(events);
  if (cached) return cached;
  let open: number[] = [];
  let closed: Set<number> | null = null;
  let kept: Set<number> | null = null;
  for (const event of events) {
    if (event.type === 'tool_result') {
      if (event.ok && isWorkingScreenshot(event.output)) open.push(event.seq);
      continue;
    }
    if (!isTurnSettled(event) || open.length === 0) continue;
    const newest = open.pop() as number;
    (kept ??= new Set()).add(newest);
    for (const seq of open) (closed ??= new Set()).add(seq);
    open = [];
  }
  const fates = closed || kept ? { closed: closed ?? new Set<number>(), kept: kept ?? new Set<number>() } : NONE;
  memo.set(events, fates);
  return fates;
}

/** What the model is told in place of a closed screenshot: its tool's words, then a note. Never reads the picture. */
export function closedScreenshotText(output: unknown): string {
  const forModel = (output as { forModel?: unknown } | null)?.forModel;
  return typeof forModel === 'string' && forModel !== '' ? `${forModel}\n${CLOSED_NOTE}` : CLOSED_NOTE;
}
