import { useEffect, useState } from 'react';
import { api } from '@moxxy/client-core';
import type { McpEntrySource, McpEntryTest, McpSourceChoice } from '@moxxy/sdk';
import type { McpServerEntry } from '@moxxy/desktop-ipc-contract';

type ActionState = { busy?: 'save' | 'test'; result?: McpEntryTest; error?: string };

/** The chat's agent's own MCP servers that Moxxy also has, the person's pick of copy, and the test of a Moxxy entry. */
export function useMcpSources(servers: readonly McpServerEntry[], workspaceId?: string) {
  const [agent, setAgent] = useState<string | null>(null);
  const [choices, setChoices] = useState<readonly McpSourceChoice[]>([]);
  const [notice, setNotice] = useState('');
  // Asking an agent with no chat open waits while it starts its servers (Claude: up to 5 s).
  const [checking, setChecking] = useState(false);
  const [actions, setActions] = useState<Record<string, ActionState>>({});
  const [revision, setRevision] = useState(0);
  // A settings refresh often returns the same entries. Ask the agent again only if the offered tools may have changed.
  const entries = JSON.stringify(servers.map(({ name, connected }) => [name, connected]));
  useEffect(() => {
    let current = true;
    if (entries === '[]') return;
    setChecking(true);
    const load = async () => {
      try {
        const found = await api().invoke('settings.mcpSources', { workspaceId });
        if (!current) return;
        setAgent(found?.agent ?? null);
        setChoices(found?.choices ?? []);
        setNotice(found && found.choices === null ? `Could not check ${found.agent}’s own MCP servers.` : '');
      } catch (err) {
        if (!current) return;
        setChoices([]);
        setNotice(err instanceof Error ? err.message : String(err));
      } finally {
        if (current) setChecking(false);
      }
    };
    void load();
    return () => { current = false; };
  }, [workspaceId, entries, revision]);

  const run = async (name: string, source?: McpEntrySource) => {
    setActions((prev) => ({ ...prev, [name]: { busy: source ? 'save' : 'test' } }));
    try {
      if (source) {
        await api().invoke('settings.mcpSetSource', { workspaceId, name, source });
        setChoices((prev) => prev.map((item) => item.name === name ? { ...item, source } : item));
        setRevision((prev) => prev + 1);
        setActions((prev) => ({ ...prev, [name]: {} }));
      } else {
        const result = await api().invoke('settings.mcpTestServer', { workspaceId, name });
        setActions((prev) => ({ ...prev, [name]: { result } }));
      }
    } catch (err) {
      setActions((prev) => ({ ...prev, [name]: { error: err instanceof Error ? err.message : String(err) } }));
    }
  };
  return { agent, choices, checking, actions, notice, run };
}
