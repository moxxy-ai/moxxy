import type { RemoteSession } from '@moxxy/runner';

/**
 * Poll `session.getInfo()` until `predicate` holds or `timeoutMs` elapses.
 * Registry notifications update RemoteSession's local cache independently of
 * the mutation reply; this settles that mirror before a renderer follow-up
 * `session.info` fetch so the picker cannot visibly snap back.
 */
export async function waitForSessionState(
  session: RemoteSession,
  predicate: (info: ReturnType<typeof session.getInfo>) => boolean,
  timeoutMs = 1500,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      if (predicate(session.getInfo())) return;
    } catch {
      /* getInfo throws before attach — bail */
      return;
    }
    await new Promise((r) => setTimeout(r, 40));
  }
}
