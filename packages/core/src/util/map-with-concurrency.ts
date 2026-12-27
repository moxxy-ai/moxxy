/**
 * Map `items` through `fn` with at most `limit` in flight, preserving order.
 *
 * An uncapped `Promise.all` over files opens that many handles at once and hits
 * EMFILE/ENFILE on a large folder.
 */
export async function mapWithConcurrency<T, R>(
  items: ReadonlyArray<T>,
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const out = new Array<R>(items.length);
  // Every worker takes its next item from the same iterator.
  const waiting = items.entries();
  const worker = async (): Promise<void> => {
    for (const [index, item] of waiting) out[index] = await fn(item, index);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
