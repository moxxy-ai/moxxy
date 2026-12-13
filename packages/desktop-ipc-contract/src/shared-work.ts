/**
 * Shared work: one chat of a workspace leads a task and the other chats do
 * its steps. The host keeps each work (who does which step, what came back)
 * and the window draws it as a card and in the workspace's Shared work view.
 */

/** How the work as a whole stands. */
export type SharedWorkStatus = 'running' | 'needs-you' | 'done' | 'stopped';

/**
 * One step: `waiting` until the steps before it are done and it is sent,
 * `working` while its chat works on it, then `done`, `failed` (no usable
 * answer) or `stopped` (the person stopped it, or Moxxy closed meanwhile).
 */
export type WorkStepStatus = 'waiting' | 'working' | 'done' | 'failed' | 'stopped';

/** Who chose the chat of a step: the person, the leading chat, or Moxxy by itself. */
export type AssignedBy = 'person' | 'lead' | 'auto';

/** How the steps were given out: by the person, by Moxxy, or both. */
export type AssignmentMode = 'manual' | 'mixed' | 'auto';

export interface WorkChat {
  readonly chatId: string;
  readonly chatName: string;
}

export interface WorkAssignee extends WorkChat {
  readonly by: AssignedBy;
}

/** One sending of a step to its chat. A retry is a new attempt with a new id. */
export interface WorkAttempt {
  readonly id: string;
  readonly chatId: string;
  readonly startedAt: number;
  readonly endedAt?: number;
  readonly outcome?: 'answered' | 'failed' | 'stopped' | 'interrupted';
}

/** What a step's chat gave back, and which attempt gave it. */
export interface WorkResult extends WorkChat {
  readonly turnId?: string;
  readonly text: string;
  readonly attemptId: string;
}

export interface WorkStep {
  readonly id: string;
  readonly title: string;
  /** Why this chat does this step, as the leading chat put it. */
  readonly why: string;
  readonly assignee: WorkAssignee;
  /** Ids of the steps whose results this step needs first. */
  readonly after: ReadonlyArray<string>;
  readonly status: WorkStepStatus;
  readonly attempts: ReadonlyArray<WorkAttempt>;
  readonly result?: WorkResult;
  /** Why the step failed or stopped, in a few words. */
  readonly note?: string;
}

/** Material the person gave the work: a part of another chat, quoted. */
export interface WorkContext extends WorkChat {
  readonly turnId?: string;
  readonly text: string;
}

export interface DecisionVote extends WorkChat {
  readonly choice: 'accept' | 'object' | 'no-data';
  readonly reason: string;
}

export interface DecisionRound {
  readonly version: number;
  readonly proposal: string;
  readonly votes: readonly DecisionVote[];
  readonly reviews: readonly WorkStep[];
  readonly agreed: boolean;
}

export interface WorkDecision {
  readonly phase: 'positions' | 'proposal' | 'voting' | 'complete';
  readonly positions?: readonly WorkStep[];
  readonly draft?: WorkStep;
  readonly rounds: readonly DecisionRound[];
  readonly executionId?: string;
}

export const MAX_DECISION_ROUNDS = 3;

export interface SharedWork {
  readonly decision?: WorkDecision;
  readonly id: string;
  /** The workspace the work belongs to. */
  readonly deskId: string;
  /** The chat that leads the work and gets the results. */
  readonly lead: WorkChat;
  readonly title: string;
  readonly status: SharedWorkStatus;
  readonly steps: ReadonlyArray<WorkStep>;
  readonly contexts: ReadonlyArray<WorkContext>;
  /** True once the results went back to the leading chat. */
  readonly reported: boolean;
  readonly reporting?: string;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export function interruptedAttempts(work: SharedWork): string[] {
  if (work.decision) return [];
  return work.steps.flatMap((step) => {
    const last = step.attempts.at(-1);
    return step.status === 'stopped' && last?.outcome === 'interrupted' ? [last.id] : [];
  });
}

export function assignmentModeOf(work: Pick<SharedWork, 'steps'>): AssignmentMode {
  const byPerson = work.steps.filter((s) => s.assignee.by === 'person').length;
  if (byPerson === 0) return 'auto';
  return byPerson === work.steps.length ? 'manual' : 'mixed';
}

export function workProgress(work: Pick<SharedWork, 'steps'>): { done: number; total: number } {
  return { done: work.steps.filter((s) => s.status === 'done').length, total: work.steps.length };
}
