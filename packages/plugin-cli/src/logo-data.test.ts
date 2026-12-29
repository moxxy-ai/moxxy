import { describe, expect, it } from 'vitest';
import {
  COMPACT_LOGO_LINES,
  COMPACT_LOGO_WIDTH,
  LOGO_LINES,
  LOGO_WIDTH,
} from './logo-data.js';

describe('compact boot logo', () => {
  it('keeps one aligned mark while using substantially less terminal space', () => {
    expect(COMPACT_LOGO_LINES.length).toBeLessThan(LOGO_LINES.length);
    expect(COMPACT_LOGO_WIDTH).toBeLessThan(LOGO_WIDTH);
    expect(COMPACT_LOGO_LINES.every((line) => line.length === COMPACT_LOGO_WIDTH)).toBe(true);
    expect(COMPACT_LOGO_LINES.some((line) => line.includes('@@@@'))).toBe(true);
  });
});

/** The two eyes on one row: where each starts, and what it is drawn with. */
interface EyeRow {
  readonly left: { readonly column: number; readonly text: string };
  readonly right: { readonly column: number; readonly text: string };
}

// The mark is a face: two lit eyes in a dark visor, wrapped in the ribbon.
// A row through the eyes reads ribbon, visor, eye, visor, eye, visor, ribbon.
function eyeRows(lines: ReadonlyArray<string>): EyeRow[] {
  return lines.flatMap((line) => {
    const match = /\S\s{2,}(\S+)\s+(\S+)\s{2,}\S/d.exec(line);
    if (!match?.indices) return [];
    const eye = (group: number) => ({ column: match.indices![group]![0], text: match[group]! });
    return [{ left: eye(1), right: eye(2) }];
  });
}

describe('terminal mark', () => {
  it.each([
    ['full', LOGO_LINES],
    ['compact', COMPACT_LOGO_LINES],
  ])('%s art shows two solid eyes of one shape inside the visor', (_name, lines) => {
    const rows = eyeRows(lines);
    expect(rows.length).toBeGreaterThan(0);
    const [first] = rows;
    // Every row repeats the first, so neither eye has a dent or a step in it.
    for (const row of rows) expect(row).toEqual(first);
    expect(first!.left.text).toMatch(/^█+$/);
    expect(first!.right.text).toBe(first!.left.text);
  });

  it('draws each eye of the compact art in one row, so a gap between lines cannot make two of it', () => {
    expect(eyeRows(COMPACT_LOGO_LINES)).toHaveLength(1);
  });
});
