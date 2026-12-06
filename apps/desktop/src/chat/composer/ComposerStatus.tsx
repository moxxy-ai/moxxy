import { Icon } from '@moxxy/desktop-ui';
import { DEFAULT_MODE } from '../modes/mode-meta';
import { ModeChip } from '../modes/ModeChip';

/**
 * What the next turn will do, said only when it is not the default: a mode
 * other than the default one, tool calls running unreviewed, a goal waiting
 * for its objective, or a folder of the chat's own instead of the workspace
 * folder. Nothing is drawn for an ordinary turn.
 */
export function ComposerStatus({
  mode,
  modeBusy,
  onLeaveMode,
  autoApprove,
  goalArmed,
  onStandDownGoal,
  folder = null,
  onLeaveFolder,
}: {
  /** The session's active mode, or null while it is not known. */
  readonly mode: string | null;
  readonly modeBusy: boolean;
  readonly onLeaveMode?: () => void;
  readonly autoApprove: boolean;
  readonly goalArmed: boolean;
  readonly onStandDownGoal: () => void;
  /** The chat's own folder, or null while it works in the workspace folder. */
  readonly folder?: string | null;
  readonly onLeaveFolder?: () => void;
}): JSX.Element | null {
  const inMode = mode !== null && mode !== DEFAULT_MODE;
  if (!inMode && !autoApprove && !goalArmed && folder === null) return null;
  return (
    <div className="cmdbar__status">
      {inMode && <ModeChip mode={mode} busy={modeBusy} onLeave={onLeaveMode} />}
      {folder !== null && (
        <button
          type="button"
          className="status-chip"
          data-testid="composer-chat-folder"
          title={`This chat works in ${folder}. Click to work in the workspace folder again.`}
          onClick={onLeaveFolder}
        >
          <Icon name="folder" size={10} /> {folderName(folder)} <Icon name="x" size={10} />
        </button>
      )}
      {autoApprove && (
        <span className="status-chip" data-tone="warn" data-testid="composer-auto-approve">
          Auto-approve on
        </span>
      )}
      {goalArmed && (
        <button
          type="button"
          className="status-chip"
          data-tone="accent"
          data-testid="composer-goal-armed"
          title="Stand down (Esc)"
          onClick={onStandDownGoal}
        >
          Goal <Icon name="x" size={10} />
        </button>
      )}
    </div>
  );
}

/** The last part of a path, which names the folder in a short chip. */
function folderName(folder: string): string {
  const parts = folder.split(/[\\/]/).filter(Boolean);
  return parts.at(-1) ?? folder;
}
