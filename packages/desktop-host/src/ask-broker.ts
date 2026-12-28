/**
 * Bridges the runner's `permission.check` / `approval.confirm` requests to the
 * renderer's bottom-sheet UI.
 *
 * Each {@link SessionDriver} installs a permission + approval resolver on its
 * RemoteSession (which makes the runner forward those decisions to us). The
 * resolvers call {@link openAsk}, which emits an `ask.request` to the renderer
 * and parks a promise keyed by `requestId`. When the user picks an option the
 * renderer invokes `ask.respond`, the IPC handler calls {@link answerAsk}, and
 * the parked promise resolves.
 *
 * Module-level state (not per-driver) so the single `ask.respond` IPC handler
 * can route a reply to whichever driver raised it.
 */

import type { AskRequest, AskResponse } from '@moxxy/desktop-ipc-contract';

interface Pending {
  cleanup(): void;
  readonly request: AskRequest;
  readonly send: (channel: 'ask.resolved', payload: { workspaceId: string; requestId: string }) => void;
  resolve(response: AskResponse): void;
}

const pending = new Map<string, Pending>();
let counter = 0;

/** A denied/cancelled response — used when a window closes or a session drops
 *  so the runner never blocks forever on an unanswerable prompt. */
const CANCELLED: AskResponse = { mode: 'deny' };

/**
 * Emit an ask to the renderer and await the user's reply. `send` is the
 * driver's window-broadcast so the request reaches every surface bound to that
 * session; the first `ask.respond` for the id wins.
 */
export function openAsk(
  req: Omit<AskRequest, 'requestId'>,
  send: (
    channel: 'ask.request' | 'ask.resolved',
    payload: AskRequest | { workspaceId: string; requestId: string },
  ) => void,
  signal?: AbortSignal,
): Promise<AskResponse> {
  if (signal?.aborted) return Promise.resolve(CANCELLED);
  const requestId = `ask-${++counter}`;
  const request: AskRequest = { ...req, requestId };
  return new Promise<AskResponse>((resolve) => {
    const abort = () => answerAsk(requestId, CANCELLED);
    pending.set(requestId, {
      cleanup: () => signal?.removeEventListener('abort', abort),
      request,
      send: (channel, payload) => send(channel, payload),
      resolve,
    });
    signal?.addEventListener('abort', abort, { once: true });
    send('ask.request', request);
  });
}

/** What still waits for an answer, oldest first, for a window that was not there when it was asked. */
export function pendingAsks(): ReadonlyArray<AskRequest> {
  return [...pending.values()].map((p) => p.request);
}

/** Resolve a parked ask with the renderer's response. No-op if unknown/stale. */
export function answerAsk(requestId: string, response: AskResponse): void {
  const p = pending.get(requestId);
  if (!p) return;
  pending.delete(requestId);
  p.cleanup();
  p.send('ask.resolved', { workspaceId: p.request.workspaceId, requestId });
  p.resolve(response);
}

/** Cancel (deny) every pending ask for a workspace — call on session/driver
 *  teardown so a half-shown prompt doesn't hang the runner. */
export function cancelAsksFor(workspaceId: string): void {
  for (const [id, p] of pending) {
    if (p.request.workspaceId === workspaceId) {
      pending.delete(id);
      p.cleanup();
      p.send('ask.resolved', { workspaceId, requestId: id });
      p.resolve(CANCELLED);
    }
  }
}
