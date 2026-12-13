/**
 * What a shared work's card says, worked out from the work the host keeps (or,
 * when the host does not know it, from the plan as the leading chat sent it).
 */
import {
  assignmentModeOf,
  workProgress,
  type AssignmentMode,
  type SharedWork,
  type SharedWorkStatus,
  type WorkChat,
  type WorkStep,
} from '@moxxy/desktop-ipc-contract';
import type { SharedWorkDisplay } from '@moxxy/sdk/tool-display';

export type WorkTone = 'live' | 'warn' | 'done' | 'dim';

export interface WorkCardStep {
  readonly id: string;
  readonly number: number;
  readonly title: string;
  readonly why: string;
  readonly chatId: string;
  readonly chatName: string;
  readonly statusText: string;
  readonly tone: WorkTone;
  readonly result?: { readonly text: string; readonly chatId: string; readonly chatName: string };
  /** Not started yet (or failed, or stopped): the person may reword it or give it to another chat. */
  readonly open: boolean;
}

export interface WorkCardView {
  readonly workId: string;
  readonly title: string;
  readonly lead: WorkChat | null;
  /** False when only the plan is known, not the work's state. */
  readonly live: boolean;
  readonly statusText: string;
  readonly tone: WorkTone;
  readonly modeText: string;
  readonly progressText: string;
  readonly steps: ReadonlyArray<WorkCardStep>;
  readonly contexts: SharedWork['contexts'];
  readonly canRetry: boolean;
  readonly canStop: boolean;
}

const WORK_STATUS: Record<SharedWorkStatus, { readonly text: string; readonly tone: WorkTone }> = {
  running: { text: 'Running', tone: 'live' },
  'needs-you': { text: 'Needs you', tone: 'warn' },
  done: { text: 'Done', tone: 'done' },
  stopped: { text: 'Stopped', tone: 'dim' },
};

const MODE_TEXT: Record<AssignmentMode, string> = {
  manual: 'Assigned by you',
  mixed: 'Assigned by you and Moxxy',
  auto: 'Assigned by Moxxy',
};

export function workCardView(work: SharedWork | null, display: SharedWorkDisplay): WorkCardView {
  if (!work) return planView(display);
  const { done, total } = workProgress(work);
  const finished = work.status === 'done';
  return {
    workId: work.id,
    title: work.title,
    lead: work.lead,
    live: true,
    statusText: WORK_STATUS[work.status].text,
    tone: WORK_STATUS[work.status].tone,
    modeText: MODE_TEXT[assignmentModeOf(work)],
    progressText: `${done} of ${total} done`,
    steps: work.steps.map((step, index) => stepView(work, step, index)),
    contexts: work.contexts,
    canRetry: work.status === 'needs-you' || work.status === 'stopped',
    canStop: !finished && work.status !== 'stopped',
  };
}

function stepView(work: SharedWork, step: WorkStep, index: number): WorkCardStep {
  const { text, tone } = stepStatus(work, step);
  return {
    id: step.id,
    number: index + 1,
    title: work.decision?.phase === 'voting' ? 'Review proposal' :
      work.decision?.phase === 'proposal' ? 'Draft proposal' : step.title,
    why: step.why,
    chatId: step.assignee.chatId,
    chatName: step.assignee.chatName,
    statusText: text,
    tone,
    ...(step.result
      ? { result: { text: step.result.text, chatId: step.result.chatId, chatName: step.result.chatName } }
      : {}),
    open: (!work.decision || work.decision.phase === 'positions') && work.status !== 'done' && (step.status === 'waiting' || step.status === 'failed' || step.status === 'stopped'),
  };
}

function stepStatus(work: SharedWork, step: WorkStep): { text: string; tone: WorkTone } {
  switch (step.status) {
    case 'done':
      return { text: 'Done', tone: 'done' };
    case 'working':
      return { text: step.note ?? 'Working…', tone: 'live' };
    case 'failed':
      return { text: `Failed: ${step.note ?? 'no answer'}`, tone: 'warn' };
    case 'stopped':
      return { text: step.note ? `Stopped: ${step.note}` : 'Stopped', tone: 'warn' };
    case 'waiting': {
      const pending = step.after
        .map((id) => work.steps.findIndex((s) => s.id === id))
        .filter((i) => i >= 0 && work.steps[i]?.status !== 'done')
        .map((i) => i + 1);
      if (pending.length === 0) return { text: 'To do', tone: 'dim' };
      const which = pending.length === 1 ? `step ${pending[0]}` : `steps ${pending.join(', ')}`;
      return { text: `Waits for ${which}`, tone: 'dim' };
    }
  }
}

function planView(display: SharedWorkDisplay): WorkCardView {
  return {
    workId: display.workId,
    title: display.title,
    lead: null,
    live: false,
    statusText: '',
    tone: 'dim',
    modeText: '',
    progressText: `${display.steps.length} steps`,
    steps: display.steps.map((step, index) => ({
      id: `${index}`,
      number: index + 1,
      title: step.title,
      why: '',
      chatId: step.chatId,
      chatName: step.chatName,
      statusText: '',
      tone: 'dim',
      open: false,
    })),
    contexts: [],
    canRetry: false,
    canStop: false,
  };
}
