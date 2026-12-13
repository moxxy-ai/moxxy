/**
 * The rules of shared work, with no I/O: how the leading chat's plan becomes
 * steps with chats, which steps can go out now, how an answer settles a step,
 * and what Stop, a retry and a restart do. The coordinator applies them and
 * keeps the result; every function returns a new work and never edits one.
 */
import type {
  SharedWork,
  SharedWorkStatus,
  WorkAssignee,
  WorkChat,
  WorkContext,
  WorkStep,
} from '@moxxy/desktop-ipc-contract';
import type { MentionedChat } from '@moxxy/sdk';
import { resolveChat, type ChatEntry } from '../chat-messaging/chat-messenger.js';

/** The plan as the leading chat's `share_work` call gives it. */
export interface PlanInput {
  readonly title: string;
  readonly steps: ReadonlyArray<{
    readonly title: string;
    readonly why?: string;
    /** The chat that does the step (id or exact name); none lets Moxxy pick. */
    readonly chat?: string;
    /** The person named this chat for this step. */
    readonly chosenByPerson?: boolean;
    /** Numbers (from 1) of earlier steps whose results this step needs. */
    readonly after?: ReadonlyArray<number>;
  }>;
}

export interface PlanContext {
  readonly deskId: string;
  readonly lead: WorkChat;
  /** Every chat of the workspace now. */
  readonly chats: ReadonlyArray<ChatEntry>;
  /** The chats the person pointed to in the message the lead works on. */
  readonly mentioned: ReadonlyArray<MentionedChat>;
  readonly contexts: ReadonlyArray<WorkContext>;
  readonly now: number;
  readonly newId: () => string;
}

export type Planned = { readonly work: SharedWork } | { readonly refusal: string };
export type Changed = { readonly work: SharedWork } | { readonly refusal: string };

/** How a step's turn ended, as its chat's queue tells it. */
export interface StepOutcome {
  readonly turnId?: string;
  readonly answer: string | null;
  readonly error: string | null;
  readonly unread?: boolean;
}

export function planWork(input: PlanInput, ctx: PlanContext): Planned {
  const ids = input.steps.map(() => ctx.newId());
  const mentioned = new Set(ctx.mentioned.map((c) => c.sessionId));
  const chosen: Array<WorkAssignee | null> = [];
  for (const [index, step] of input.steps.entries()) {
    const late = (step.after ?? []).find((n) => !Number.isInteger(n) || n < 1 || n > index);
    if (late !== undefined) {
      return { refusal: `Step ${index + 1} can only wait for steps before it, not for step ${late}. Nothing started.` };
    }
    if (!step.chat) {
      chosen.push(null);
      continue;
    }
    const resolved = resolveChat(ctx.chats, ctx.lead.chatId, step.chat);
    if ('refusal' in resolved) return { refusal: `Step ${index + 1}: ${resolved.refusal}` };
    const { id, name } = resolved.chat;
    chosen.push({ chatId: id, chatName: name, by: step.chosenByPerson && mentioned.has(id) ? 'person' : 'lead' });
  }

  const assignees = autoAssign(chosen, participants(chosen, ctx));
  if (!assignees) {
    return {
      refusal:
        'No chat takes part in this work yet, so Moxxy cannot pick who does the steps without a chat. ' +
        'Name a chat for each step, or ask the person to point to chats with # in their message.',
    };
  }
  const steps: WorkStep[] = input.steps.map((step, index) => ({
    id: ids[index] as string,
    title: step.title.trim(),
    why: step.why?.trim() ?? '',
    assignee: assignees[index] as WorkAssignee,
    after: (step.after ?? []).map((n) => ids[n - 1] as string),
    status: 'waiting',
    attempts: [],
  }));
  return {
    work: {
      id: ctx.newId(),
      deskId: ctx.deskId,
      lead: ctx.lead,
      title: input.title.trim(),
      status: 'running',
      steps,
      contexts: ctx.contexts,
      reported: false,
      createdAt: ctx.now,
      updatedAt: ctx.now,
    },
  };
}

/** The chats taking part: the ones the person pointed to, then the ones the plan names. */
function participants(chosen: ReadonlyArray<WorkAssignee | null>, ctx: PlanContext): WorkChat[] {
  const out = new Map<string, WorkChat>();
  for (const m of ctx.mentioned) {
    const chat = ctx.chats.find((c) => c.id === m.sessionId);
    if (chat && chat.id !== ctx.lead.chatId) out.set(chat.id, { chatId: chat.id, chatName: chat.name });
  }
  for (const a of chosen) if (a && !out.has(a.chatId)) out.set(a.chatId, { chatId: a.chatId, chatName: a.chatName });
  return [...out.values()];
}

/** Give each step without a chat to the taking-part chat with the fewest steps so far. */
function autoAssign(
  chosen: ReadonlyArray<WorkAssignee | null>,
  pool: ReadonlyArray<WorkChat>,
): ReadonlyArray<WorkAssignee> | null {
  if (chosen.every((a) => a !== null)) return chosen as ReadonlyArray<WorkAssignee>;
  if (pool.length === 0) return null;
  const load = new Map(pool.map((c) => [c.chatId, 0]));
  for (const a of chosen) if (a) load.set(a.chatId, (load.get(a.chatId) ?? 0) + 1);
  return chosen.map((a) => {
    if (a) return a;
    const pick = pool.reduce((best, c) => ((load.get(c.chatId) ?? 0) < (load.get(best.chatId) ?? 0) ? c : best));
    load.set(pick.chatId, (load.get(pick.chatId) ?? 0) + 1);
    return { ...pick, by: 'auto' as const };
  });
}

/** Steps that can go out now: waiting, with every step they need done. */
export function readySteps(work: SharedWork): ReadonlyArray<WorkStep> {
  if (work.status !== 'running') return [];
  const done = new Set(work.steps.filter((s) => s.status === 'done').map((s) => s.id));
  return work.steps.filter((s) => s.status === 'waiting' && s.after.every((id) => done.has(id)));
}

export function startAttempt(work: SharedWork, stepId: string, attemptId: string, chatId: string, now: number): SharedWork {
  return withSteps(work, now, (s) =>
    s.id === stepId
      ? { ...s, status: 'working', note: undefined, attempts: [...s.attempts, { id: attemptId, chatId, startedAt: now }] }
      : s,
  );
}

/** A step's turn ended. Only the step's current attempt counts. */
export function settleStep(
  work: SharedWork,
  stepId: string,
  attemptId: string,
  outcome: StepOutcome,
  now: number,
): SharedWork {
  const step = work.steps.find((s) => s.id === stepId);
  if (!step || step.status !== 'working' || step.attempts.at(-1)?.id !== attemptId) return work;
  const answered = outcome.answer !== null && !outcome.unread && outcome.error === null;
  return withSteps(work, now, (s) => {
    if (s.id !== stepId) return s;
    const attempts = endLast(s, answered ? 'answered' : 'failed', now);
    if (answered) {
      return {
        ...s,
        status: 'done',
        attempts,
        result: {
          chatId: s.assignee.chatId,
          chatName: s.assignee.chatName,
          text: outcome.answer as string,
          ...(outcome.turnId ? { turnId: outcome.turnId } : {}),
          attemptId,
        },
      };
    }
    return { ...s, status: 'failed', attempts, note: failureNote(outcome) };
  });
}

function failureNote(outcome: StepOutcome): string {
  if (outcome.unread) return `Not read: ${outcome.error ?? 'the message left the queue'}`;
  if (outcome.error) return outcome.error;
  return 'Ended without an answer';
}

/** Every result is in and went back to the leading chat. */
export function markReported(work: SharedWork, now: number): SharedWork {
  return { ...work, reporting: undefined, reported: true, status: 'done', updatedAt: now };
}

/** Send again what failed or stopped; done steps keep their results. */
export function retryWork(work: SharedWork): SharedWork {
  const steps = work.steps.map((s) =>
    s.status === 'failed' || s.status === 'stopped' ? { ...s, status: 'waiting' as const, note: undefined } : s,
  );
  return { ...work, steps, status: work.reported ? 'done' : 'running' };
}

/** Stop the steps not done yet. Results stay. */
export function stopWork(work: SharedWork, now: number): SharedWork {
  const stopped = withSteps(work, now, (s) => {
    if (s.status === 'working') return { ...s, status: 'stopped', attempts: endLast(s, 'stopped', now) };
    if (s.status === 'waiting') return { ...s, status: 'stopped' };
    return s;
  });
  return { ...stopped, reporting: undefined, status: work.reported ? 'done' : 'stopped' };
}

/** After Moxxy started again: a step that was running has no turn any more. */
export function recoverAfterRestart(work: SharedWork, now: number): SharedWork {
  if (work.reporting) return { ...work, reporting: undefined, status: 'needs-you', updatedAt: now };
  if (!work.steps.some((s) => s.status === 'working')) return work;
  return withSteps(work, now, (s) =>
    s.status === 'working'
      ? { ...s, status: 'stopped', note: 'Moxxy closed while this step ran', attempts: endLast(s, 'interrupted', now) }
      : s,
  );
}

export function assignStep(work: SharedWork, stepId: string, chat: WorkChat): Changed {
  return changeOpenStep(work, stepId, (s) => ({ ...s, assignee: { ...chat, by: 'person' } }));
}

export function editStep(work: SharedWork, stepId: string, title: string): Changed {
  const trimmed = title.trim();
  if (!trimmed) return { refusal: 'A step needs a few words saying what to do.' };
  return changeOpenStep(work, stepId, (s) => ({ ...s, title: trimmed }));
}

function changeOpenStep(work: SharedWork, stepId: string, change: (s: WorkStep) => WorkStep): Changed {
  if (work.decision && work.decision.phase !== 'positions') {
    return { refusal: 'A review must refer to the same proposal for everyone.' };
  }
  const step = work.steps.find((s) => s.id === stepId);
  if (!step) return { refusal: 'That step is not part of this work.' };
  if (step.status === 'working' || step.status === 'done') {
    return { refusal: `That step is already ${step.status === 'done' ? 'done' : 'running'}.` };
  }
  return { work: { ...work, steps: work.steps.map((s) => (s.id === stepId ? change(s) : s)) } };
}

function endLast(step: WorkStep, outcome: NonNullable<WorkStep['attempts'][number]['outcome']>, now: number) {
  return step.attempts.map((a, i) => (i === step.attempts.length - 1 ? { ...a, outcome, endedAt: now } : a));
}

function withSteps(work: SharedWork, now: number, change: (s: WorkStep) => WorkStep): SharedWork {
  const steps = work.steps.map(change);
  return { ...work, steps, status: statusOf(work.status, steps, work.reported), updatedAt: now };
}

function statusOf(current: SharedWorkStatus, steps: ReadonlyArray<WorkStep>, reported: boolean): SharedWorkStatus {
  if (reported) return 'done';
  if (current === 'stopped') return 'stopped';
  if (steps.some((s) => s.status === 'failed' || s.status === 'stopped')) return 'needs-you';
  return 'running';
}

/** What a chat reads when its step reaches it. */
export function stepPrompt(work: SharedWork, step: WorkStep): string {
  const number = work.steps.indexOf(step) + 1;
  const lines = [
    `You do one step of the shared work "${work.title}", which the chat #${work.lead.chatName} leads.`,
    `Your step (${number} of ${work.steps.length}): ${step.title}`,
  ];
  if (step.why) lines.push(`Why you: ${step.why}`);
  const before = step.after
    .map((id) => work.steps.find((s) => s.id === id))
    .filter((s): s is WorkStep => s?.result !== undefined);
  if (before.length > 0) {
    lines.push('', 'Results it builds on:');
    for (const s of before) {
      lines.push(`Step ${work.steps.indexOf(s) + 1} "${s.title}" by #${s.result?.chatName}:\n${s.result?.text}`);
    }
  }
  if (work.contexts.length > 0) {
    lines.push('', 'Material from the person:');
    for (const c of work.contexts) lines.push(`From #${c.chatName}:\n${c.text}`);
  }
  if (work.decision?.phase === 'voting') {
    lines.push('', 'Give exactly one line starting with ACCEPT:, OBJECT: or NO_DATA: followed by a short reason. Judge only this version.');
  } else if (work.decision?.phase === 'positions') {
    lines.push('', 'Give your independent position and any concerns. Do not execute anything.');
  } else {
    lines.push('', 'Answer with the result of your step. Your final answer goes back to the work by itself.');
  }
  return lines.join('\n');
}

/** What the leading chat reads once every step is done. */
export function reportPrompt(work: SharedWork): string {
  const results = work.steps.map(
    (s, i) => `${i + 1}. ${s.title} (#${s.result?.chatName ?? s.assignee.chatName}):\n${s.result?.text ?? ''}`,
  );
  return [
    `The shared work "${work.title}" you lead is done. The result of each step:`,
    '',
    results.join('\n\n'),
    '',
    'Give the person the result of the whole work.',
  ].join('\n');
}
