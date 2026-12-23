import { useEffect, useMemo, useState } from 'react';
import type { WorkNode } from '@moxxy/client-core';
import { formatElapsed, formatLiveWorkMeta, workProgress, type WorkProgressOptions } from './work-progress';
import { useActivityDisclosure } from './SkillGroupView';

const LIVE_CLOCK_TICK_MS = 1_000;

/** Ticks once per second only while a live work row has an active clock to show. */
function useLiveClock(enabled: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return undefined;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), LIVE_CLOCK_TICK_MS);
    return () => window.clearInterval(id);
  }, [enabled]);
  return now;
}

/** The header of a turn's folded work: how long it took, and in how many steps. */
export function workGroupLabel(group: WorkNode, count = group.steps): { readonly label: string; readonly steps: string } {
  const time = group.startedAtMs !== null && group.endedAtMs !== null ? formatElapsed(group.endedAtMs - group.startedAtMs) : null;
  return {
    label: time ? `Worked for ${time}` : 'Worked',
    steps: count === 1 ? '1 step' : `${count} steps`,
  };
}

/** A turn's folded work: closed until the person opens it. */
export function useWorkGroup(
  group: WorkNode,
  thinking: boolean,
  writing: boolean,
  count = group.steps,
  liveOpts: WorkProgressOptions = {},
): {
  readonly label: string;
  readonly liveMeta: string | null;
  readonly liveMetaTitle?: string;
  readonly silent: boolean;
  readonly disconnected: boolean;
  readonly steps: string;
  readonly failed: number;
  readonly open: boolean;
  readonly toggle: () => void;
} {
  const [open, toggle] = useActivityDisclosure();
  const { liveActivity, waitingForApproval = false, connectionPhase, wordsPaused = false } = liveOpts;
  const hasLiveClock = Boolean(group.active && liveActivity);
  const nowMs = useLiveClock(hasLiveClock);
  const history = workGroupLabel(group, count);
  const progress = useMemo(
    () => workProgress(group, thinking, writing, { liveActivity, waitingForApproval, connectionPhase, wordsPaused }),
    [group, thinking, writing, liveActivity, waitingForApproval, connectionPhase, wordsPaused],
  );
  const meta = useMemo(() => {
    if (!group.active || !liveActivity) return { text: null, silent: false };
    return formatLiveWorkMeta({
      // The work's own start, as its final "Worked for": a window opened meanwhile knows only when it began to watch.
      startedAtMs: group.startedAtMs ?? liveActivity.startedAtMs,
      lastActivityAtMs: liveActivity.lastActivityAtMs,
      nowMs,
      secondaryPhase: progress.secondaryPhase,
      quietExpected: progress.quietExpected,
      disconnected: progress.disconnected,
    });
  }, [group.active, group.startedAtMs, liveActivity, nowMs, progress]);

  return {
    ...history,
    label: group.active ? progress.label : history.label,
    liveMeta: meta.text,
    ...(meta.title ? { liveMetaTitle: meta.title } : {}),
    silent: meta.silent,
    disconnected: progress.disconnected,
    failed: progress.failed,
    open,
    toggle,
  };
}
