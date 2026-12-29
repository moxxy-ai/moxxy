/**
 * Put off something slow, such as a large library or a client built from it,
 * until it is first needed. Everyone who asks gets the same one. A failure
 * goes to those who waited for it but is not kept: the next call tries again.
 */
export function loadOnce<T>(load: () => Promise<T>): () => Promise<T> {
  let loaded: Promise<T> | undefined;
  return () => {
    loaded ??= load().catch((error: unknown) => {
      loaded = undefined;
      throw error;
    });
    return loaded;
  };
}
