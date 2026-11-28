/**
 * MCP servers tab — Model Context Protocol servers the runner knows about.
 * Each Row's Switch reflects the LIVE attach state (`connected`), not the
 * persisted `enabled` flag, so toggling on enables+attaches and off detaches.
 * "Add server" opens the shared agent-task modal: the user describes the
 * server, moxxy tests + registers it in a hidden background turn.
 */

import { useActiveWorkspaceId } from '@moxxy/client-core';
import { McpSourceControls } from './McpSourceControls';
import { useMcpSources } from './useMcpSources';
import { useState } from 'react';
import { Button, Icon } from '@moxxy/desktop-ui';
import { Section, CardList, Row, Tile, Switch, EmptyState } from './settings-primitives';
import { AgentTaskModal } from './shared/AgentTaskModal';
import { MCP_PROMPT_TEMPLATE } from './mcp-prompt';

interface McpTabProps {
  readonly query?: string;
  readonly servers: ReadonlyArray<{ name: string; enabled: boolean; connected: boolean }>;
  readonly onToggle: (name: string, enabled: boolean) => Promise<void>;
  readonly onRefresh: () => Promise<void>;
  readonly search?: React.ReactNode;
}

export function McpTab(props: McpTabProps): JSX.Element {
  const workspaceId = useActiveWorkspaceId();
  return <WorkspaceMcpTab key={workspaceId} {...props} workspaceId={workspaceId ?? undefined} />;
}

function WorkspaceMcpTab({ servers, query = '', workspaceId, onToggle, onRefresh, search }: McpTabProps & { workspaceId?: string }): JSX.Element {
  const sources = useMcpSources(servers, workspaceId);
  const visible = servers.filter((server) => server.name.toLowerCase().includes(query.trim().toLowerCase()));
  const [adding, setAdding] = useState(false);
  // Per-row in-flight set: attach/detach is fire-and-forget against the runner.
  // Disable the row's Switch until it settles so a slow toggle can't be
  // re-clicked into conflicting enable/disable calls.
  const [toggling, setToggling] = useState<ReadonlySet<string>>(() => new Set());
  const toggleServer = (name: string, enabled: boolean): void => {
    if (toggling.has(name)) return;
    setToggling((cur) => new Set(cur).add(name));
    void onToggle(name, enabled).finally(() => {
      setToggling((cur) => {
        const next = new Set(cur);
        next.delete(name);
        return next;
      });
    });
  };
  return (
    <Section
      title="MCP servers"
      count={visible.length}
      description="Model Context Protocol servers. Toggle one on to attach its tools to the agent."
      search={search}
      actions={
        <Button variant="cta" onClick={() => setAdding(true)} style={{ gap: 7 }}>
          <Icon name="plus" size={14} />
          Add server
        </Button>
      }
    >
      {servers.length > 0 && sources.notice && <div role="status">{sources.notice}</div>}
      {visible.length === 0 ? (
        <EmptyState icon="plug" text={servers.length ? "No matching MCP servers." : "No MCP servers configured."} />
      ) : (
        <CardList>
          {visible.map((srv) => (
            <Row
              key={srv.name}
              testId={`mcp-row-${srv.name}`}
              tile={
                <Tile bg="var(--color-primary-soft)" fg="var(--color-primary-strong)">
                  <Icon name="plug" size={18} />
                </Tile>
              }
              title={srv.name}
              subtitle={
                srv.connected
                  ? 'Connected · tools attached'
                  : srv.enabled
                    ? 'Enabled · not attached'
                    : 'Detached'
              }
              below={
                <McpSourceControls agent={sources.agent ?? 'The agent'} name={srv.name} choice={sources.choices.find((item) => item.name === srv.name)} checking={sources.checking}
                  {...sources.actions[srv.name]}
                  onSelect={(source) => void sources.run(srv.name, source)} onTest={() => void sources.run(srv.name)} />
              }
              trailing={
                // The toggle reflects the LIVE attach state, not the persisted
                // `enabled` flag: detach only clears `connected`, so a switch
                // bound to `enabled` would stay on after disabling. On →
                // enableAndAttach, off → detach.
                <Switch
                  on={srv.connected}
                  label={`${srv.connected ? 'Disable' : 'Enable'} ${srv.name}`}
                  disabled={toggling.has(srv.name)}
                  busy={toggling.has(srv.name)}
                  onClick={() => toggleServer(srv.name, !srv.connected)}
                />
              }
            />
          ))}
        </CardList>
      )}
      {adding && (
        <AgentTaskModal
          title="Add MCP server"
          label="Describe the server"
          placeholder="e.g. The official GitHub MCP server from npm, using my GITHUB_TOKEN for auth."
          hint="Moxxy sets it up in the background — it tests connectivity, keeps any secret in the vault, then registers the server."
          buildPrompt={MCP_PROMPT_TEMPLATE}
          onComplete={onRefresh}
          doneLabel="Done"
          onClose={() => setAdding(false)}
        />
      )}
    </Section>
  );
}
