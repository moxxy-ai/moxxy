import { useState } from 'react';
import { api, toErrorMessage } from '@moxxy/client-core';

export type McpAddResult = { readonly name: string; readonly ok: true; readonly toolCount: number } | { readonly name: string; readonly ok: false; readonly error: string };

/** Add the MCP servers in a pasted config or URL; each is tested and saved apart, and the list refreshes once one was added. */
export function useMcpPasteAdd(workspaceId: string | undefined, onAdded: () => Promise<void>) {
  const [text, setTextState] = useState('');
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');
  const [results, setResults] = useState<readonly McpAddResult[]>([]);

  const setText = (next: string): void => {
    setTextState(next);
    setResults([]);
    setError('');
  };

  const add = async (): Promise<void> => {
    if (!workspaceId || !text.trim() || adding) return;
    setAdding(true);
    setError('');
    setResults([]);
    try {
      const added = await api().invoke('settings.mcpAddServers', { workspaceId, text });
      setResults(added);
      if (added.some((result) => result.ok)) await onAdded().catch(() => undefined);
    } catch (err) {
      setError(toErrorMessage(err));
    } finally {
      setAdding(false);
    }
  };

  return {
    text,
    setText,
    add,
    adding,
    error,
    results,
    canAdd: !!workspaceId && text.trim().length > 0 && !adding,
    allAdded: results.length > 0 && results.every((result) => result.ok),
  };
}
