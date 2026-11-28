/**
 * "Add MCP server": two ways to the same result. Paste config adds the
 * servers in a pasted JSON block or URL straight away; Describe hands a
 * description or docs link to the agent, which sets the server up.
 */

import { useState } from 'react';
import { Button, Icon, Modal, ModalFooter, TextArea } from '@moxxy/desktop-ui';
import { AgentTaskModal } from './shared/AgentTaskModal';
import { MCP_PROMPT_TEMPLATE } from './mcp-prompt';
import { useMcpPasteAdd, type McpAddResult } from './useMcpPasteAdd';

type Mode = 'paste' | 'describe';
const MODES: ReadonlyArray<{ id: Mode; label: string }> = [
  { id: 'paste', label: 'Paste config' },
  { id: 'describe', label: 'Describe' },
];

const PASTE_PLACEHOLDER = `{
  "mcpServers": {
    "github": { "command": "npx", "args": ["-y", "@modelcontextprotocol/server-github"], "env": { "GITHUB_TOKEN": "…" } }
  }
}

or a server URL, such as https://mcp.deepwiki.com/mcp`;

export function McpAddModal({ workspaceId, onRefresh, onClose }: { readonly workspaceId?: string; readonly onRefresh: () => Promise<void>; readonly onClose: () => void }): JSX.Element {
  const [mode, setMode] = useState<Mode>('describe');
  const header = <ModeSwitch value={mode} onChange={setMode} />;
  if (mode === 'describe') {
    return (
      <AgentTaskModal
        title="Add MCP server"
        header={header}
        label="Describe the server"
        placeholder="e.g. The official GitHub MCP server from npm, using my GITHUB_TOKEN for auth. A link to its docs works too."
        hint="Moxxy sets it up in the background — it tests connectivity, keeps any secret in the vault, then registers the server."
        buildPrompt={MCP_PROMPT_TEMPLATE}
        onComplete={onRefresh}
        doneLabel="Done"
        onClose={onClose}
      />
    );
  }
  return <PasteMcpModal header={header} workspaceId={workspaceId} onRefresh={onRefresh} onClose={onClose} />;
}

function PasteMcpModal({ header, workspaceId, onRefresh, onClose }: { readonly header: React.ReactNode; readonly workspaceId?: string; readonly onRefresh: () => Promise<void>; readonly onClose: () => void }): JSX.Element {
  const paste = useMcpPasteAdd(workspaceId, onRefresh);
  return (
    <Modal title="Add MCP server" onClose={onClose} width={760}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <fieldset disabled={paste.adding} style={{ margin: 0, padding: 0, border: 0 }}>{header}</fieldset>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span style={{ fontSize: 'var(--type-row)', fontWeight: 600, color: 'var(--color-text-muted)' }}>Server config</span>
          <TextArea
            tone="soft"
            value={paste.text}
            onChange={(e) => paste.setText(e.target.value)}
            placeholder={PASTE_PLACEHOLDER}
            disabled={paste.adding}
            spellCheck={false}
            style={{ minHeight: 170, padding: '12px 14px', fontFamily: 'var(--font-mono)', fontSize: 'var(--type-row)', lineHeight: 1.5 }}
          />
        </label>
        <span style={{ fontSize: 'var(--type-meta)', color: 'var(--color-text-dim)' }}>
          {workspaceId
            ? 'Paste the JSON from the server’s docs or its URL. Moxxy tests each connection before saving it. Environment values and headers go to the vault.'
            : 'No active workspace — open one before adding a server.'}
        </span>
        {paste.results.length > 0 && <AddResults results={paste.results} />}
        {paste.error && (
          <p role="alert" style={{ margin: 0, fontSize: 'var(--type-row)', color: 'var(--color-red)' }}>
            {paste.error}
          </p>
        )}
        <ModalFooter>
          <Button variant="secondary" onClick={onClose}>
            {paste.allAdded ? 'Close' : 'Cancel'}
          </Button>
          {paste.allAdded ? (
            <Button variant="cta" onClick={onClose} style={{ padding: '8px 16px' }}>
              <Icon name="check" size={14} />
              Done
            </Button>
          ) : (
            <Button variant="cta" onClick={() => void paste.add()} disabled={!paste.canAdd} style={{ padding: '8px 16px', opacity: paste.canAdd ? 1 : 0.5 }}>
              <Icon name="plus" size={14} />
              {paste.adding ? 'Testing and adding…' : 'Add'}
            </Button>
          )}
        </ModalFooter>
      </div>
    </Modal>
  );
}

function AddResults({ results }: { readonly results: readonly McpAddResult[] }): JSX.Element {
  return (
    <ul role="status" style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 6 }}>
      {results.map((result) => (
        <li key={result.name} style={{ display: 'flex', gap: 8, alignItems: 'baseline', fontSize: 'var(--type-row)' }}>
          <Icon name={result.ok ? 'check' : 'x'} size={13} style={{ color: result.ok ? 'var(--color-green)' : 'var(--color-red)', flexShrink: 0 }} />
          <span>
            <strong>{result.name}</strong>
            {result.ok ? ` added · ${result.toolCount} ${result.toolCount === 1 ? 'tool' : 'tools'}` : ` not added: ${result.error}`}
          </span>
        </li>
      ))}
    </ul>
  );
}

function ModeSwitch({ value, onChange }: { readonly value: Mode; readonly onChange: (mode: Mode) => void }): JSX.Element {
  return (
    <div
      role="tablist"
      aria-label="How to add the server"
      style={{ display: 'inline-flex', alignSelf: 'flex-start', background: 'var(--color-sidebar-bg-hover)', border: '1px solid var(--color-card-border)', borderRadius: 'var(--radius-block)', padding: 2 }}
    >
      {MODES.map((mode) => (
        <button
          key={mode.id}
          type="button"
          role="tab"
          aria-selected={value === mode.id}
          onClick={() => onChange(mode.id)}
          style={{
            padding: '4px 12px',
            fontSize: 'var(--type-meta)',
            fontWeight: 700,
            borderRadius: 'var(--radius-block)',
            color: value === mode.id ? 'var(--color-text)' : 'var(--color-text-dim)',
            background: value === mode.id ? 'var(--color-surface)' : 'transparent',
            boxShadow: value === mode.id ? '0 1px 2px rgba(15,23,42,0.06)' : 'none',
          }}
        >
          {mode.label}
        </button>
      ))}
    </div>
  );
}
