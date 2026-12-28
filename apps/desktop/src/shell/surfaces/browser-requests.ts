/**
 * Pages asked for in the Moxxy browser, waiting for the browser pane: the
 * address of a chat link, or a tab an agent opens. The pane may mount only
 * because of the request, so it waits here until the pane takes it.
 */

export interface BrowserRequest {
  readonly url: string;
  /** Set for a tab an agent asked for: main waits for the tab adopted under this id. */
  readonly requestId?: string;
}

const pending: BrowserRequest[] = [];
const seenLinks = new Set<string>();
const listeners = new Set<() => void>();

function wait(request: BrowserRequest): void {
  pending.push(request);
  for (const listener of listeners) listener();
}

/**
 * A chat link. Two chats with a workbench can be open at once (a workspace and
 * a channel bot); main stamps every click, so one click opens one tab.
 */
export function askBrowserFor(request: { readonly requestId: string; readonly url: string }): void {
  if (seenLinks.has(request.requestId)) return;
  seenLinks.add(request.requestId);
  wait({ url: request.url });
}

/** A tab an agent asked main for. */
export function askBrowserForAgent({ requestId, url }: { readonly requestId: string; readonly url: string }): void {
  wait({ url, requestId });
}

/** Whether a page is waiting, without taking it: the pane starts at it then, not at the home page. */
export function hasBrowserRequests(): boolean {
  return pending.length > 0;
}

/** Every waiting page, once. */
export function takeBrowserRequests(): BrowserRequest[] {
  return pending.splice(0);
}

/** Called each time a page starts waiting; returns the way to stop. */
export function onBrowserRequest(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
