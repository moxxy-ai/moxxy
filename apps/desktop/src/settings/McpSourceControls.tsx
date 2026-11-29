import { Button, Select, Skeleton } from '@moxxy/desktop-ui';
import type { McpEntrySource, McpEntryTest, McpSourceChoice } from '@moxxy/sdk';

interface Props {
  /** The chat's agent, as people know it ("Codex", "Claude Code"). */
  readonly agent: string;
  readonly name: string;
  readonly choice?: McpSourceChoice;
  /** The agent is still being asked; a placeholder holds the place of a source not known yet. */
  readonly checking?: boolean;
  readonly result?: McpEntryTest;
  readonly busy?: 'save' | 'test';
  readonly error?: string;
  readonly onSelect: (source: McpEntrySource) => void;
  readonly onTest: () => void;
}

export function McpSourceControls({ agent, name, choice, checking, result, busy, error, onSelect, onTest }: Props): JSX.Element {
  const entry = (source: McpEntrySource) => (source === 'agent' ? `${agent} entry` : 'Moxxy entry');
  return (
    <div style={{ display: 'grid', gap: 6, marginTop: 8, fontSize: 'var(--type-row)', color: 'var(--color-text-dim)' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
        {checking && !choice && (
          <span aria-label="Checking the source for new chats" aria-busy="true" style={{ display: 'inline-flex' }}>
            <Skeleton.Line width={260} style={{ height: 'var(--frame-row)', borderRadius: 'var(--radius-chip)' }} />
          </span>
        )}
        {choice?.selectable && (
          <label>
            Source for new chats{' '}
            <Select aria-label={`Source for new chats using ${name}`} tone="soft"
              value={choice.source} disabled={Boolean(busy)}
              onChange={(event) => onSelect(event.target.value === 'moxxy' ? 'moxxy' : 'agent')}>
              <option value="agent">{entry('agent')}</option>
              <option value="moxxy">{entry('moxxy')}</option>
            </Select>
          </label>
        )}
        <Button variant="secondary" size="sm" disabled={Boolean(busy)} onClick={onTest}>
          {busy === 'test' ? 'Testing…' : 'Test Moxxy entry'}
        </Button>
      </div>
      {choice?.ownBroken && <span>{agent}’s own {name} is not working, so chats use the Moxxy entry.</span>}
      {choice?.currentSource && !result && <span>This chat uses the {entry(choice.currentSource)}.</span>}
      {result && <span role="status">
        {result.ok
          ? `Moxxy entry responded with ${result.toolCount} ${result.toolCount === 1 ? 'tool' : 'tools'}.`
          : `Moxxy entry test failed. ${result.error}`}
        {choice?.currentSource === 'agent' ? ` This chat uses the ${entry('agent')}.`
          : choice?.source === 'agent' && !choice.currentSource ? ` New chats use the ${entry('agent')}.` : ''}
      </span>}
      {error && <span role="alert">{error}</span>}
    </div>
  );
}
