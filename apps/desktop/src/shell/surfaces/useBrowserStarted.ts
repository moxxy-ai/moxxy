import { useEffect, useState } from 'react';
import { api } from '@moxxy/client-core';
import { askBrowserForAgent } from './browser-requests';

/**
 * Whether the browser pane is there: from the first time it is shown, or from
 * the first tab an agent asks for. An agent also browses in a chat the person
 * is not looking at, and only the pane can make its tab, so the pane starts out
 * of sight then and what is on screen stays.
 */
export function useBrowserStarted(shown: boolean): boolean {
  const [started, setStarted] = useState(false);
  if (shown && !started) setStarted(true);
  useEffect(
    () =>
      api().subscribe('browser.openTab', (request) => {
        askBrowserForAgent(request);
        setStarted(true);
      }),
    [],
  );
  return started;
}
