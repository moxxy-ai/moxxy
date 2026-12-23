import { useState, type ReactNode } from 'react';
import type { LiveTurnActivity, WorkNode } from '@moxxy/client-core';
import type { ConnectionPhase } from '@moxxy/desktop-ipc-contract';
import { ActivityCount } from './SkillGroupView';
import { StreamingReasoning } from './blocks/StreamingReasoning';
import { ActivityRow, ExpandedWorkDetails } from './ActivityRow';
import { AssistantMessageEntry } from './blocks/EventBlockView';
import { WorkingMark } from './WorkingMark';
import { useWorkGroup } from './useWorkGroup';

function WorkCaption({ label }: { readonly label: string }): JSX.Element {
  const [caption, setCaption] = useState({ current: label, previous: '' });
  if (caption.current !== label) setCaption({ current: label, previous: caption.current });
  return (
    <span className="work-caption">
      {caption.previous && <span key={'previous:' + label} className="work-caption__previous" aria-hidden="true">{caption.previous}</span>}
      <span role="status"><span key={label} className={caption.previous ? 'work-caption__next' : undefined}>{label}</span></span>
    </span>
  );
}

function LiveMeta({
  text,
  title,
  silent,
  disconnected,
}: {
  readonly text: string;
  readonly title?: string;
  readonly silent: boolean;
  readonly disconnected: boolean;
}): JSX.Element {
  return (
    <span
      className="work-group__live-meta"
      data-silent={silent ? 'true' : undefined}
      data-disconnected={disconnected ? 'true' : undefined}
      title={title}
    >
      {text}
    </span>
  );
}

/**
 * What the agent did during a turn and before its final answer, folded into one row
 * ("Worked for 4m 12s"). Opened, it shows the counts and each step as the
 * conversation drew it; `children` are those steps.
 */
export function WorkGroupView({
  group,
  children,
  compact,
  streamingReasoning,
  liveText,
  writing = false,
  wordsPaused = false,
  liveActivity = null,
  waitingForApproval = false,
  connectionPhase,
}: {
  readonly group: WorkNode;
  readonly children: (visibleComment: WorkNode['comment']) => ReactNode;
  readonly compact?: ReactNode;
  readonly streamingReasoning?: string;
  readonly liveText?: string;
  readonly writing?: boolean;
  /** The words streaming now stopped coming, though the turn still runs. */
  readonly wordsPaused?: boolean;
  readonly liveActivity?: LiveTurnActivity | null;
  readonly waitingForApproval?: boolean;
  readonly connectionPhase?: ConnectionPhase['phase'];
}): JSX.Element {
  const visibleComment = writing || liveText ? undefined : group.comment;
  const detailCount = group.steps - (visibleComment ? 1 : 0);
  const { label, liveMeta, liveMetaTitle, silent, disconnected, steps, failed, open, toggle } = useWorkGroup(
    group,
    Boolean(streamingReasoning),
    writing || Boolean(liveText),
    detailCount,
    { liveActivity, waitingForApproval, connectionPhase, wordsPaused },
  );
  const previousCommentId = liveText ? group.comment?.id : group.previousCommentId;
  if (!open && compact) return <>{compact}</>;
  const liveMetaNode = liveMeta
    ? <LiveMeta text={liveMeta} title={liveMetaTitle} silent={silent} disconnected={disconnected} />
    : undefined;
  return (
    <>
      {(liveText || visibleComment || (group.awaitingFirstWords && !writing)) && (
        <AssistantMessageEntry
          key={liveText || visibleComment ? previousCommentId ?? 'first' : 'intro'}
          commentary streaming={Boolean(liveText)}
          text={liveText || visibleComment?.content || 'I’m working on your request.'}
          event={visibleComment}
        />
      )}
      <div
        className="activity-block work-group"
        data-testid="block-work-group"
        data-updating-comment={group.active && previousCommentId ? true : undefined}
        data-open={open ? 'true' : 'false'}
      >
        <ActivityRow
          leading={group.active && <WorkingMark />}
          label={group.active ? <WorkCaption label={label} /> : label}
          meta={liveMetaNode}
          active={group.active}
          detailMeta={<>{liveMetaNode}<ActivityCount total={0} failed={failed} />{detailCount > 0 && <span>{steps}</span>}</>}
          open={open}
          onToggle={toggle}
        />
        {open && (
          <ExpandedWorkDetails.Provider value>
            <div className="work-group__steps">{children(visibleComment)}{streamingReasoning && <StreamingReasoning text={streamingReasoning} />}</div>
          </ExpandedWorkDetails.Provider>
        )}
      </div>
    </>
  );
}
