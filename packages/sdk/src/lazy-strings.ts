/**
 * A restored conversation reads a picture's base64 from the disk only when
 * something reads it (see core's `stored-images.ts`). Code that only SIZES a
 * tool result (elision stubs, context estimates) must not read every picture
 * of a long conversation to do so: such an object carries its strings' lengths
 * under this symbol (own, not enumerable, so JSON and copies never see it).
 */
export const LAZY_STRING_LENGTHS: unique symbol = Symbol.for('moxxy.lazyStringLengths');

type Lengths = Readonly<Record<string, number>>;

/**
 * `JSON.stringify(value ?? '').length`, without reading a string held on
 * demand: its place counts as its length, which is exact for base64 (JSON
 * writes it unescaped). Held strings sit in the value itself or in objects in
 * its arrays, where restored pictures are.
 */
export function jsonLength(value: unknown): number {
  if (!isRecord(value) || !holdsAny(value)) return JSON.stringify(value ?? '').length;
  let held = 0;
  const emptied = (holder: Record<string, unknown>): Record<string, unknown> => {
    const lengths = lengthsOf(holder);
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(holder)) {
      const length = lengths ? lengths[key] : undefined;
      if (length !== undefined) {
        out[key] = '';
        held += length;
        continue;
      }
      const item = holder[key];
      out[key] = Array.isArray(item)
        ? item.map((entry: unknown) => (isRecord(entry) && lengthsOf(entry) ? emptied(entry) : entry))
        : item;
    }
    return out;
  };
  return JSON.stringify(emptied(value)).length + held;
}

function holdsAny(value: Record<string, unknown>): boolean {
  if (lengthsOf(value)) return true;
  return Object.keys(value).some((key) => {
    const item = value[key];
    return Array.isArray(item) && item.some((entry: unknown) => isRecord(entry) && lengthsOf(entry) !== null);
  });
}

function lengthsOf(value: Record<string, unknown>): Lengths | null {
  const lengths = (value as { [LAZY_STRING_LENGTHS]?: unknown })[LAZY_STRING_LENGTHS];
  return typeof lengths === 'object' && lengths !== null ? (lengths as Lengths) : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
