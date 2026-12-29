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

import type { RemoteSession } from '@moxxy/runner';
import { alwaysAllowRule, asTurnId, createDeferredPermissionResolver, createSessionGrants } from '@moxxy/sdk';
import type {
  DeferredPermissionResolver,
  PendingToolCall,
  PermissionContext,
  PermissionDecision,
  QuestionAnswers,
  RunTurnOptions,
  SessionGrants,
  UserPromptAttachment,
} from '@moxxy/sdk';

import type { EventSink } from '@moxxy/desktop-ipc-contract/bus';
import type { IpcEvents, RunTurnVisibility } from '@moxxy/desktop-ipc-contract';
import { openAsk, cancelAsksFor } from './ask-broker.js';
import { buildAttachments } from './attachments.js';
import { sendEvent } from './send-event.js';
import { withComputerApprovalFocus } from './computer-approval-focus.js';

interface ActiveTurn {
  controller: AbortController;
  pump: Promise<void>;
  visibility: RunTurnVisibility;
}

export class SessionDriver {
  private readonly turns = new Map<string, ActiveTurn>();
  /** Turns another client of the conversation runs (a channel bot, the TUI),
   *  as the runner reports them in `SessionInfo.runningTurns`, each with what
   *  withdraws its questions once it ended. */
  private readonly otherTurns = new Map<string, AbortController>();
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
   *  this session" answer in {@link grants}. */
  private readonly asker: DeferredPermissionResolver;

  constructor(
    private readonly session: RemoteSession,
    surface: BrowserWindow | EventSink,
    /** Workspace id this driver was created for. Stamped on every
     *  event so the renderer can route it to the right per-workspace
     *  chat state. */
    private readonly workspaceId: string,
    /** What the person allowed for the rest of the conversation, which outlives
     *  this connection to it. */
    private readonly grants: SessionGrants = createSessionGrants(),
  ) {
    if ('broadcast' in surface) this.eventSink = surface;
    else this.windows.add(surface);

    // Mirror every event the runner emits.
    const logUnsub = this.session.log.subscribe((event) => {
      this.send('runner.event', { workspaceId, event });
    });
    this.disposes.push(logUnsub);

    // Forward ephemeral live turn activity / heartbeats (never written to the log).
    if (typeof this.session.onTurnActivity === 'function') {
      const activityUnsub = this.session.onTurnActivity((activity) => {
        this.send('runner.turn.activity', { workspaceId, activity });
      });
      this.disposes.push(activityUnsub);
    }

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
      // An answer still to come was asked for in the old one.
      this.asker.abortAll('a new conversation started');
      this.grants.forget();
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
        // Only a runner without the shared switch leaves auto-approve to this
        // client. With one the session allows before it asks, and a call that
        // still comes here is for the person to answer.
        const shared = this.session.getInfo().autoApprove !== undefined;
        if (this.autoApprove && !shared) return { mode: 'allow', decidedNow: true };
        return this.asker.check(call, ctx);
      },
    });
    // The app shows the conversation's Questions (read from the log by the
    // renderer), so the runner counts it as a surface that can answer them.
    this.disposes.push(this.session.questions.attachSurface({ envShare: true }));

    this.session.setApprovalResolver({
      name: 'desktop-ask',
      confirm: async (request, context) => {
        const signal = context ? this.turnSignal(context.turnId) : undefined;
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
      grants: this.grants,
    });
  }

  private async askPerson(call: PendingToolCall, ctx: PermissionContext): Promise<PermissionDecision> {
    const signal = ctx.turnId ? this.turnSignal(ctx.turnId) : undefined;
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

  /** Aborts once the turn is stopped or, for one another client or the agent started, over. */
  private turnSignal(turnId: string): AbortSignal | undefined {
    return (this.turns.get(turnId)?.controller ?? this.otherTurns.get(turnId))?.signal;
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
  ): Promise<{ turnId: string }> {
    const id = randomUUID();
    const controller = new AbortController();

    const pump = Promise.resolve().then(async () => {
      let error: string | null = null;
      try {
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
      }
    });

    this.turns.set(id, { controller, pump, visibility });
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
    for (const turnId of this.otherTurns.keys()) active = turnId;
    for (const [turnId, turn] of this.turns) {
      if (turn.visibility === 'foreground') active = turnId;
    }
    return active;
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

  /** What a command the conversation's agent runs in the background has printed; `null` when the agent does not say. */
  async readBackgroundOutput(workId: string): Promise<string | null> {
    return this.session.readBackgroundOutput(workId);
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
      this.otherTurns.set(turnId, new AbortController());
      this.send('runner.turn.started', { workspaceId: this.workspaceId, turnId, visibility: 'foreground' });
    }
    this.endOtherTurns(others);
  }

  /** Say that the shown turns of other clients ended, except those that still run. */
  private endOtherTurns(running: ReadonlySet<string>): void {
    for (const [turnId, over] of [...this.otherTurns]) {
      if (running.has(turnId)) continue;
      this.otherTurns.delete(turnId);
      over.abort();
      this.send('runner.turn.complete', { workspaceId: this.workspaceId, turnId, error: null });
    }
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
    // Deny any in-flight prompt so the runner doesn't block on a sheet that's
    // about to vanish with the driver.
    cancelAsksFor(this.workspaceId);
    this.asker.abortAll('desktop session closed');
    for (const turn of this.turns.values()) turn.controller.abort();
    this.turns.clear();
    // Nobody else says any more when a turn of another client ends.
    this.endOtherTurns(new Set());
    // The windows stay: the turns aborted above still have to say in each of
    // them that they ended. Only the 'closed' listeners go.
    for (const [win, cleanup] of this.attachCleanups) win.removeListener('closed', cleanup);
    this.attachCleanups.clear();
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
