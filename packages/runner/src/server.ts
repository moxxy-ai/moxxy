import { AsyncLocalStorage } from 'node:async_hooks';
import type { Session } from '@moxxy/core';
import { newTurnId } from '@moxxy/core';
import { asTurnId, autoApproveSwitch, createMutex, eventForClient } from '@moxxy/sdk';
import type {
  ApprovalDecision,
  ApprovalRequest,
  ApprovalResolver,
  ComputerControlService,
  MoxxyEvent,
  PendingToolCall,
  PermissionContext,
  PermissionDecision,
  PermissionResolver,
  Principal,
  RunTurnOptions,
  SessionInfo,
  TurnId,
  UserPromptAttachment,
} from '@moxxy/sdk';
import { ClientHistory } from './history-replay.js';
import { JsonRpcPeer } from './jsonrpc.js';
import type { Transport, TransportServer } from './transport.js';
import { createUnixSocketServer } from './unix-socket.js';
import { SIGN_IN_CHECK_LIMIT_MS, providerSignIns } from './provider-readiness.js';
import { SpokenExchanges } from './spoken-exchanges.js';
import { runnerSocketPath } from './socket-path.js';
import { handleComputerApprovalFocus, handleComputerControl, handleComputerSnapshot } from './handlers/computer-handlers.js';
import { handleWorkflowApprovals } from './handlers/workflow-handlers.js';
import {
  MIN_COMPATIBLE_PROTOCOL_VERSION,
  RUNNER_PROTOCOL_VERSION,
  RunnerMethod,
  RunnerNotification,
  abortParamsSchema,
  attachParamsSchema,
  runTurnParamsSchema,
  setResolverParamsSchema,
  questionAnswerParamsSchema,
  shareEnvParamsSchema,
  type AttachResult,
  type RunTurnResult,
} from './protocol.js';
import {
  handleProviderSetActive,
  handleProviderSetEnabled,
  handleProviderRefreshReady,
  handleProviderCheckAgents,
  handleProviderCloseAgentSessions,
  handleProviderConfigure,
  handleTranscribe,
  handleSynthesize,
  handleCancelSynthesize,
  abortActiveSyntheses,
  handleMcpListServers,
  handleMcpEnableAndAttach,
  handleMcpDetach,
  handleMcpSources,
  handleMcpSetSource,
  handleMcpTestServer,
  handleMcpAddServer,
  handleWorkflowList,
  handleWorkflowSetEnabled,
  handleWorkflowDelete,
  handleWorkflowRun,
  handleWorkflowValidateDraft,
  handleWorkflowSave,
  handleWorkflowGetRun,
  handleWorkflowResume,
  handleSurfaceList,
  handleSurfaceOpen,
  handleSurfaceInput,
  handleSurfaceResize,
  handleSurfaceClose,
  handleModeSetActive,
  handleSessionSetReasoning,
  handleSessionSetFast,
  handleSessionLoadHistory,
  handleSessionReadAttachment,
  handleSessionRecordExchange,
  handleSessionSetAutoApprove,
  handleSessionStopBackgroundWork,
  handleSessionReadBackgroundOutput,
  handlePermissionAddAllow,
  handleCommandRun,
  type HandlerContext,
} from './handlers/index.js';

/**
 * Upper bound on how long the runner waits for a server->client request
 * (permission.check / approval.confirm) before falling through to deny/default.
 * Generous because the human at the client is the one answering — but bounded so
 * a connected-but-unresponsive client can't stall the turn (and the tool gate)
 * indefinitely. The turn's own abort signal also rejects the request early.
 */
const CLIENT_REQUEST_TIMEOUT_MS = 10 * 60 * 1000;

/** The role the desktop app attaches with. */
const DESKTOP_ROLE = 'desktop';

/** How long an approval stays unanswered before the turn is said to wait for the person. */
const WAIT_NOTICE_DELAY_MS = 150;

/** One attached client and what it has opted into answering. */
interface ConnectedClient {
  readonly peer: JsonRpcPeer;
  readonly history: ClientHistory;
  role: string;
  attached: boolean;
  handlesPermission: boolean;
  handlesApproval: boolean;
  /** Detaches this client's Question surface; set while it shows Questions (v27). */
  detachQuestions?: () => void;
  /** Identity this connection asserted at attach (v11), if any. */
  principal?: Principal;
  /** Turns this client started - aborted if it disconnects. */
  readonly turns: Set<TurnId>;
}

/** Carried through the turn's async context so resolvers can find the owner. */
interface TurnScope {
  readonly client: ConnectedClient;
  readonly turnId: TurnId;
}

/** An in-flight turn: its abort controller plus the connection that started it
 *  (null for a turn run inside the runner, e.g. by a channel bot hosting it). */
interface TurnEntry {
  readonly controller: AbortController;
  readonly owner: ConnectedClient | null;
  /** The vendor's agent started this turn by itself. */
  readonly byAgent: boolean;
}

/**
 * Exposes a {@link Session} over a transport so thin clients can attach.
 *
 * The server owns the Session and the agentic loop. Clients drive turns via
 * `runTurn`, observe everything through a broadcast event stream, and answer
 * `permission.check` / `approval.confirm` for the turns they started. Per-turn
 * routing rides on an `AsyncLocalStorage` scope established around each turn -
 * so a permission prompt raised deep inside a strategy is delivered back to
 * exactly the client that asked for the turn. Turns run *outside* any scope
 * (e.g. a self-hosting TUI calling `session.runTurn` directly) fall through to
 * the resolvers that were installed before the server wrapped the session.
 */
export class RunnerServer {
  private readonly clients = new Set<ConnectedClient>();
  /** The client whose turn ran last, or null once the runner ran one itself. Turns the agent starts do not count. */
  private lastTurnOwner: ConnectedClient | null = null;
  private readonly turnControllers = new Map<TurnId, TurnEntry>();
  private readonly scope = new AsyncLocalStorage<TurnScope>();
  private readonly logUnsub: () => void;
  private readonly logClearUnsub: () => void;
  private readonly modesUnsub: () => void;
  private readonly infoUnsub: () => void;
  private readonly activityUnsub: () => void;
  private readonly surfacesUnsub: () => void;
  private readonly signInsUnsub: () => void;
  /** The Computer Use service this runner pushes changes from; a plugin reload may replace it. */
  private computerService: ComputerControlService | undefined;
  private computerUnsub: () => void = () => undefined;
  /**
   * Resolvers for unscoped (local) turns - the fall-through path. Seeded from
   * whatever was installed before we wrapped the session, then kept current by
   * intercepting later `setPermissionResolver` / `setApprovalResolver` calls
   * (e.g. a self-hosting TUI mounting) so those don't clobber routing.
   */
  private fallbackPermission: PermissionResolver;
  private fallbackApproval: ApprovalResolver | null;
  private closed = false;
  /** The first look at every provider's sign-in, while it runs (see {@link checkProviders}). */
  private checkingProviders: Promise<void> = Promise.resolve();
  /**
   * The shared context handed to every per-domain handler module under
   * `handlers/`. The handlers used to be private methods on this class closing
   * over `this`; they now take this slice (session + the
   * broadcast-snapshot helper) so each domain lives in its own file while this
   * class keeps the dispatch wiring + turn/attach/resolver logic.
   */
  private readonly handlerCtx: HandlerContext;

  constructor(
    private readonly session: Session,
    private readonly transport: TransportServer,
    signInCheckLimitMs = SIGN_IN_CHECK_LIMIT_MS,
  ) {
    this.handlerCtx = {
      session,
      signInCheckLimitMs,
      broadcastInfo: () => this.broadcastInfo(),
      spokenExchanges: new SpokenExchanges(session, () => this.turnControllers.size > 0),
    };
    this.fallbackPermission = session.resolver;
    this.fallbackApproval = session.approvalResolver;
    this.installRoutingResolvers();
    this.trackLocalTurns();
    this.transport.onConnection((t) => this.onConnection(t));
    this.logUnsub = session.log.subscribe((event) => {
      const projected = eventForClient(event);
      for (const client of this.clients) {
        if (client.attached) client.history.live(event, projected);
      }
      // Auto-approve is read from the info snapshot; refresh it on every
      // switch, whichever client (or in-process channel) made it.
      if (autoApproveSwitch(event) !== null) this.broadcastInfo();
    });
    // Mirror a log wipe to every attached client. Subscribing to the log's
    // clear listener (rather than broadcasting inside handleSessionReset)
    // covers BOTH reset paths — the session.reset RPC and a self-hosting
    // channel clearing the local log directly — so mirrors can never desync
    // against a wiped log whose next event restarts at seq 0.
    this.logClearUnsub = session.log.onClear(() => {
      for (const client of this.clients) {
        if (client.attached) client.history.reset();
      }
      // A fresh conversation starts with auto-approve off.
      this.broadcastInfo();
    });
    // Mirror active-mode changes to clients — covers both the SetMode RPC and a
    // mode handing off to another mode post-turn.
    this.modesUnsub = session.modes.onActiveChange(() => this.broadcastInfo());
    // An agent CLI found missing, outdated or updated reaches every client.
    this.infoUnsub = session.onInfoChanged(() => this.broadcastInfo());
    // Live ephemeral turn progress / heartbeat frames (v39; never persisted to the log).
    this.activityUnsub = session.onTurnActivity((activity) =>
      this.broadcast(RunnerNotification.TurnActivity, { activity }),
    );
    // Multiplex every open surface's output to all attached clients (v8). The
    // host emits one SurfaceDataMessage per frame; a client routes it to the
    // matching pane by surfaceId and ignores surfaces it isn't showing.
    this.surfacesUnsub = session.surfaces.onData((data) =>
      this.broadcast(RunnerNotification.SurfaceData, { data }),
    );
    // What a provider says about its sign-in reaches every client when it says it.
    this.signInsUnsub = providerSignIns(session).onChange(() => this.broadcastInfo());
    this.watchComputerControl();
  }

  /**
   * Push every Computer Use change to every client (v23), so no surface polls.
   * Re-checked with each info broadcast: a plugin reload registers a new service.
   */
  private watchComputerControl(): void {
    const service = this.session.computerControl;
    if (service === this.computerService) return;
    this.computerUnsub();
    this.computerService = service;
    this.computerUnsub = service?.subscribe?.((turns) => this.broadcast(RunnerNotification.ComputerChanged, { turns }))
      ?? (() => undefined);
  }

  get address(): string {
    return this.transport.address;
  }

  /**
   * Check every provider's sign-in with the socket already open, for a host
   * that did not wait for it while booting. Until a provider has answered, it
   * does not count as ready; each answer that changes something reaches every
   * client as `info.changed`.
   */
  async checkProviders(): Promise<void> {
    this.checkingProviders = handleProviderRefreshReady(this.handlerCtx).then(() => undefined);
    await this.checkingProviders;
  }

  /** Tell every attached client what this process offers by now, such as a command registered since they attached. */
  announce(): void {
    this.broadcastInfo();
  }

  /**
   * What only the server sees still needs this process, when a client asks
   * whether it may end (see `release.ts`): clients besides the one that asks,
   * and calls besides the question itself. A connection that only looks whether
   * the process is there attaches to nothing and is no client.
   */
  inUse(): ReadonlyArray<string> {
    const attached = [...this.clients].filter((client) => client.attached).length;
    const answering = [...this.clients].reduce((sum, client) => sum + client.peer.answering, 0);
    return [
      ...(attached > 1 ? ['another client is attached'] : []),
      ...(answering > 1 ? ['a call is being answered'] : []),
    ];
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.logUnsub();
    this.logClearUnsub();
    this.modesUnsub();
    this.infoUnsub();
    this.activityUnsub();
    this.surfacesUnsub();
    this.signInsUnsub();
    this.computerUnsub();
    abortActiveSyntheses();
    void this.session.surfaces.closeAll();
    for (const client of this.clients) client.peer.close();
    this.clients.clear();
    await this.transport.close();
  }

  // --- connection lifecycle ------------------------------------------------

  private onConnection(transport: Transport): void {
    const peer = new JsonRpcPeer(transport);
    const client: ConnectedClient = {
      peer,
      history: new ClientHistory(this.session.log, peer, transport),
      role: 'unknown',
      attached: false,
      handlesPermission: false,
      handlesApproval: false,
      turns: new Set(),
    };
    this.clients.add(client);

    const ctx = this.handlerCtx;
    // Turn / attach / resolver routing stay on the class (they touch per-client
    // and per-turn state). Every domain handler delegates to its module.
    const attaches = createMutex();
    peer.handleWithReply(RunnerMethod.Attach, (raw, reply) =>
      attaches.run(() => this.handleAttach(client, raw, reply)),
    );
    peer.handle(RunnerMethod.GetInfo, () => this.info());
    peer.handle(RunnerMethod.ComputerSnapshot, (raw) => handleComputerSnapshot(ctx, raw));
    peer.handle(RunnerMethod.ComputerControl, (raw) => handleComputerControl(ctx, raw));
    peer.handle(RunnerMethod.RunTurn, (raw) => this.handleRunTurn(client, raw));
    peer.handle(RunnerMethod.Abort, (raw) => this.handleAbort(client, raw));
    peer.handle(RunnerMethod.SessionReset, () => this.handleSessionReset());
    peer.handle(RunnerMethod.SessionLoadHistory, (raw) => handleSessionLoadHistory(ctx, raw));
    peer.handle(RunnerMethod.SessionReadAttachment, (raw) => handleSessionReadAttachment(ctx, raw));
    peer.handle(RunnerMethod.SessionRecordExchange, (raw) => handleSessionRecordExchange(ctx, raw));
    peer.handle(RunnerMethod.SessionSetAutoApprove, (raw) => handleSessionSetAutoApprove(ctx, raw));
    peer.handle(RunnerMethod.SessionStopBackgroundWork, (raw) => handleSessionStopBackgroundWork(ctx, raw));
    peer.handle(RunnerMethod.SessionReadBackgroundOutput, (raw) => handleSessionReadBackgroundOutput(ctx, raw));
    peer.handle(RunnerMethod.SetResolver, (raw) => this.handleSetResolver(client, raw));
    peer.handle(RunnerMethod.QuestionShareEnv, async (raw) => {
      const { questionId, value } = shareEnvParamsSchema.parse(raw);
      await this.session.questions.shareEnv(questionId, value);
      return {};
    });
    peer.handle(RunnerMethod.QuestionAnswer, (raw) => this.handleQuestionAnswer(raw));
    peer.handle(RunnerMethod.ModeSetActive, (raw) => handleModeSetActive(ctx, raw));
    peer.handle(RunnerMethod.SessionSetReasoning, (raw) => handleSessionSetReasoning(ctx, raw));
    peer.handle(RunnerMethod.SessionSetFast, (raw) => handleSessionSetFast(ctx, raw));
    peer.handle(RunnerMethod.ProviderSetActive, (raw) => handleProviderSetActive(ctx, raw));
    peer.handle(RunnerMethod.ProviderSetEnabled, (raw) => handleProviderSetEnabled(ctx, raw));
    peer.handle(RunnerMethod.ProviderRefreshReady, () => handleProviderRefreshReady(ctx));
    peer.handle(RunnerMethod.ProviderCheckAgents, () => handleProviderCheckAgents(ctx));
    peer.handle(RunnerMethod.ProviderCloseAgentSessions, (raw) => handleProviderCloseAgentSessions(ctx, raw));
    peer.handle(RunnerMethod.ProviderConfigure, (raw) => handleProviderConfigure(ctx, raw));
    peer.handle(RunnerMethod.PermissionAddAllow, (raw) => handlePermissionAddAllow(ctx, raw));
    peer.handle(RunnerMethod.CommandRun, (raw) => handleCommandRun(ctx, raw));
    peer.handle(RunnerMethod.Transcribe, (raw) => handleTranscribe(ctx, raw));
    peer.handle(RunnerMethod.Synthesize, (raw) => handleSynthesize(ctx, raw));
    peer.handle(RunnerMethod.CancelSynthesize, (raw) => handleCancelSynthesize(raw));
    peer.handle(RunnerMethod.McpListServers, () => handleMcpListServers(ctx));
    peer.handle(RunnerMethod.McpEnableAndAttach, (raw) => handleMcpEnableAndAttach(ctx, raw));
    peer.handle(RunnerMethod.McpSources, () => handleMcpSources(ctx));
    peer.handle(RunnerMethod.McpSetSource, (raw) => handleMcpSetSource(ctx, raw));
    peer.handle(RunnerMethod.McpTestServer, (raw) => handleMcpTestServer(ctx, raw));
    peer.handle(RunnerMethod.McpAddServer, (raw) => handleMcpAddServer(ctx, raw));
    peer.handle(RunnerMethod.McpDetach, (raw) => handleMcpDetach(ctx, raw));
    peer.handle(RunnerMethod.WorkflowList, () => handleWorkflowList(ctx));
    peer.handle(RunnerMethod.WorkflowSetEnabled, (raw) => handleWorkflowSetEnabled(ctx, raw));
    peer.handle(RunnerMethod.WorkflowDelete, (raw) => handleWorkflowDelete(ctx, raw));
    peer.handle(RunnerMethod.WorkflowRun, (raw) => handleWorkflowRun(ctx, raw));
    peer.handle(RunnerMethod.WorkflowValidateDraft, (raw) => handleWorkflowValidateDraft(ctx, raw));
    peer.handle(RunnerMethod.WorkflowSave, (raw) => handleWorkflowSave(ctx, raw));
    peer.handle(RunnerMethod.WorkflowGetRun, (raw) => handleWorkflowGetRun(ctx, raw));
    peer.handle(RunnerMethod.WorkflowResume, (raw) => handleWorkflowResume(ctx, raw));
    peer.handle(RunnerMethod.WorkflowApprovals, raw => handleWorkflowApprovals(ctx, raw));
    peer.handle(RunnerMethod.ComputerApprovalFocus, raw => handleComputerApprovalFocus(ctx, raw));
    peer.handle(RunnerMethod.SurfaceList, () => handleSurfaceList(ctx));
    peer.handle(RunnerMethod.SurfaceOpen, (raw) => handleSurfaceOpen(ctx, raw));
    peer.handle(RunnerMethod.SurfaceInput, (raw) => handleSurfaceInput(ctx, raw));
    peer.handle(RunnerMethod.SurfaceResize, (raw) => handleSurfaceResize(ctx, raw));
    peer.handle(RunnerMethod.SurfaceClose, (raw) => handleSurfaceClose(ctx, raw));

    peer.onClose((err) => {
      // Say why a client was dropped: without it a client stuck reconnecting
      // leaves nothing in the runner's log to explain it.
      if (err) this.session.logger.warn('runner: client dropped', { role: client.role, reason: err.message });
      this.onDisconnect(client);
    });
  }

  private onDisconnect(client: ConnectedClient): void {
    this.clients.delete(client);
    client.detachQuestions?.();
    // Tear down any turns this client was driving - there's no one left to
    // answer their prompts or consume their output.
    for (const turnId of client.turns) {
      this.turnControllers.get(turnId)?.controller.abort('owning client disconnected');
    }
  }

  // --- request handlers ----------------------------------------------------

  private async handleAttach(client: ConnectedClient, raw: unknown, reply: (result: AttachResult) => void): Promise<void> {
    const params = attachParamsSchema.parse(raw);
    // Tolerant negotiation: accept any client whose version is compatible with
    // our core session protocol (>= MIN_COMPATIBLE). All skew through v4 is
    // additive, so a newer client just won't call methods we lack, and an
    // older-but-compatible client never used the methods we added. Only a
    // client below the compatibility floor is genuinely broken — that is the
    // sole hard "mismatch" (a real stale daemon the desktop should replace).
    // The client gets our own version back in the result and gates
    // version-specific methods on it.
    if (params.protocolVersion < MIN_COMPATIBLE_PROTOCOL_VERSION) {
      throw new Error(
        `runner protocol mismatch: server v${RUNNER_PROTOCOL_VERSION}, client v${params.protocolVersion}`,
      );
    }
    // The desktop reads the sign-ins again on every `info.changed`, so it may
    // come in before they are known. Others wait for them, up to the limit, as
    // they decide on what they get here: a bot told "not connected" would answer
    // on the default model instead of its own.
    if (params.role !== DESKTOP_ROLE) await this.checkingProviders.catch(() => undefined);
    if (client.peer.isClosed) throw new Error('connection closed');
    client.role = params.role;
    client.attached = true;
    // v11: attribute this connection's work. The session is shared, so the LAST
    // attach wins for events that follow, which is correct for the common case
    // (one client, or several clients that are the same local user over the
    // 0600 socket) and is what makes a transcript say who ran a turn. Per-turn
    // attribution for genuinely multi-user surfaces belongs to the channel that
    // authenticates them, which can stamp `actor` on the events it emits.
    if (params.principal) {
      client.principal = params.principal;
      this.session.setPrincipal(params.principal);
    }
    // sinceSeq predates replay and remains ignored for older clients.
    return client.history.attach(params.replay ?? 'full', () => reply({
      sessionId: this.session.id,
      protocolVersion: RUNNER_PROTOCOL_VERSION,
      info: this.info(),
    }));
  }

  private handleRunTurn(client: ConnectedClient, raw: unknown): RunTurnResult {
    const params = runTurnParamsSchema.parse(raw);
    // Honour a client-supplied id (v6) so the client's per-turn event filters
    // match the events the runner emits. A collision with an in-flight turn is
    // a client bug (or a cross-client hijack attempt) — reject it loudly
    // rather than letting two turns share one controller/owner entry.
    const turnId = params.turnId ? asTurnId(params.turnId) : newTurnId();
    if (this.turnControllers.has(turnId)) {
      throw new Error(
        `turn id ${turnId} is already in flight — client-supplied turn ids must be unique`,
      );
    }
    const controller = new AbortController();
    this.turnControllers.set(turnId, { controller, owner: client, byAgent: false });
    this.lastTurnOwner = client;
    client.turns.add(turnId);
    this.broadcastInfo();

    const opts = {
      turnId,
      signal: controller.signal,
      ...(params.model ? { model: params.model } : {}),
      ...(params.contextWindow !== undefined ? { contextWindow: params.contextWindow } : {}),
      ...(params.systemPrompt ? { systemPrompt: params.systemPrompt } : {}),
      ...(params.maxIterations ? { maxIterations: params.maxIterations } : {}),
      ...(params.attachments
        ? { attachments: params.attachments as ReadonlyArray<UserPromptAttachment> }
        : {}),
    };

    // Drive the turn in the background inside the per-turn scope. Events reach
    // clients via the log broadcast, so we only consume the iterable to run it
    // to completion and learn when it's done.
    void this.scope.run({ client, turnId }, async () => {
      let error: string | undefined;
      try {
        for await (const _event of this.session.runTurn(params.prompt, opts)) {
          void _event;
        }
      } catch (err) {
        error = err instanceof Error ? err.message : String(err);
      } finally {
        this.turnControllers.delete(turnId);
        client.turns.delete(turnId);
        // The whole post-turn body runs in a guard: this turn is driven by a
        // DETACHED promise (`void this.scope.run`), so anything that throws
        // synchronously here — e.g. session.getInfo() inside broadcastInfo()
        // throwing on a half-torn-down session — would reject the detached
        // promise as an UNHANDLED rejection (process-crashing under Node's
        // default policy), after the controllers map was already cleaned. The
        // turn.complete is recoverable; a crash isn't. Log and move on.
        try {
          // LOG COMPLETENESS: a turn can stream assistant text (assistant_chunk
          // events) yet never SEAL it with an assistant_message — e.g. the
          // provider errors or the turn aborts mid-stream after some text landed.
          // The renderer used to paper over this by SYNTHESIZING the missing
          // assistant_message on turn-complete, so that reply existed in NO runner
          // log. Persist a REAL one here (before turn.complete) so the runner log
          // is the complete authoritative history — and it streams to every mirror
          // as a normal event. No-op on the normal sealed path. Awaited so the
          // event is on the wire/disk before clients learn the turn finished.
          await this.sealUnsealedStreamedText(turnId);
          // Before turn.complete, so a queued turn the client starts next
          // cannot begin ahead of the voice conversation spoken during this one.
          await this.handlerCtx.spokenExchanges.flush();
          const completed = { turnId, ...(error ? { error } : {}) };
          for (const observer of this.clients) {
            if (observer.attached) observer.history.turnComplete(completed);
          }
          // A turn may have run registry-mutating tools (provider_add, mcp_add,
          // workflow_create, skill writes, …). Push the fresh snapshot so
          // attached clients (the desktop Settings panel) re-render without an
          // app restart. Once per turn — cheap relative to the turn itself.
          this.broadcastInfo();
        } catch (postErr) {
          this.session.logger.error('runner: post-turn finalization failed', {
            turnId,
            error: postErr instanceof Error ? postErr.message : String(postErr),
          });
        }
      }
    });

    return { turnId };
  }

  private handleAbort(client: ConnectedClient, raw: unknown): Record<string, never> {
    const params = abortParamsSchema.parse(raw);
    const entry = this.turnControllers.get(params.turnId as TurnId);
    if (!entry) return {};
    if (entry.owner !== client) {
      // Cross-client abort is ALLOWED by design: multiple clients (TUI +
      // desktop) deliberately attach to the SAME shared session, so a user
      // aborting their own session's turn from another client is legitimate.
      // The audit's underlying concern - an unauthenticated local process
      // attaching at all - is addressed at the transport layer (0700 socket
      // directory, see unix-socket.ts), not by denying aborts here. We keep
      // an audit trail instead; MOXXY_RUNNER_STRICT_ABORT=1 opts into denial
      // for single-client deployments.
      this.session.logger.warn('cross-client abort', {
        turnId: params.turnId,
        ownerRole: entry.owner?.role ?? 'runner',
        abortingRole: client.role,
      });
      if (process.env.MOXXY_RUNNER_STRICT_ABORT === '1') {
        throw new Error(
          `turn ${params.turnId} was started by '${entry.owner?.role ?? 'runner'}'; cross-client abort denied (MOXXY_RUNNER_STRICT_ABORT=1)`,
        );
      }
    }
    entry.controller.abort('client requested abort');
    return {};
  }

  /**
   * `/new` from any attached client. Aborts every in-flight turn (whoever
   * started it — the wipe is session-global), then clears the conversation at
   * its source, `Session.reset`: its agent ends, and the authoritative log is
   * emptied. The clear cascades: the log's clear listeners broadcast the
   * `session.reset` notification to all attached mirrors (wired in the
   * ctor) and truncate the persistence sidecar's JSONL. An aborted turn may
   * still flush a final event after the wipe; it lands in the fresh log at
   * seq 0+ and is broadcast AFTER the reset notification (single ordered
   * socket), so mirrors stay contiguous either way.
   */
  private async handleSessionReset(): Promise<Record<string, never>> {
    for (const entry of this.turnControllers.values()) {
      entry.controller.abort('session reset');
    }
    await this.session.reset();
    return {};
  }

  /**
   * If this turn streamed assistant text (`assistant_chunk`) that no
   * `assistant_message` ever sealed, append a REAL `assistant_message` to the
   * authoritative log so it persists + replays like any other reply. It
   * accumulates chunk deltas and seals whatever text remains at turn end — so a
   * cleanly sealed reply (the normal path) leaves an empty remainder and this is
   * a no-op.
   *
   * The accumulator resets on BOTH per-iteration boundaries — an
   * `assistant_message` (a reply was sealed) AND a `provider_request` (a fresh
   * provider iteration begins). Resetting on `provider_request` is what scopes
   * the seal to the FINAL iteration: a retryable provider error can abandon a
   * partially-streamed iteration WITHOUT sealing it (the mode loop emits the
   * error and `continue`s), and a later iteration then streams fresh text and
   * may itself end unsealed (a fatal error / abort / max-iterations). Without
   * the `provider_request` reset, the abandoned attempt's chunks would be
   * concatenated INTO the sealed reply ("ABANDONED-final" instead of "final"),
   * durably corrupting authoritative/replayed history. (This is a deliberate
   * improvement over the desktop renderer's old turn-complete synthesis, which
   * accumulated across iterations and had exactly that defect — and which this
   * seal retires.)
   *
   * The append flows through `session.log` → persistence + the broadcast stream,
   * so mirrors ingest it as a normal event and never need to synthesize their
   * own.
   */
  private async sealUnsealedStreamedText(turnId: TurnId): Promise<void> {
    const events = this.session.log.byTurn(turnId);
    if (events.length === 0) return;
    let unsealed = '';
    for (const event of events) {
      if (event.type === 'assistant_message' || event.type === 'provider_request') unsealed = '';
      else if (event.type === 'assistant_chunk') unsealed += event.delta;
    }
    if (!unsealed.trim()) return; // normal sealed path (or no text) — nothing to do
    try {
      await this.session.log.append({
        type: 'assistant_message',
        sessionId: this.session.id,
        turnId,
        source: 'model',
        content: unsealed,
        // The turn ended without the provider sealing the message (error/abort
        // after partial text); record it as a normal completed reply.
        stopReason: 'end_turn',
      });
    } catch {
      // Sealing is best-effort completeness, not correctness-critical: a failed
      // append must not break turn-complete fan-out or abort handling.
    }
  }

  private handleSetResolver(client: ConnectedClient, raw: unknown): Record<string, never> {
    const params = setResolverParamsSchema.parse(raw);
    if (params.permission !== undefined) client.handlesPermission = params.permission;
    if (params.approval !== undefined) client.handlesApproval = params.approval;
    if (params.question === true) {
      client.detachQuestions?.();
      client.detachQuestions = this.session.questions.attachSurface({ envShare: params.envShare === true });
    } else if (params.question === false && client.detachQuestions) {
      client.detachQuestions();
      delete client.detachQuestions;
    }
    return {};
  }

  private async handleQuestionAnswer(raw: unknown): Promise<Record<string, never>> {
    const params = questionAnswerParamsSchema.parse(raw);
    await this.session.questions.answer(params.questionId, params.answers);
    return {};
  }

  /** The session's snapshot plus the turns running now, whoever started them. */
  private info(): SessionInfo {
    return { ...this.session.getInfo(), runningTurns: [...this.turnControllers.keys()] };
  }

  private broadcastInfo(): void {
    this.watchComputerControl();
    const params = { info: this.info() };
    for (const client of this.clients) {
      // An attaching client receives the latest snapshot in its final reply.
      if (client.attached && !client.history.catchingUp) client.peer.notify(RunnerNotification.InfoChanged, params);
    }
  }

  /**
   * A turn run inside the runner — a channel bot hosting it calls
   * `session.runTurn` directly — is registered like a client's turn: attached
   * clients see it running (`SessionInfo.runningTurns`) and may abort it. Turns
   * the server drives for a client already run inside a scope and pass through.
   */
  private trackLocalTurns(): void {
    const runTurn = this.session.runTurn.bind(this.session);
    this.session.runTurn = (prompt, opts = {}) =>
      this.liveScope() ? runTurn(prompt, opts) : this.runLocalTurn(runTurn, prompt, opts);
  }

  private async *runLocalTurn(
    runTurn: Session['runTurn'],
    prompt: string,
    opts: RunTurnOptions,
  ): AsyncIterable<MoxxyEvent> {
    const turnId = opts.turnId ?? newTurnId();
    const controller = new AbortController();
    const signal = opts.signal ? AbortSignal.any([opts.signal, controller.signal]) : controller.signal;
    const byAgent = opts.origin?.kind === 'agent';
    this.turnControllers.set(turnId, { controller, owner: null, byAgent });
    if (!byAgent) this.lastTurnOwner = null;
    this.broadcastInfo();
    try {
      yield* runTurn(prompt, { ...opts, turnId, signal });
    } finally {
      this.turnControllers.delete(turnId);
      try {
        await this.handlerCtx.spokenExchanges.flush();
        this.broadcastInfo();
      } catch (err) {
        this.session.logger.error('runner: post-turn finalization failed', {
          turnId,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }

  // --- resolver routing ----------------------------------------------------

  private installRoutingResolvers(): void {
    const permission: PermissionResolver = {
      name: 'runner-routing',
      check: (call, ctx) => this.resolvePermission(call, ctx),
    };
    this.session.setPermissionResolver(permission);

    const approval: ApprovalResolver = {
      name: 'runner-routing',
      confirm: (req) => this.resolveApproval(req),
    };
    this.session.setApprovalResolver(approval);

    // Redirect any later resolver installs into the fallback slots rather than
    // letting them replace the routing resolver. Without this, a self-hosting
    // TUI mounting after the runner started would overwrite routing, so an
    // attached client's approval prompt would surface on the host TUI.
    this.session.setApprovalResolver = (resolver: ApprovalResolver | null) => {
      this.fallbackApproval = resolver;
    };
    this.session.setPermissionResolver = (resolver: PermissionResolver) => {
      this.fallbackPermission = resolver;
    };
  }

  /**
   * The client turn the current code runs in. Work a client's turn set going
   * keeps that turn's async context after the turn ended (a vendor agent's
   * process, reading on between turns), so a scope whose turn is over is no
   * scope: what runs in it is the runner's own, not that client's.
   */
  private liveScope(): TurnScope | undefined {
    const scope = this.scope.getStore();
    return scope && this.turnControllers.has(scope.turnId) ? scope : undefined;
  }

  /**
   * Where the questions of a turn the agent started by itself go: to the client that gave the agent its
   * work, the one whose turn ran last, or to another that answers them once that one is gone. Undefined
   * for any other turn, and when the work came from the host.
   */
  private agentTurnScope(turnId: string | undefined): TurnScope | undefined {
    const id = turnId === undefined ? undefined : asTurnId(turnId);
    if (!id || !this.lastTurnOwner || !this.turnControllers.get(id)?.byAgent) return undefined;
    const client = this.lastTurnOwner.peer.isClosed
      ? [...this.clients].find((other) => other.handlesPermission && !other.peer.isClosed)
      : this.lastTurnOwner;
    return client && { client, turnId: id };
  }

  /**
   * Tell every client the turn waits for the person, once it does: a client answers a call its session
   * grant covers at once, and that is no wait. Call the returned function when the answer is in.
   */
  private noteWaitForPerson(turnId: TurnId, toolName?: string): () => void {
    const timer = setTimeout(() => {
      this.session.emitTurnActivity({
        sessionId: this.session.id,
        turnId,
        ts: Date.now(),
        phase: 'waiting_approval',
        ...(toolName !== undefined ? { toolName } : {}),
      });
    }, WAIT_NOTICE_DELAY_MS);
    return () => clearTimeout(timer);
  }

  private async resolvePermission(
    call: PendingToolCall,
    ctx: PermissionContext,
  ): Promise<PermissionDecision> {
    const scope = this.liveScope() ?? this.agentTurnScope(ctx.turnId);
    if (scope && scope.client.handlesPermission && !scope.client.peer.isClosed) {
      const answered = this.noteWaitForPerson(scope.turnId, call.name);
      try {
        return await scope.client.peer.request<PermissionDecision>(
          RunnerMethod.PermissionCheck,
          { turnId: scope.turnId, call, ctx },
          // A client can stay socket-connected yet never answer (hung renderer
          // that doesn't drop the link); the turn's signal + a bounded timeout
          // make this fall through to deny instead of stalling the turn forever.
          { signal: this.turnControllers.get(scope.turnId)?.controller.signal, timeoutMs: CLIENT_REQUEST_TIMEOUT_MS },
        );
      } catch {
        // It left while it was asked: a question the agent has of its own goes on to the next client.
        if (scope.client.peer.isClosed && this.agentTurnScope(ctx.turnId)) return this.resolvePermission(call, ctx);
        return { mode: 'deny', reason: 'permission client unavailable' };
      } finally {
        answered();
      }
    }
    return this.fallbackPermission.check(call, ctx);
  }

  private async resolveApproval(request: ApprovalRequest): Promise<ApprovalDecision> {
    const scope = this.liveScope();
    if (scope) {
      if (scope.client.handlesApproval && !scope.client.peer.isClosed) {
        const answered = this.noteWaitForPerson(scope.turnId);
        try {
          return await scope.client.peer.request<ApprovalDecision>(
            RunnerMethod.ApprovalConfirm,
            { turnId: scope.turnId, request },
            { signal: this.turnControllers.get(scope.turnId)?.controller.signal, timeoutMs: CLIENT_REQUEST_TIMEOUT_MS },
          );
        } catch {
          return defaultApproval(request);
        } finally {
          answered();
        }
      }
      // A scoped turn whose client doesn't handle approvals: don't pester an
      // unrelated fallback; take the default option (headless semantics).
      return defaultApproval(request);
    }
    // Unscoped turn (e.g. self-hosting TUI driving the session directly):
    // honour whatever resolver was installed before we wrapped the session.
    if (this.fallbackApproval) return this.fallbackApproval.confirm(request);
    return defaultApproval(request);
  }

  // --- fan-out -------------------------------------------------------------

  private broadcast(method: string, params: unknown): void {
    for (const client of this.clients) {
      if (client.attached && !client.peer.isClosed) client.peer.notify(method, params);
    }
  }
}

function defaultApproval(request: ApprovalRequest): ApprovalDecision {
  return { optionId: request.defaultOptionId ?? request.options[0]?.id ?? '' };
}

/**
 * Start a {@link RunnerServer} for `session`. Binds a unix-socket transport by
 * default (override with `socketPath`, or inject a `transport` for tests).
 */
export async function startRunnerServer(
  session: Session,
  opts: {
    readonly socketPath?: string;
    readonly transport?: TransportServer;
    readonly signInCheckLimitMs?: number;
  } = {},
): Promise<RunnerServer> {
  const transport =
    opts.transport ??
    (await createUnixSocketServer(opts.socketPath ?? runnerSocketPath(), session.logger));
  // DO NOT auto-activate any transcriber at boot. The TUI's
  // useVoiceInput depends on Codex specifically and would throw
  // "another transcriber is active" if we promoted something else
  // first. Active-transcriber selection is a per-client / per-flow
  // concern; the runner's handleTranscribe handles fallback at
  // request time instead.
  return new RunnerServer(session, transport, opts.signInCheckLimitMs);
}
