/**
 * Runs shared work. The leading chat's `share_work` call becomes a work kept
 * on disk; each step goes to its chat through that chat's queue, as a message
 * from the leading chat, once the steps it needs are done; each answer settles
 * its step; and when every step is done the leading chat gets the results in
 * one message. Stop takes back only this work's messages and turns. The rules
 * themselves live in `rules.ts`; this class applies them one change at a time.
 */
import { randomUUID } from 'node:crypto';
import { interruptedAttempts } from '@moxxy/desktop-ipc-contract';
import type { EnqueueTurnResult, QueuedTurn, SharedWork, WorkChat } from '@moxxy/desktop-ipc-contract';
import type { ChatsAnswer, ChatsShareWorkParams } from '@moxxy/runner';
import { createMutex, type UserPromptEvent } from '@moxxy/sdk';
import type { WorkspaceRegistry } from '@moxxy/workspace-registry';
import type { ChatDriverView } from '../chat-messaging/chat-messenger.js';
import type { TurnOutcome, TurnRequest } from '../turn-queue.js';
import {
  assignStep,
  editStep,
  markReported,
  planWork,
  readySteps,
  recoverAfterRestart,
  reportPrompt,
  retryWork,
  settleStep,
  startAttempt,
  stepPrompt,
  stopWork,
  type Changed,
} from './rules.js';
import { advanceDecision, decisionReport, reviseDecision } from './decision.js';
import { cwdForSession } from '../desks.js';
import { WorkFolders } from './work-folders.js';
import type { SharedWorkStore } from './store.js';

/** What the coordinator needs of a chat's live driver. */
export interface WorkDriverView extends ChatDriverView {
  turnPrompt(turnId: string): UserPromptEvent | undefined;
  queuedTurns(): ReadonlyArray<QueuedTurn>;
  dropQueuedTurn(id: string): void;
  abortTurn(turnId: string): void;
}

export interface SharedWorkDeps {
  readonly registry: Pick<WorkspaceRegistry, 'deskForSession'>;
  /** Queue a message in a chat, starting its runner when it has none. */
  readonly deliver: (sessionId: string, request: TurnRequest) => Promise<EnqueueTurnResult>;
  readonly driverOf: (sessionId: string) => WorkDriverView | undefined;
  readonly store: SharedWorkStore;
  /** Told after every change, for the window. */
  readonly onChange?: (work: SharedWork) => void;
  readonly now?: () => number;
  readonly decisionStepTimeoutMs?: number;
}

interface Send {
  readonly to: string;
  readonly request: TurnRequest;
  readonly onFail: (error: string) => void;
}

export class SharedWorkCoordinator {
  private readonly folders = new WorkFolders();
  private readonly works = new Map<string, SharedWork>();
  private readonly lock = createMutex();
  private readonly now: () => number;
  private disposed = false;
  private readonly deadlines = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(private readonly deps: SharedWorkDeps) {
    this.now = deps.now ?? Date.now;
  }

  /** Read the works kept on disk. A step that was running when Moxxy closed has no turn any more. */
  async load(): Promise<void> {
    const works = await this.lock.run(async () => {
      const loaded = await this.deps.store.load();
      const recovered = loaded.map((work) => recoverAfterRestart(work, this.now()));
      if (recovered.some((work, index) => work !== loaded[index])) await this.deps.store.save(recovered);
      for (const work of recovered) {
        this.works.set(work.id, work);
        this.deps.onChange?.(work);
      }
      return recovered;
    });
    for (const work of works) await this.advance(work.id);
  }

  /** Stop acting on answers and changes (the app is closing). */
  dispose(): void {
    this.disposed = true;
    for (const timer of this.deadlines.values()) clearTimeout(timer);
    this.deadlines.clear();
  }

  list(deskId?: string): ReadonlyArray<SharedWork> {
    const all = [...this.works.values()].sort((a, b) => b.createdAt - a.createdAt);
    return deskId ? all.filter((w) => w.deskId === deskId) : all;
  }

  get(workId: string): SharedWork | undefined {
    return this.works.get(workId);
  }

  /** The leading chat's `share_work` call. */
  async start(leadId: string, request: ChatsShareWorkParams): Promise<ChatsAnswer> {
    const desk = await this.deps.registry.deskForSession(leadId);
    const lead = desk?.sessions.find((s) => s.id === leadId);
    if (!desk || !lead) return { text: 'This chat is not in a workspace, so it cannot share work.' };
    const prompt = this.deps.driverOf(leadId)?.turnPrompt(request.turnId);
    if (prompt?.origin && prompt.origin.workId) return { text: 'Finish this work before starting another one.' };
    const planned = planWork(request, {
      deskId: desk.id,
      lead: { chatId: lead.id, chatName: lead.name },
      chats: desk.sessions.map((s) => ({ id: s.id, name: s.name })),
      mentioned: prompt?.chats ?? [],
      contexts: (prompt?.contexts ?? []).map((c) => ({ chatId: c.sessionId, chatName: c.name, text: c.text, ...(c.turnId ? { turnId: c.turnId } : {}) })),
      now: this.now(),
      newId: randomUUID,
    });
    if ('refusal' in planned) return { text: planned.refusal };
    const work: SharedWork = request.outcome === 'decision'
      ? { ...planned.work, decision: { phase: 'positions', rounds: [] } }
      : planned.work;
    if (work.decision) {
      const reviewers = new Set(work.steps.map((s) => s.assignee.chatId));
      if (reviewers.size !== work.steps.length || work.steps.some((s) => s.after.length)) {
        return { text: 'Use one independent step per reviewer, without dependencies. Nothing started.' };
      }
    }
    await this.lock.run(() => this.commit(work));
    void this.advance(work.id);
    const lines = work.steps.map((s, i) => `${i + 1}. ${s.title} → #${s.assignee.chatName}`);
    return {
      text:
        `Started the shared work "${work.title}":\n${lines.join('\n')}\n` +
        'Each step goes to its chat when the steps it needs are done. Once every step is done you get ' +
        'all results in one message, so you can end your turn now.',
      work: {
        workId: work.id,
        title: work.title,
        steps: work.steps.map((s) => ({ title: s.title, chatId: s.assignee.chatId, chatName: s.assignee.chatName })),
      },
    };
  }

  async revise(workId: string, proposal: string): Promise<SharedWork> {
    const work = await this.change(workId, (w) => ({ work: reviseDecision(w, proposal) }));
    await this.advance(workId);
    return this.works.get(workId) ?? work;
  }

  /** Record the link and the new normal task in one write before sending anything. */
  async execute(workId: string, chatId: string): Promise<SharedWork> {
    const task = await this.lock.run(async () => {
      const work = this.mustGet(workId);
      const decision = work.decision;
      if (decision?.executionId) throw new Error('Already handed off for execution.');
      const current = decision?.rounds.at(-1);
      if (!decision || !current?.agreed || !work.reported) throw new Error('Execution needs agreement first.');
      const desk = await this.deps.registry.deskForSession(work.lead.chatId);
      if (!desk || desk.id !== work.deskId) throw new Error('The lead left this workspace.');
      const planned = planWork({
        title: work.title,
        steps: [{ title: `Carry out the agreed proposal v${current.version}: ${current.proposal}`, chat: chatId, chosenByPerson: true }],
      }, {
        deskId: work.deskId, lead: work.lead, chats: desk.sessions,
        mentioned: [{ sessionId: chatId, name: '' }], contexts: [], now: this.now(), newId: randomUUID,
      });
      if ('refusal' in planned) throw new Error(planned.refusal);
      await this.commit(planned.work, {
        ...work, updatedAt: this.now(), decision: { ...decision, executionId: planned.work.id },
      });
      return planned.work;
    });
    await this.advance(task.id);
    return task;
  }

  /** The person gives a step not started yet to another chat of the workspace. */
  async assign(workId: string, stepId: string, chatId: string): Promise<SharedWork> {
    const work = this.mustGet(workId);
    const desk = await this.deps.registry.deskForSession(work.lead.chatId);
    const chat = desk?.sessions.find((s) => s.id === chatId);
    if (desk?.id !== work.deskId || !chat || chat.id === work.lead.chatId) throw new Error('Pick another chat of this workspace.');
    const target: WorkChat = { chatId: chat.id, chatName: chat.name };
    return this.change(workId, (w) => {
      if (w.decision && w.steps.some((s) => s.id !== stepId && s.assignee.chatId === chatId)) {
        return { refusal: 'Each chat can review a proposal only once.' };
      }
      return assignStep(w, stepId, target);
    });
  }

  async editStep(workId: string, stepId: string, title: string): Promise<SharedWork> {
    return this.change(workId, (w) => editStep(w, stepId, title));
  }

  /** Send again what failed or stopped; done steps keep their results. */
  async retry(workId: string, reviewed = false): Promise<SharedWork> {
    const work = await this.change(workId, (w) => {
      if (!reviewed && interruptedAttempts(w).length) {
        return { refusal: 'Check the interrupted steps for changes before retrying.' };
      }
      return { work: retryWork(w) };
    });
    await this.advance(workId);
    return this.works.get(workId) ?? work;
  }

  /** Stop the work: its waiting messages leave their queues and its running turns stop. Nothing else. */
  async stop(workId: string): Promise<SharedWork> {
    const before = this.mustGet(workId);
    const running = before.steps
      .filter((s) => s.status === 'working')
      .map((s) => s.attempts.at(-1))
      .filter((a) => a !== undefined);
    const work = await this.change(workId, (w) => ({ work: stopWork(w, this.now()) }));
    if (before.reporting) {
      const driver = this.deps.driverOf(before.lead.chatId);
      if (driver) {
        for (const item of driver.queuedTurns()) if (item.workId === workId) driver.dropQueuedTurn(item.id);
        const active = driver.activeForegroundTurnId();
        if (active && driver.turnOrigin(active)?.workId === workId) driver.abortTurn(active);
      }
    }
    for (const attempt of running) this.takeBack(attempt.chatId, attempt.id);
    return work;
  }

  private takeBack(chatId: string, attemptId: string): void {
    this.clearDeadline(attemptId);
    const driver = this.deps.driverOf(chatId);
    if (!driver) return;
    for (const item of driver.queuedTurns()) if (item.from?.messageId === attemptId) driver.dropQueuedTurn(item.id);
    const active = driver.activeForegroundTurnId();
    const origin = active ? driver.turnOrigin(active) : undefined;
    if (active && origin?.chat && origin.chat.messageId === attemptId) driver.abortTurn(active);
  }

  /** Send every step that can go now, or the results once all are done. */
  private async advance(workId: string): Promise<void> {
    const sends = await this.lock.run(async () => {
      const work = this.works.get(workId);
      if (!work || work.reporting || this.disposed || work.status !== 'running') return [];
      if (!work.reported && work.steps.every((s) => s.status === 'done')) {
        const next = advanceDecision(work);
        if (next !== work) await this.commit(next);
        if (!next.decision || next.decision.phase === 'complete') return this.report(next);
        return this.sendReady(next);
      }
      return this.sendReady(work);
    });
    for (const send of sends) {
      void this.checkWorkspace(workId, send.to)
        .then(() => this.deps.deliver(send.to, send.request))
        .catch((err: unknown) => send.onFail(messageOf(err)));
    }
  }

  private async checkWorkspace(workId: string, to: string) {
    const work = this.mustGet(workId);
    const desk = await this.deps.registry.deskForSession(work.lead.chatId);
    const positions = work.decision?.positions ?? [];
    const required = [
      to,
      ...positions.map((s) => s.assignee.chatId),
      ...work.contexts.map((c) => c.chatId),
      ...work.steps.flatMap((s) => s.result ? [s.result.chatId] : []),
    ];
    if (desk?.id !== work.deskId || required.some((id) => !desk.sessions.some((s) => s.id === id))) {
      throw new Error('A chat is no longer in this workspace.');
    }
    if (this.disposed || this.mustGet(workId).status === 'stopped') throw new Error('Shared work stopped.');
    return desk;
  }

  private clearDeadline(attemptId: string): void {
    clearTimeout(this.deadlines.get(attemptId));
    this.deadlines.delete(attemptId);
  }

  private async sendReady(work: SharedWork): Promise<Send[]> {
    let next = work;
    const sends: Send[] = [];
    for (const step of readySteps(work)) {
      const attemptId = randomUUID();
      next = startAttempt(next, step.id, attemptId, step.assignee.chatId, this.now());
      const busy = this.deps.driverOf(step.assignee.chatId)?.activeForegroundTurnId() != null;
      if (busy) next = { ...next, steps: next.steps.map((s) => s.id === step.id ? { ...s, note: 'Queued · chat busy' } : s) };
      let release: (() => void) | undefined;
      const settle = (outcome: Pick<TurnOutcome, 'answer' | 'error' | 'unread'>) => {
        release?.();
        release = undefined;
        void this.settled(work.id, step.id, attemptId, outcome);
      };
      if (work.decision) {
        this.deadlines.set(attemptId, setTimeout(() => {
          settle({ answer: null, error: 'Time limit reached' });
          this.takeBack(step.assignee.chatId, attemptId);
        }, this.deps.decisionStepTimeoutMs ?? 300_000));
      }
      sends.push({
        to: step.assignee.chatId,
        request: {
          prompt: stepPrompt(next, next.steps.find((s) => s.id === step.id) ?? step),
          origin: {
            kind: work.decision?.phase === 'proposal' ? 'work' : 'chat',
            ...(work.decision ? { analysis: true } : {}),
            name: work.decision?.phase === 'proposal' ? work.title : work.lead.chatName,
            workId: work.id,
            chat: { sessionId: work.lead.chatId, role: 'request', conversationId: work.id, hop: 1, messageId: attemptId },
          },
          beforeStart: async (signal) => {
            const desk = await this.checkWorkspace(work.id, step.assignee.chatId);
            const note = (text?: string) => this.stepNote(work.id, step.id, attemptId, text);
            if (!work.decision) {
              const cwd = cwdForSession(desk, step.assignee.chatId);
              release = await this.folders.acquire(cwd, signal, () => note('Queued · folder in use'));
              await this.checkWorkspace(work.id, step.assignee.chatId);
            }
            await note();
          },
          onSettled: settle,
        },
        onFail: (error) => settle({ answer: null, error }),
      });
    }
    if (next !== work) await this.commit(next);
    return sends;
  }

  private stepNote(workId: string, stepId: string, attemptId: string, note?: string): Promise<void> {
    return this.lock.run(async () => {
      const current = this.mustGet(workId);
      const active = current.steps.find((s) => s.id === stepId);
      if (active?.status !== 'working' || active.attempts.at(-1)?.id !== attemptId) throw new Error('Step cancelled.');
      if (active.note !== note) await this.commit({
        ...current, updatedAt: this.now(),
        steps: current.steps.map((s) => s === active ? { ...s, note } : s),
      });
    });
  }

  private async report(work: SharedWork): Promise<Send[]> {
    const reporting = randomUUID();
    await this.commit({ ...work, reporting, updatedAt: this.now() });
    const finish = (delivered: boolean) => {
      void this.lock.run(async () => {
        const current = this.mustGet(work.id);
        if (current.reporting !== reporting) return;
        await this.commit(delivered ? markReported(current, this.now()) : {
          ...current, reporting: undefined, status: 'needs-you', updatedAt: this.now(),
        });
      });
    };
    return [{
      to: work.lead.chatId,
      request: {
        prompt: work.decision ? decisionReport(work) : reportPrompt(work),
        origin: { kind: 'work', name: work.title, workId: work.id, ...(work.decision ? { analysis: true } : {}) },
        beforeStart: async () => {
          await this.checkWorkspace(work.id, work.lead.chatId);
          if (this.mustGet(work.id).reporting !== reporting) throw new Error('Report cancelled.');
        },
        onSettled: (outcome) => finish(!outcome.unread && !outcome.error && !!outcome.answer),
      },
      onFail: () => finish(false),
    }];
  }

  private async settled(
    workId: string,
    stepId: string,
    attemptId: string,
    outcome: Pick<TurnOutcome, 'answer' | 'error' | 'unread'>,
  ): Promise<void> {
    this.clearDeadline(attemptId);
    if (this.disposed) return;
    await this.lock.run(async () => {
      const work = this.works.get(workId);
      if (!work) return;
      const invalidDraft = work.decision?.phase === 'proposal' && (outcome.answer?.length ?? 0) > 8000;
      const missingVote = work.decision?.phase === 'voting' && (!outcome.answer?.trim() || outcome.error || outcome.unread);
      const result = missingVote
        ? { answer: 'NO_DATA: ' + (outcome.error === 'Time limit reached' ? 'Time limit reached' : 'No response'), error: null }
        : invalidDraft ? { answer: null, error: 'The proposal exceeded 8,000 characters.' } : outcome;
      const next = settleStep(work, stepId, attemptId, result, this.now());
      if (next !== work) await this.commit(next);
    });
    await this.advance(workId);
  }

  private async change(workId: string, apply: (work: SharedWork) => Changed): Promise<SharedWork> {
    return this.lock.run(async () => {
      const result = apply(this.mustGet(workId));
      if ('refusal' in result) throw new Error(result.refusal);
      const work = { ...result.work, updatedAt: this.now() };
      await this.commit(work);
      return work;
    });
  }

  private mustGet(workId: string): SharedWork {
    const work = this.works.get(workId);
    if (!work) throw new Error('That shared work no longer exists.');
    return work;
  }

  private async commit(...changes: SharedWork[]): Promise<void> {
    if (this.disposed) return;
    const pending = new Map(this.works);
    for (const work of changes) pending.set(work.id, work);
    await this.deps.store.save([...pending.values()]);
    for (const work of changes) this.works.set(work.id, work);
    for (const work of changes) this.deps.onChange?.(work);
  }
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
