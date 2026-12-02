import { describe, expect, it } from 'vitest';
import type { MoxxyEvent } from './events.js';
import {
  closedScreenshotText,
  isTurnSettled,
  isWorkingScreenshot,
  TURN_SETTLED_SUBTYPE,
  WORKING_SCREENSHOTS_PLUGIN_ID,
  workingScreenshotFates,
} from './working-screenshots.js';

let seq = 0;
const base = (turnId: string) => ({ id: `e${seq}`, seq: seq++, ts: 0, sessionId: 's', turnId }) as const;
const prompt = (turnId: string): MoxxyEvent =>
  ({ ...base(turnId), type: 'user_prompt', source: 'user', text: 'go' }) as unknown as MoxxyEvent;
const shot = (turnId: string, extra: Record<string, unknown> = {}): MoxxyEvent =>
  ({
    ...base(turnId),
    type: 'tool_result',
    source: 'tool',
    callId: `c${seq}`,
    ok: true,
    output: { mediaType: 'image/jpeg', base64: 'AAAA', forModel: 'Clicked 7.', retention: 'working', ...extra },
  }) as unknown as MoxxyEvent;
const picture = (turnId: string): MoxxyEvent =>
  ({ ...base(turnId), type: 'tool_result', source: 'tool', callId: `c${seq}`, ok: true, output: { mediaType: 'image/png', base64: 'AAAA' } }) as unknown as MoxxyEvent;
const settled = (turnId: string): MoxxyEvent =>
  ({
    ...base(turnId),
    type: 'plugin_event',
    source: 'system',
    pluginId: WORKING_SCREENSHOTS_PLUGIN_ID,
    subtype: TURN_SETTLED_SUBTYPE,
    payload: {},
  }) as unknown as MoxxyEvent;

const seqs = (events: MoxxyEvent[], ...indexes: number[]) => indexes.map((i) => events[i]!.seq);

describe('working screenshots', () => {
  it('knows a working screenshot by the retention its tool gave it', () => {
    expect(isWorkingScreenshot({ mediaType: 'image/jpeg', base64: 'A', retention: 'working' })).toBe(true);
    expect(isWorkingScreenshot({ mediaType: 'image/jpeg', base64: 'A' })).toBe(false);
    expect(isWorkingScreenshot({ retention: 'working' })).toBe(false);
    expect(isWorkingScreenshot('text')).toBe(false);
  });

  it('knows the end of a finished turn only by its own record', () => {
    expect(isTurnSettled(settled('t1'))).toBe(true);
    expect(isTurnSettled({ ...settled('t1'), pluginId: 'other' } as unknown as MoxxyEvent)).toBe(false);
    expect(isTurnSettled(prompt('t1'))).toBe(false);
  });

  it('closes nothing while no turn has finished', () => {
    const events = [prompt('t1'), shot('t1'), shot('t1')];
    expect(workingScreenshotFates(events)).toEqual({ closed: new Set(), kept: new Set() });
  });

  it('keeps the last screenshot of a finished turn and closes the others', () => {
    const events = [prompt('t1'), shot('t1'), shot('t1'), shot('t1'), settled('t1')];
    const fates = workingScreenshotFates(events);
    expect([...fates.closed]).toEqual(seqs(events, 1, 2));
    expect([...fates.kept]).toEqual(seqs(events, 3));
  });

  it('keeps the screenshots of a stopped turn open until a later turn finishes', () => {
    const stopped = [prompt('t1'), shot('t1'), shot('t1')];
    expect(workingScreenshotFates(stopped).closed.size).toBe(0);
    const events = [...stopped, prompt('t2'), shot('t2'), shot('t2'), settled('t2')];
    const fates = workingScreenshotFates(events);
    expect([...fates.closed]).toEqual(seqs(events, 1, 2, 4));
    expect([...fates.kept]).toEqual(seqs(events, 5));
  });

  it('keeps the newest screenshot when the turn that finished took none', () => {
    const events = [prompt('t1'), shot('t1'), shot('t1'), prompt('t2'), settled('t2')];
    const fates = workingScreenshotFates(events);
    expect([...fates.closed]).toEqual(seqs(events, 1));
    expect([...fates.kept]).toEqual(seqs(events, 2));
  });

  it('never touches a kept screenshot again, and opens a new round after a finished turn', () => {
    const events = [prompt('t1'), shot('t1'), settled('t1'), prompt('t2'), shot('t2'), shot('t2')];
    const fates = workingScreenshotFates(events);
    expect([...fates.kept]).toEqual(seqs(events, 1));
    expect(fates.closed.size).toBe(0);
    const later = [...events, settled('t2')];
    expect([...workingScreenshotFates(later).kept]).toEqual(seqs(later, 1, 5));
    expect([...workingScreenshotFates(later).closed]).toEqual(seqs(later, 4));
  });

  it('leaves every other picture alone', () => {
    const events = [prompt('t1'), picture('t1'), shot('t1'), picture('t1'), settled('t1')];
    const fates = workingScreenshotFates(events);
    expect(fates.closed.size).toBe(0);
    expect([...fates.kept]).toEqual(seqs(events, 2));
  });

  it('ignores a failed result', () => {
    const failed = { ...shot('t1'), ok: false } as MoxxyEvent;
    const events = [prompt('t1'), shot('t1'), failed, settled('t1')];
    expect([...workingScreenshotFates(events).kept]).toEqual(seqs(events, 1));
  });

  it('says what the model is told in place of a closed screenshot, without reading the picture', () => {
    const output = { mediaType: 'image/jpeg', forModel: 'Clicked 7.', retention: 'working' } as Record<string, unknown>;
    Object.defineProperty(output, 'base64', {
      enumerable: true,
      get: () => {
        throw new Error('the picture was read');
      },
    });
    expect(closedScreenshotText(output)).toBe('Clicked 7.\n[The screenshot from this step was not kept.]');
    expect(closedScreenshotText({ mediaType: 'image/jpeg', retention: 'working' })).toBe('[The screenshot from this step was not kept.]');
  });
});
