/**
 * "Add MCP server": two ways to the same result. Paste config adds the
 * servers in a pasted JSON block or URL straight away; Describe hands a
 * description or docs link to the agent, which sets the server up.
 */

import { useState } from 'react';
import { useActiveAsk, useQuestionPrompt } from '@moxxy/client-core';
import { Button, Icon, Modal, ModalFooter, TextArea } from '@moxxy/desktop-ui';
import { AskSheet } from '@/chat/AskSheet';
import { QuestionSheet } from '@/chat/QuestionSheet';
import { useMcpGenerate } from './useMcpGenerate';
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
    return <DescribeMcpModal key={workspaceId} header={header} workspaceId={workspaceId} onRefresh={onRefresh} onClose={onClose} />;
  }
  return <PasteMcpModal header={header} workspaceId={workspaceId} onRefresh={onRefresh} onClose={onClose} />;
}

const PROGRESS_TEXT = {
  preparing: 'Preparing the server setup…',
  testing: 'Testing the connection…',
  adding: 'Adding the server…',
};

function DescribeMcpModal({ header, workspaceId, onRefresh, onClose }: { readonly header: React.ReactNode; readonly workspaceId?: string; readonly onRefresh: () => Promise<void>; readonly onClose: () => void }): JSX.Element {
  const task = useMcpGenerate(workspaceId, onRefresh);
  const driverId = task.taskId ? `mcp-setup-${task.taskId}` : null;
  const ask = useActiveAsk(driverId);
  const question = useQuestionPrompt(driverId, task.question);
  const running = task.taskId !== null;
  const done = task.results.length > 0;
  return (
    <Modal title="Add MCP server" onClose={onClose} width={760}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <fieldset disabled={running} style={{ margin: 0, padding: 0, border: 0 }}>{header}</fieldset>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span style={{ fontSize: 'var(--type-row)', fontWeight: 600, color: 'var(--color-text-muted)' }}>Describe the server</span>
          <TextArea
            tone="soft"
            value={task.description}
            onChange={(event) => task.setDescription(event.target.value)}
            placeholder="Describe the MCP server or paste a link to its documentation."
            disabled={running || done}
            style={{ minHeight: 110, padding: '12px 14px', fontSize: 'var(--type-ui)', lineHeight: 1.6 }}
          />
        </label>
        <span style={{ fontSize: 'var(--type-meta)', color: 'var(--color-text-dim)' }}>
          {workspaceId
            ? 'Moxxy tests the connection before saving the server. Any secrets you share go to the vault.'
            : 'Open a workspace before adding a server.'}
        </span>
        {running && (
          <p role="status" style={{ margin: 0, fontSize: 'var(--type-row)', color: 'var(--color-text-muted)' }}>
            {ask ? 'Waiting for your approval…' : task.question ? 'Waiting for your answer…' : PROGRESS_TEXT[task.step]}
          </p>
        )}
        {ask && <AskSheet ask={ask} />}
        {!ask && task.question && <QuestionSheet key={task.question.questionId} question={question} />}
        {done && <AddResults results={task.results} />}
        {task.error && (
          <p role="alert" style={{ margin: 0, fontSize: 'var(--type-row)', color: 'var(--color-red)' }}>
            {task.error}
          </p>
        )}
        <ModalFooter>
          {!done && <Button variant="secondary" onClick={onClose}>{running ? 'Stop setup' : 'Cancel'}</Button>}
          <Button variant="cta" disabled={!done && !task.canGenerate} onClick={done ? onClose : () => void task.generate()}>
            <Icon name={done ? 'check' : 'spark'} size={14} />
            {done ? 'Done' : running ? 'Generating…' : task.error ? 'Try again' : 'Generate'}
          </Button>
        </ModalFooter>
      </div>
    </Modal>
  );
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

function AddResults({ results }: { readonly results: readonly (McpAddResult & { readonly needsReconnect?: boolean })[] }): JSX.Element {
  return (
    <ul role="status" style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 6 }}>
      {results.map((result) => (
        <li key={result.name} style={{ display: 'flex', gap: 8, alignItems: 'baseline', fontSize: 'var(--type-row)' }}>
          <Icon name={result.ok ? 'check' : 'x'} size={13} style={{ color: result.ok ? 'var(--color-green)' : 'var(--color-red)', flexShrink: 0 }} />
          <span>
            <strong>{result.name}</strong>
            {result.ok ? ` added · ${result.toolCount} ${result.toolCount === 1 ? 'tool' : 'tools'}` : ` not added: ${result.error}`}
            {result.needsReconnect && ' · Reconnect to use its tools in this chat.'}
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
