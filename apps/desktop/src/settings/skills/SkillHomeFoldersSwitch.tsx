/**
 * The Skills switch for the home Claude Code and Codex skill folders. Shows
 * the choice and reports a click; `useSkillHomeFolders` owns the saving.
 */

import { Switch } from '../settings-primitives';

export function SkillHomeFoldersSwitch({
  enabled,
  busy,
  disabled,
  error,
  onChange,
}: {
  readonly enabled: boolean;
  readonly busy: boolean;
  readonly disabled: boolean;
  readonly error: string | null;
  readonly onChange: (enabled: boolean) => void;
}): JSX.Element {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 14,
        padding: '13px 16px',
        background: 'var(--color-card-bg)',
        border: '1px solid var(--color-card-border)',
        borderRadius: 'var(--radius-card)',
      }}
    >
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 'var(--type-ui)', fontWeight: 600 }}>Skills from Claude Code and Codex</div>
        <div style={{ fontSize: 'var(--type-meta)', color: 'var(--color-text-muted)' }}>
          Also load the skills in ~/.claude/skills and ~/.agents/skills. Each one is listed in every message, so it
          is off by default. Open chats restart to pick up the change and keep their conversation.
        </div>
        {error && (
          <div role="alert" style={{ marginTop: 4, fontSize: 'var(--type-meta)', color: 'var(--color-red-text)' }}>
            {error}
          </div>
        )}
      </div>
      <Switch
        on={enabled}
        busy={busy}
        disabled={disabled || busy}
        onClick={() => onChange(!enabled)}
        label="Load skills from ~/.claude/skills and ~/.agents/skills"
      />
    </div>
  );
}
