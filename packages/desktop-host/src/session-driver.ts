/**
 * Drives a connected [`RemoteSession`] for the renderer:
 *
 *   - Mirrors every event the runner emits onto the
 *     `runner.event` IPC channel.
 *   - Owns the per-turn lifecycle so the renderer can `runTurn` /
 *     `abortTurn` through simple typed commands, without ever holding an
 *     AsyncIterable itself. (Provider/mode switches go straight to the
 *     RemoteSession in the IPC layer — not through the driver.)
 *
 * One driver per connected session — recreated whenever the
 * supervisor transitions back into `connected`.
 */

import { randomUUID } from 'node:crypto';
import type { BrowserWindow } from 'electron';

import type { ChatsResolver, RemoteSession } from '@moxxy/runner';
import { alwaysAllowRule, asTurnId, createDeferredPermissionResolver } from '@moxxy/sdk';
import type {
  DeferredPermissionResolver,
  PendingToolCall,
  PermissionContext,
  PermissionDecision,
  QuestionAnswers,
  RunTurnOptions,
  ChatContext,
  MentionedChat,
  TriggerOrigin,
  UserPromptAttachment,
  UserPromptEvent,
} from '@moxxy/sdk';

import type { EventSink } from '@moxxy/desktop-ipc-contract/bus';
import type { EnqueueTurnResult, IpcEvents, QueuedTurn, RunTurnVisibility } from '@moxxy/desktop-ipc-contract';
import { openAsk, cancelAsksFor } from './ask-broker.js';
import { buildAttachments } from './attachments.js';
import { sendEvent } from './send-event.js';
import { withComputerApprovalFocus } from './computer-approval-focus.js';
import { TurnQueue, type TurnOutcome, type TurnRequest } from './turn-queue.js';

interface ActiveTurn {
  readonly origin?: TriggerOrigin;
  controller: AbortController;
  pump: Promise<void>;
  visibility: RunTurnVisibility;
}

export class SessionDriver {
  private readonly turns = new Map<string, ActiveTurn>();
  /** Turns another client of the conversation runs (a channel bot, the TUI),
   *  as the runner reports them in `SessionInfo.runningTurns`. */
  private readonly otherTurns = new Set<string>();
  private readonly disposes: Array<() => void> = [];
  /** Auto-approve ("yolo"): when true, tool calls run without opening the
   *  renderer's approval sheet. Toggled via the `session.setAutoApprove` IPC
   *  (goal mode turns it on). On a runner with the shared switch (v21) this
   *  mirrors the conversation's state, which any client of it may change; on
   *  an older runner it lives here only and the renderer re-applies it on
   *  reconnect. */
  private autoApprove = false;
  private readonly eventSink?: EventSink;
  /** Every window subscribed to this driver's events. Mutated by
   *  attachWindow / detachWindow so secondary surfaces (focus widget,
   *  future tray pop-up, etc.) receive the same `runner.event` and
   *  `turn.complete` stream as the primary window. */
  private readonly windows = new Set<BrowserWindow>();
  /** Per-attached-window cleanup, so attachWindow is idempotent: a second
   *  attach of the same window returns the existing unsub instead of stacking
   *  another 'closed' listener (which a re-bound focus widget would leak). */
  private readonly attachCleanups = new Map<BrowserWindow, () => void>();
  /** Asks the person through the renderer's sheet and remembers an "Allow for
   *  this session" answer for the rest of the conversation. Replaced on `/new`,
   *  so a new conversation starts with no session grants. */
  private asker: DeferredPermissionResolver;
  /** Set by dispose: a closed driver starts nothing from the queue it shares
   *  with the next driver of the chat. */
  private disposed = false;

  constructor(
    private readonly session: RemoteSession,
    surface: BrowserWindow | EventSink,
    /** Workspace id this driver was created for. Stamped on every
     *  event so the renderer can route it to the right per-workspace
     *  chat state. */
    private readonly workspaceId: string,
    /** The chat's waiting messages. Owned by the host per chat, so a
     *  recreated driver picks up what the previous one left waiting. */
    private readonly queue: TurnQueue = new TurnQueue(),
    /** Delivers this chat's messages to the other chats of its workspace. */
    chats?: ChatsResolver,
  ) {
    if ('broadcast' in surface) this.eventSink = surface;
    else this.windows.add(surface);

    this.disposes.push(
      this.queue.onChange(() => {
        this.send('session.queue.changed', { workspaceId, items: this.queue.snapshot() });
      }),
    );

    // Mirror every event the runner emits.
    const logUnsub = this.session.log.subscribe((event) => {
      this.send('runner.event', { workspaceId, event });
    });
    this.disposes.push(logUnsub);

    // Forward registry-snapshot pushes (`info.changed`) so the renderer's
    // info-derived views (Settings tabs, mode badge, action catalog) refresh
    // when a provider/MCP/workflow/mode changes on the runner — including
    // changes made by TOOLS inside a turn (provider_add etc.), which used to
    // require an app restart to show up.
    const infoUnsub = this.session.onInfoChanged(() => {
      this.send('session.info.changed', { workspaceId });
      this.syncAutoApprove();
      this.syncOtherTurns();
    });
    this.syncAutoApprove();
    this.syncOtherTurns();
    this.disposes.push(infoUnsub);

    // Computer Use status is pushed, never polled: every change on the runner
    // (from this app, a channel bot or the helper) reaches the control strip.
    // A runner older than v23 has no push; the strip then shows the last read.
    try {
      const computerUnsub = this.session.computerControl.subscribe?.((turns) => {
        this.send('computer.changed', { workspaceId, turns });
      });
      if (computerUnsub) this.disposes.push(computerUnsub);
    } catch {
      // Older runner: nothing to subscribe to.
    }

    // `/new` from another client of the conversation (a channel bot, the TUI)
    // wiped the runner's log: clear this chat too, or it keeps the old one.
    this.disposes.push(this.session.onReset(() => {
      this.asker = this.createAsker();
      this.send('chat.cleared', { workspaceId });
    }));

    // Forward agentic-surface frames (terminal bytes, browser frames) so the
    // renderer's pane can render them. Tagged with workspaceId so a background
    // workspace's surface never paints into the foreground one (v8).
    const surfaceUnsub = this.session.onSurfaceData((data) => {
      this.send('surface.data', { workspaceId, data });
    });
    this.disposes.push(surfaceUnsub);

    // Forward the runner's permission + approval decisions to the renderer's
    // bottom sheet. Declaring these resolvers tells the runner this client
    // handles permissions/approvals, so loop strategies (research)
    // actually pause and ask instead of assuming. Without them the runner
    // falls back to deny/auto and barrels ahead.
    this.asker = this.createAsker();
    this.session.setPermissionResolver({
      name: 'desktop-ask',
      check: async (call, ctx) => {
        // Auto-approve ("yolo") short-circuit: allow without prompting so
        // goal mode (and any opted-in run) works hands-off. Mirrors the TUI's
        // yolo flag, which the permission queue checks before showing a prompt.
        if (this.autoApprove) return { mode: 'allow', decidedNow: true };
        return this.asker.check(call, ctx);
      },
    });
    // The app shows the conversation's Questions (read from the log by the
    // renderer), so the runner counts it as a surface that can answer them.
    this.disposes.push(this.session.questions.attachSurface({ envShare: true }));

    this.session.setApprovalResolver({
      name: 'desktop-ask',
      confirm: async (request, context) => {
        const signal = context ? this.turns.get(context.turnId)?.controller.signal : undefined;
        const res = await openAsk(
          { workspaceId, kind: 'approval', approval: request },
          (channel, payload) => this.send(channel, payload),
          signal,
        );
        if (signal?.aborted) throw new Error('Approval cancelled with its turn');
        // The renderer always returns an `optionId` for an approval. A response
        // WITHOUT one means the ask was cancelled (broker teardown — the driver
        // was disposed / window closed). Cancelling must NOT fall through to the
        // default option (often "approve/proceed"); pick the danger/abort option
        // so a vanished sheet never silently green-lights a risky step.
        const optionId =
          res.optionId ??
          request.options.find((o) => o.danger)?.id ??
          request.defaultOptionId ??
          request.options[0]?.id ??
          'cancel';
        return { optionId, ...(res.text ? { text: res.text } : {}) };
      },
    });

    // Drop everything when the session closes. The supervisor's loop
    // will spin up a fresh driver on the next attach.
    this.session.onClose(() => {
      this.dispose();
    });

    if (chats) this.session.setChatsResolver(chats);

    // A message left waiting by the previous driver of this chat runs now.
    this.drainIfIdle();
  }

  /** The sheet that decides one call. "Allow once" (`allow`) and "Deny" decide
   *  only this call; "Allow for this session" is remembered by the deferred
   *  resolver for the tool, or only for the same request where the tool's rule
   *  narrows it; "Always allow" is remembered the same way and also persisted
   *  to the runner's policy so it outlives the conversation. */
  private createAsker(): DeferredPermissionResolver {
    return createDeferredPermissionResolver({
      name: 'desktop-ask',
      prompt: (call, ctx) => this.askPerson(call, ctx),
    });
  }

  private async askPerson(call: PendingToolCall, ctx: PermissionContext): Promise<PermissionDecision> {
    const signal = ctx.turnId ? this.turns.get(ctx.turnId)?.controller.signal : undefined;
    const res = await withComputerApprovalFocus(this.session.computerControl,
      String(this.session.id), call, ctx, signal, () => openAsk(
      {
        workspaceId: this.workspaceId,
        kind: 'permission',
        tool: {
          name: call.name,
          input: call.input,
          ...(ctx.toolDescription ? { description: ctx.toolDescription } : {}),
        },
      },
      (channel, payload) => this.send(channel, payload),
      signal,
    ));
    // "Always allow" must persist so the runner's permission engine skips the
    // prompt on the next call, also in a later conversation; for a tool that
    // narrows its grant (app access), only for the same request.
    if (res.mode === 'allow_always') {
      void this.session.permissions.addAllow(alwaysAllowRule(call, ctx));
    }
    // A sheet that vanished without an answer decided nothing: deny.
    return { mode: res.mode ?? 'deny' };
  }

  /** True when this driver is bridging `session` — used by the IPC
   *  layer to skip a needless dispose+recreate on a redundant
   *  `connected` pool change (which would otherwise abort an in-flight
   *  turn, e.g. while a research approval sheet is open). */
  wraps(session: RemoteSession): boolean {
    return this.session === session;
  }

  /** Subscribe a secondary window so it receives every `runner.event`
   *  and `turn.complete` this driver emits. Returns an unsubscribe. */
  attachWindow(win: BrowserWindow): () => void {
    // Idempotent: re-attaching an already-attached window (a re-bound focus
    // widget on a redundant 'connected' pool change) must not register a
    // second 'closed' listener — return the existing cleanup instead.
    const already = this.attachCleanups.get(win);
    if (already) return already;
    this.windows.add(win);
    const cleanup = (): void => {
      this.windows.delete(win);
      this.attachCleanups.delete(win);
      // Also drop the 'closed' listener so detaching a still-open window
      // (e.g. the focus widget re-binding) doesn't leak it.
      win.removeListener('closed', cleanup);
    };
    this.attachCleanups.set(win, cleanup);
    win.once('closed', cleanup);
    return cleanup;
  }

  /**
   * Issue a new turn. Returns a synthetic turn id the renderer can
   * pass to `abortTurn` later. Events stream out via `runner.event`.
   * The `turn.complete` channel fires once when the iterable drains
   * (success or error).
   */
  async runTurn(
    prompt: string,
    model?: string,
    attachments?: ReadonlyArray<{ path: string; name: string }>,
    inlineAttachments?: ReadonlyArray<UserPromptAttachment>,
    visibility: RunTurnVisibility = 'foreground',
    contextWindow?: number,
    extras: {
      readonly origin?: TriggerOrigin;
      readonly chats?: ReadonlyArray<MentionedChat>;
      readonly contexts?: ReadonlyArray<ChatContext>;
      readonly beforeStart?: (signal: AbortSignal) => Promise<void>;
      readonly onSettled?: (outcome: TurnOutcome) => void;
    } = {},
  ): Promise<{ turnId: string }> {
    const id = randomUUID();
    const controller = new AbortController();

    const pump = Promise.resolve().then(async () => {
      let error: string | null = null;
      try {
        if (extras.beforeStart) await extras.beforeStart(controller.signal);
        controller.signal.throwIfAborted();
        const promptAttachments: UserPromptAttachment[] = [];
        if (attachments && attachments.length > 0) {
          // Read each file in the main process and build a real attachment
          // (image base64 / inline text) — the renderer only had the path.
          const built = await buildAttachments(attachments);
          promptAttachments.push(...built);
        }
        if (inlineAttachments && inlineAttachments.length > 0) {
          promptAttachments.push(...inlineAttachments);
        }
        const opts: RunTurnOptions = {
          signal: controller.signal,
          // Run the turn under the id we just returned to the renderer
          // (protocol v6): its per-turn event filters (skill-generation
          // preview, turn hiding) only match when the runner's events carry
          // THIS id, not a server-minted one. `asTurnId` brands the plain
          // uuid to the SDK's TurnId without widening the field's type.
          turnId: asTurnId(id),
          ...(model ? { model } : {}),
          ...(contextWindow !== undefined ? { contextWindow } : {}),
          ...(promptAttachments.length > 0 ? { attachments: promptAttachments } : {}),
          ...(extras.origin ? { origin: extras.origin } : {}),
          ...(extras.chats ? { chats: extras.chats } : {}),
          ...(extras.contexts ? { contexts: extras.contexts } : {}),
        };
        // RemoteSession's runTurn forwards opts.attachments verbatim
        // to the runner's RunTurnParams, where each becomes a
        // UserPromptAttachment on the resulting user_prompt event.
        for await (const event of this.session.runTurn(prompt, opts)) {
          // Events also arrive through log.subscribe; this loop just
          // drains so we know when the turn finishes (the AsyncIterable
          // throws on error and returns on clean end).
          void event;
        }
      } catch (e) {
        error = e instanceof Error ? e.message : String(e);
      } finally {
        this.turns.delete(id);
        this.send('runner.turn.complete', {
          workspaceId: this.workspaceId,
          turnId: id,
          error,
        });
        if (extras.onSettled) {
          const answer = this.answerOf(id);
          const failure = !answer && extras.origin?.analysis
            ? this.session.log.byTurn(asTurnId(id)).findLast((e) => e.type === 'error')
            : undefined;
          extras.onSettled({ turnId: id, error: error ?? failure?.message ?? null, answer });
        }
        // Stopped or failed turns keep the queue moving too.
        if (visibility === 'foreground') this.drainIfIdle();
      }
    });

    this.turns.set(id, { controller, pump, visibility, ...(extras.origin ? { origin: extras.origin } : {}) });
    this.send('runner.turn.started', {
      workspaceId: this.workspaceId,
      turnId: id,
      visibility,
    });
    return { turnId: id };
  }

  /** The visible conversation's current live turn. The persisted event log is
   * deliberately not consulted: this map is recreated with the driver, so an
   * interrupted pre-restart turn cannot be mistaken for running work. */
  activeForegroundTurnId(): string | null {
    let active: string | null = null;
    for (const turnId of this.otherTurns) active = turnId;
    for (const [turnId, turn] of this.turns) {
      if (turn.visibility === 'foreground') active = turnId;
    }
    return active;
  }

  /**
   * Send a message to the chat: it runs at once when nothing runs here and
   * nothing waits before it; otherwise it waits in the queue and runs when
   * the chat is free, also after a turn another client ran.
   */
  async enqueueTurn(request: TurnRequest): Promise<EnqueueTurnResult> {
    if (this.queue.size === 0 && this.activeForegroundTurnId() === null) {
      return this.startRequest(request);
    }
    const queued = this.queue.add(request);
    this.drainIfIdle();
    return { queuedId: queued.id };
  }

  queuedTurns(): ReadonlyArray<QueuedTurn> {
    return this.queue.snapshot();
  }

  dropQueuedTurn(id: string): void {
    this.queue.remove(id);
  }

  sendQueuedTurnNext(id: string): void {
    this.queue.moveToFront(id);
  }

  private startRequest(request: TurnRequest): Promise<{ turnId: string }> {
    return this.runTurn(
      request.prompt,
      request.model,
      request.attachments,
      request.inlineAttachments,
      'foreground',
      request.contextWindow,
      {
        ...(request.origin ? { origin: request.origin } : {}),
        ...(request.chats ? { chats: request.chats } : {}),
        ...(request.contexts ? { contexts: request.contexts } : {}),
        ...(request.beforeStart ? { beforeStart: request.beforeStart } : {}),
        ...(request.onSettled ? { onSettled: request.onSettled } : {}),
      },
    );
  }

  /** Where one of this chat's turns came from (another chat, a trigger), if not the person. */
  turnOrigin(turnId: string): TriggerOrigin | undefined {
    return this.turns.get(turnId)?.origin ?? this.turnPrompt(turnId)?.origin;
  }

  /** The message that started one of this chat's turns. */
  turnPrompt(turnId: string): UserPromptEvent | undefined {
    const prompt = this.session.log.byTurn(asTurnId(turnId)).find((e) => e.type === 'user_prompt');
    return prompt?.type === 'user_prompt' ? prompt : undefined;
  }

  /** The agent's last non-empty answer in one turn. */
  private answerOf(turnId: string): string | null {
    const answers = this.session.log
      .byTurn(asTurnId(turnId))
      .filter((e) => e.type === 'assistant_message' && e.content.trim().length > 0);
    const last = answers.at(-1);
    return last?.type === 'assistant_message' ? last.content : null;
  }

  /** Start the oldest waiting message when the chat is free. */
  private drainIfIdle(): void {
    if (this.disposed || this.activeForegroundTurnId() !== null) return;
    const next = this.queue.takeNext();
    if (!next) return;
    void this.startRequest(next.request).catch(() => this.drainIfIdle());
  }

  abortTurn(turnId: string): void {
    const own = this.turns.get(turnId);
    if (own) own.controller.abort();
    else if (this.otherTurns.has(turnId)) void this.session.abortTurn(turnId).catch(() => undefined);
  }

  /** Toggle auto-approve. When on, tool calls run without opening the
   *  renderer's approval sheet — for the whole conversation when the runner
   *  shares the switch, for this driver only on an older runner. */
  /** Answer an open Question of this conversation; rejects when it is no longer open. */
  shareEnv(questionId: string, value: string | null): Promise<void> {
    return this.session.questions.shareEnv(questionId, value);
  }

  answerQuestion(questionId: string, answers: QuestionAnswers): Promise<void> {
    return this.session.questions.answer(questionId, answers);
  }

  /** Stop one work the conversation's agent runs in the background; `false` when it runs no such work. */
  async stopBackgroundWork(workId: string): Promise<boolean> {
    return this.session.stopBackgroundWork(workId);
  }

  async setAutoApprove(on: boolean): Promise<void> {
    this.autoApprove = on;
    if (this.session.getInfo().autoApprove !== undefined) await this.session.setAutoApprove(on);
  }

  /** Show a turn another client runs as this chat's running turn — so it can
   *  be stopped here — and as done once the runner no longer lists it. */
  private syncOtherTurns(): void {
    const running = this.session.getInfo().runningTurns;
    if (!running) return;
    const others = new Set(running.filter((turnId) => !this.turns.has(turnId)));
    for (const turnId of others) {
      if (this.otherTurns.has(turnId)) continue;
      this.otherTurns.add(turnId);
      this.send('runner.turn.started', { workspaceId: this.workspaceId, turnId, visibility: 'foreground' });
    }
    let ended = false;
    for (const turnId of [...this.otherTurns]) {
      if (others.has(turnId)) continue;
      this.otherTurns.delete(turnId);
      ended = true;
      this.send('runner.turn.complete', { workspaceId: this.workspaceId, turnId, error: null });
    }
    if (ended) this.drainIfIdle();
  }

  /** Adopt the conversation's auto-approve when another client (a channel
   *  bot, the TUI) switched it, and tell the renderer. */
  private syncAutoApprove(): void {
    const shared = this.session.getInfo().autoApprove;
    if (shared === undefined || shared === this.autoApprove) return;
    this.autoApprove = shared;
    this.send('session.autoApprove.changed', { workspaceId: this.workspaceId, enabled: shared });
  }

  dispose(): void {
    this.disposed = true;
    // Deny any in-flight prompt so the runner doesn't block on a sheet that's
    // about to vanish with the driver.
    cancelAsksFor(this.workspaceId);
    this.asker.abortAll('desktop session closed');
    for (const turn of this.turns.values()) turn.controller.abort();
    this.turns.clear();
    // Drop 'closed' listeners on any still-open attached (secondary) windows
    // so disposing this driver doesn't leave dangling listeners on them.
    for (const cleanup of [...this.attachCleanups.values()]) {
      try {
        cleanup();
      } catch {
        /* ignore */
      }
    }
    for (const fn of this.disposes) {
      try {
        fn();
      } catch {
        /* ignore */
      }
    }
    this.disposes.length = 0;
  }

  // ---- internals ----

  private send<K extends keyof IpcEvents>(channel: K, payload: IpcEvents[K]): void {
    this.eventSink?.broadcast(channel, payload);
    for (const win of this.windows) sendEvent(win, channel, payload);
  }
}
