import { SESSION_INFO_REFRESH_EVENT } from './types';

/** Agent discovery can finish after the picker opens. Only the latest
 * request for the current workspace may update the list. */
export function watchModelCatalog<T>(
  read: () => Promise<T>,
  apply: (value: T) => void,
  onError: (error: unknown) => void,
): () => void {
  let revision = 0;
  const refresh = (): void => {
    const current = ++revision;
    void read()
      .then((value) => {
        if (current === revision) apply(value);
      })
      .catch((error: unknown) => {
        if (current === revision) onError(error);
      });
  };
  refresh();
  window.addEventListener(SESSION_INFO_REFRESH_EVENT, refresh);
  return () => {
    revision++;
    window.removeEventListener(SESSION_INFO_REFRESH_EVENT, refresh);
  };
}
