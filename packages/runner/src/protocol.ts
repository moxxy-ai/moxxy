import { z } from 'zod/v3';
import { questionAnswersSchema } from '@moxxy/sdk';
import type {
  ApprovalDecision,
  ApprovalRequest,
  CommandOutput,
  ComputerControlSnapshot,
  MoxxyEvent,
  PendingToolCall,
  PermissionContext,
  PermissionDecision,
  Principal,
  QuestionAnswers,
  OpenSurfaceResult,
  SessionInfo,
  SurfaceDataMessage,
  SurfaceInfo,
  SurfaceInputMessage,
  SurfaceSize,
  TranscriptionResult,
  ChatContext,
  MentionedChat,
  TriggerOrigin,
  UserPromptAttachment,
} from '@moxxy/sdk';

/**
 * Wire contract between the runner (server) and thin clients. `attach`
 * exchanges versions so an incompatible client fails loudly instead of
 * misbehaving — but compatible skew is TOLERATED (see negotiation rule below).
 *
 * Versioning rule (two knobs):
 *   - {@link RUNNER_PROTOCOL_VERSION} is bumped on ANY protocol change
 *     (additive or breaking). It identifies "what this build speaks".
 *   - {@link MIN_COMPATIBLE_PROTOCOL_VERSION} is bumped ONLY on a BREAKING
 *     change — one that removes/renames a method or alters an existing
 *     method's params/result shape so an older peer would misbehave. It is
 *     the lowest CLIENT version whose CORE session protocol this server can
 *     still serve correctly.
 *
 * The handshake then accepts any client `>= MIN_COMPATIBLE_PROTOCOL_VERSION`
 * (Part A — tolerant negotiation): a NEWER client just won't call methods this
 * (older) server lacks, and an OLDER-but-still-compatible client never used the
 * methods this server added. Only a `< MIN_COMPATIBLE` client is genuinely
 * incompatible — that's the sole hard "mismatch". The server returns its OWN
 * version in {@link AttachResult.protocolVersion} so the client can gate
 * version-specific methods (e.g. the v4 builder family) and degrade gracefully
 * against an older runner instead of hitting a raw method-not-found.
 *
 * v2: adds mcp.* and workflow.* method families so a thin client can drive
 * the MCP-server admin + workflows panels remotely. Both families degrade
 * cleanly when the corresponding plugin isn't loaded on the runner — the
 * server returns an empty list / `null` rather than throwing. (Additive.)
 *
 * v3: adds `session.reset` (request) + `session.reset` (notification) so
 * `/new` clears the runner's authoritative log — not just a client's local
 * mirror — and every attached mirror clears in lockstep. Without it, a
 * mirror-only clear desyncs seq-contiguous `ingest` and the mirror silently
 * rejects every subsequent event. (Additive.)
 *
 * v4: adds the workflow *builder* method family (`workflow.validateDraft`,
 * `workflow.save`, `workflow.getRun`) so a thin client (TUI / desktop's
 * RemoteSession) can drive the visual builder remotely. Like the other
 * workflow.* methods they degrade cleanly: the server throws a clear "not
 * supported" error when the workflows plugin (or its builder slice) is absent.
 * (Additive — a v3 server simply lacks these three methods; a v4 client gates
 * them on the server's reported version, see {@link AttachResult}.)
 *
 * v5: adds `workflow.resume` so a thin client can answer a paused workflow's
 * `awaitInput` question and drive the run to completion (the human-in-the-loop
 * resume path). Like the rest of the workflow.* family it degrades cleanly: a
 * server whose workflows view predates resume throws a clear "not supported"
 * error, and a v5 client capability-gates the call on the server's reported
 * version (see {@link AttachResult}) so a v5 desktop attached to a v4 CLI gets
 * an actionable "update the CLI" message instead of a raw method-not-found.
 * (Additive — a v4 server simply lacks this one method.)
 *
 * v6: two additive changes.
 *   - `runTurn` accepts an optional client-supplied `turnId`, echoed onto every
 *     event of the turn. The desktop pre-mints a turn id per renderer request,
 *     and its per-turn event filters (skill-generation preview, turn hiding)
 *     only work when the runner's events actually carry that id. An older
 *     server ignores the field (zod strips unknown keys) and mints its own id —
 *     the reply still returns the AUTHORITATIVE id, so a v6 client on a v5
 *     server degrades to the old behavior instead of breaking.
 *   - `attach` accepts an optional `replay` param ('full' | 'none' |
 *     { tail: N }, default 'full') and the server sends a `replay.start`
 *     notification ({ fromSeq }) before the replay loop so the client can
 *     rebase its mirror to the first replayed seq. Lets the desktop skip the
 *     full-history replay (its renderer history comes from the NDJSON chat
 *     log, not the mirror). An older server ignores the param and replays in
 *     full from seq 0 without `replay.start` — still correct, just slower.
 *
 * v7: three additive provider-management methods backing the desktop's
 * interactive Settings → Providers tab.
 *   - `provider.setEnabled` toggles a provider on/off in the live registry
 *     (disable refuses the ACTIVE provider) and persists the flag to
 *     `plugins.provider.items.<name>.enabled` in ~/.moxxy/config.yaml so the
 *     next boot's activation walk skips it.
 *   - `provider.refreshReady` re-probes every registered provider's
 *     credentials via the session's credential resolver and replaces
 *     `readyProviders` — so a key saved to the vault flips the readiness dot
 *     without a runner restart.
 *   - `provider.configure` patches a STORED (runtime-registered) provider's
 *     entry through the session's optional `providerAdmin` view (live
 *     re-register + unified-config persist (plugins.provider.items)); it throws a clear "not
 *     supported" error when the provider-admin plugin isn't wired.
 *   The server also broadcasts `info.changed` after every completed turn —
 *   a turn may have run registry-mutating tools (provider_add, mcp_add,
 *   workflow_create, …), and attached clients (the desktop Settings panel)
 *   re-render from that push instead of requiring an app restart. A v7
 *   client gates the new methods on the server's reported version.
 *
 * v8: adds the `surface.*` method family + the `surface.data` notification,
 * backing the desktop's agentic surfaces (an embedded shared terminal, an
 * in-window browser). A surface is a runner-owned interactive resource (a PTY,
 * a Playwright page) that the agent's tools and a thin client drive together:
 *   - `surface.list` enumerates the available kinds + availability.
 *   - `surface.open` opens (or attaches to the shared) instance for a kind and
 *     returns a catch-up snapshot; the server starts broadcasting that
 *     instance's frames as `surface.data` notifications.
 *   - `surface.input` / `surface.resize` relay a viewer's keystrokes / mouse /
 *     navigate / viewport changes back to the instance.
 *   - `surface.close` detaches one instance.
 *   All degrade cleanly when no surface plugin is loaded: `surface.list`
 *   returns `[]` and `surface.open` throws a clear "no surface" error. A v8
 *   client gates the family on the server's reported version.
 *
 * v9: adds `session.setReasoning` — sets the session's reasoning/thinking
 * effort live (`off` | `low` | `medium` | `high`), mirroring the CLI's proven
 * `config.context.reasoning` path: the handler maps the level onto
 * `session.reasoning`, which `run-turn` forwards to each turn's ModeContext and
 * on to the provider (honored only by models that advertise `supportsReasoning`,
 * gated in collectProviderStream). Backs the desktop's Settings → Providers
 * reasoning-effort selector. A v9 client gates the method on the server's
 * reported version. (Additive — a v8 server simply lacks this one method.)
 *
 * v10: adds `session.loadHistory` — a paged reader over the runner's
 * AUTHORITATIVE event history (params `{ before, limit }`, result
 * `{ events, prevCursor }`). It backs the desktop's dual-history retirement:
 * the renderer will read transcript history from the runner instead of its own
 * NDJSON chat store. Paging is newest-first — `before: null` is the newest page;
 * `prevCursor` is the cursor to pass for the next OLDER page (`null` once the
 * start of history is reached). The handler serves a page out of the runner's
 * in-memory log when it reaches seq 0, else falls through to a paged JSONL
 * reader so it works even when the whole log isn't in memory. A v10 client gates
 * the method on the server's reported version (see {@link AttachResult}) so a
 * newer desktop attached to an OLDER runner gets a clear "update the CLI" error
 * — which the renderer CATCHES to fall back to its existing NDJSON path, so no
 * transcript ever goes blank. (Additive — a v9 server simply lacks this one
 * method.)
 *
 * v11: `attach` accepts an optional `principal`, the identity the connection
 * acts on behalf of. The runner stamps it onto every event that connection
 * causes, so a shared session attributes each client's work instead of
 * collapsing them into one anonymous stream, and an audit sink downstream gets
 * self-attributing records. Older clients simply omit it and their events stay
 * unattributed, exactly as before. (Additive: a v10 server ignores the key.)
 *
 * v12: adds session-owned `computer.snapshot` and `computer.control` human
 * controls. The optional service does not affect ordinary chat. Clients gate
 * these methods on the negotiated server version.
 *
 * Every change v1→v12 has been ADDITIVE, so MIN_COMPATIBLE stays at 1: today's
 * server can serve any client back to v1, and any client v1+ can attach. Bump
 * MIN_COMPATIBLE to N only when landing a breaking change at version N.
 */
/** v13: durable workflow approvals and scoped Computer Use approval-focus handshake (additive). */
/** v14: workflow run results distinguish cancellation from failures (additive; ok remains false). */
/** v15: explicit workflow deletion, including schedule retirement. */
/** v16: synthesis requests can be cancelled while the runner is generating audio. */
/** v17: synthesis results may include the provider's token usage totals (field since removed; results carry audio only). */
/** v18: synthesis usage may identify counts estimated from text and audio duration (removed with v17's field). */
/** v19: runTurn accepts an optional custom-model context window for compaction. */
/** v20: `session.recordExchange` appends a spoken exchange produced outside the agent loop (additive). */
/** v21: `session.setAutoApprove` switches the conversation's auto-approve; `SessionInfo.autoApprove` reports it (additive). */
/** v22: `SessionInfo.runningTurns` lists every running turn, including one a channel bot runs inside the runner, and `abort` reaches such a turn (additive). */
/** v23: `computer.changed` pushes a session's Computer Use turns after every change, and `computer.control` accepts `takeover` (additive). */
/** v24: `session.setFast` switches the provider's faster tier; `SessionInfo` reports `fast` and `reasoningEffort` (additive). */
/** v25: `SessionInfo.defaultModel` reports the model a turn runs on when it names none (additive). */
/**
 * v26: events and history pages reach clients with large attachment bytes left
 * out (`content: ''` + `omittedBytes`), and `session.readAttachment` reads them
 * back in bounded slices (additive: older clients just see the size).
 */
/** v27: `setResolver` takes `question` (this client shows Questions) and `question.answer` answers one (additive). */
/**
 * v28: `ProviderInfo.agentCli` reports each agent connection's CLI (missing,
 * update required/available, current), with the file checked and where it
 * came from (`path`, `origin`), pushed by `info.changed` whenever it changes;
 * `provider.checkAgents` checks every one again now (additive).
 */
/**
 * v29: `SessionInfo.backgroundWork` lists what the agent of an agent
 * connection runs in the background now, pushed by `info.changed`;
 * `session.stopBackgroundWork` stops one of them (additive).
 */
/** v30: `ProviderInfo.starterModel` names the light model a new conversation starts on while no default is chosen (additive). */
/** v31: `SessionInfo.scheduledWakeups` lists when the agent of an agent connection set itself to come back, pushed by `info.changed` (additive). */
/**
 * v32: `permission.addAllow` takes `inputEquals`, an "Always allow" saved for
 * exactly one request (additive; a client never sends it to an older runner,
 * which would drop it and save the whole tool).
 */
/**
 * v33: no wire change. The local voice is now Supertonic (`local-supertonic`),
 * whose model and native plugin ship only with the full app, so this bump sends
 * every older desktop through the installer instead of a JS hot-update.
 */
/**
 * v34: `provider.closeAgentSessions` ends the live sessions of one agent
 * connection before the desktop signs it out, so a running agent cannot keep
 * the old account and save it back (additive).
 */
/** v35: question.shareEnv privately saves a value for a pending vault request. */
/** v36: the native Clerk callback bridge ships in the immutable desktop bootstrap, requiring a full installer. */
/** v37: the chat's agent's own MCP servers Moxxy also has, the person's pick of copy, a test of a saved Moxxy entry, and adding an entry by hand. */
/**
 * v38: no wire change. A new picture is now kept in a file beside the session
 * log (`<id>.media/`) and the log line names it; a runner from before reads such
 * a line as one without a picture. This bump sends every older desktop through
 * the installer, so the app it falls back to reads those files too.
 */
/**
 * v41: share_work can request a versioned decision. An analysis turn
 * uses a single tool-free request. Older runners must not run those turns.
 * v40: chats.shareWork starts shared work. runTurn carries quoted contexts
 * with their source turn and the workId of a step or report.
 * v39: chats of one workspace talk to each other. `runTurn` carries the turn's
 * `origin` (a message from another chat is recorded as such), `setResolver`
 * takes `chats`, and the runner asks that client to list chats
 * (`chats.list`) and to deliver a message (`chats.message`) for the
 * `list_chats` / `message_chat` tools it offers once such a client attached.
 * Additive: an older runner ignores `origin` and `chats`.
 */
export const RUNNER_PROTOCOL_VERSION = 41;

/**
 * Lowest client protocol version this build's CORE session protocol is
 * compatible with. The handshake rejects only clients BELOW this. Since every
 * change through v6 was purely additive, this is 1 — bump it (to the new
 * version) the moment a genuinely BREAKING protocol change lands, and never
 * before. See the versioning rule in the module doc above.
 */
export const MIN_COMPATIBLE_PROTOCOL_VERSION = 1;

/** Request methods. Client->server unless noted. */
export const RunnerMethod = {
  /** client->server: handshake; returns the initial info snapshot. */
  Attach: 'attach',
  /** client->server: re-fetch the registry snapshot. */
  GetInfo: 'getInfo',
  ComputerSnapshot: 'computer.snapshot',
  ComputerControl: 'computer.control',
  /** client->server: start a turn; returns its turnId. Events stream separately. */
  RunTurn: 'runTurn',
  /** client->server: abort an in-flight turn. */
  Abort: 'abort',
  /**
   * client->server: `/new` — abort every in-flight turn, clear the runner's
   * authoritative event log (and, via the log's clear listeners, truncate
   * the persisted session JSONL so `--resume` can't resurrect the wiped
   * history). The runner broadcasts the `session.reset` notification to ALL
   * attached clients so every mirror clears in lockstep.
   */
  SessionReset: 'session.reset',
  /**
   * client->server: page the runner's authoritative event history (v10).
   * `{ before, limit }` → `{ events, prevCursor }`, newest-first. Backs the
   * desktop dual-history retirement; a v10 client gates it on the server's
   * reported version and falls back to its NDJSON store against an older runner.
   */
  SessionLoadHistory: 'session.loadHistory',
  /**
   * client->server: read one slice of an attachment whose bytes were left out
   * of the client's copy of an event (v26). `{ seq, index, offset }` →
   * `{ data, total }`; repeat with `offset += data.length` until `total`.
   */
  SessionReadAttachment: 'session.readAttachment',
  /**
   * client->server: append a conversation exchange that happened outside the
   * agent loop (v20) — e.g. a GPT-Live voice turn — as one ordinary turn, so
   * every mirror renders it and later agent turns see it as context.
   * `{ userText?, assistantText? }` → `{ turnId }`. Runs no model and no tools.
   * Spoken while a turn runs, it is appended once that turn is over (before its
   * `turn.complete`), so it never lands inside the running turn's context.
   */
  SessionRecordExchange: 'session.recordExchange',
  /**
   * client->server: switch the conversation's auto-approve (v21). Shared by
   * every client of the session; the change arrives as an `info.changed`.
   */
  SessionSetAutoApprove: 'session.setAutoApprove',
  /**
   * client->server: stop one work the agent runs in the background (v29);
   * the list without it arrives as an `info.changed`.
   */
  SessionStopBackgroundWork: 'session.stopBackgroundWork',
  /** client->server: declare which resolvers this client will answer. */
  SetResolver: 'setResolver',
  /** client->server: answer an open Question the session recorded (v27). */
  QuestionAnswer: 'question.answer',
  QuestionShareEnv: 'question.shareEnv',
  /** client->server: switch the active mode. */
  ModeSetActive: 'mode.setActive',
  /** client->server: set the session's reasoning/thinking effort (v9). */
  SessionSetReasoning: 'session.setReasoning',
  /** client->server: switch the provider's faster tier for the session (v24). */
  SessionSetFast: 'session.setFast',
  /** client->server: switch the active provider (server resolves credentials). */
  ProviderSetActive: 'provider.setActive',
  /** client->server: enable/disable a provider (v7; persists to the config manifest). */
  ProviderSetEnabled: 'provider.setEnabled',
  /** client->server: re-probe every provider's credentials → readyProviders (v7). */
  ProviderRefreshReady: 'provider.refreshReady',
  /** client->server: check every agent connection's CLI again, asking the vendors' registry anew (v28). */
  ProviderCheckAgents: 'provider.checkAgents',
  ProviderCloseAgentSessions: 'provider.closeAgentSessions',
  /** client->server: patch a stored (runtime-registered) provider's config (v7). */
  ProviderConfigure: 'provider.configure',
  /** client->server: persist an allow-always permission rule. */
  PermissionAddAllow: 'permission.addAllow',
  /** client->server: run a registered slash command on the runner. */
  CommandRun: 'command.run',
  /** client->server: transcribe audio using the runner's active transcriber. */
  Transcribe: 'transcribe',
  /** client->server: synthesize text to audio using the runner's active synthesizer. */
  Synthesize: 'synthesize',
  /** client->server: cancel an in-flight synthesizer request (v16). */
  CancelSynthesize: 'synthesize.cancel',
  /** client->server: list every MCP server the runner knows about. */
  McpListServers: 'mcp.listServers',
  /** client->server: enable an MCP server + attach its tools. */
  McpEnableAndAttach: 'mcp.enableAndAttach',
  /** client->server: detach an MCP server. */
  McpDetach: 'mcp.detach',
  /** client->server: the chat's agent's own MCP servers that Moxxy also has, and which copy new chats use (null: no such agent). */
  McpSources: 'mcp.sources',
  /** client->server: pick Moxxy's copy or the agent's own of one MCP server for new chats with any agent. */
  McpSetSource: 'mcp.setSource',
  /** client->server: connect to a saved Moxxy MCP entry once and count its tools. */
  McpTestServer: 'mcp.testServer',
  /** client->server: add an MCP server the person entered (secrets as `${vault:NAME}`): test it, save it, make its tools callable. */
  McpAddServer: 'mcp.addServer',
  /** client->server: list all workflows registered on the runner. */
  WorkflowList: 'workflow.list',
  /** client->server: enable/disable a workflow. */
  WorkflowSetEnabled: 'workflow.setEnabled',
  WorkflowDelete: 'workflow.delete',
  /** client->server: run a workflow now. */
  WorkflowRun: 'workflow.run',
  /** client->server: validate a draft workflow YAML (builder). */
  WorkflowValidateDraft: 'workflow.validateDraft',
  /** client->server: persist a workflow from full YAML (builder). */
  WorkflowSave: 'workflow.save',
  /** client->server: fetch one saved workflow as canonical YAML (builder). */
  WorkflowGetRun: 'workflow.getRun',
  /**
   * client->server: answer a paused workflow's `awaitInput` question and resume
   * the run (human-in-the-loop). v5 — the client gates this on the server's
   * reported version so an older runner returns an actionable error.
   */
  WorkflowResume: 'workflow.resume',
  WorkflowApprovals: 'workflow.approvals',
  ComputerApprovalFocus: 'computer.approvalFocus',
  /** client->server: list available surface kinds + availability (v8). */
  SurfaceList: 'surface.list',
  /** client->server: open (or attach to the shared) surface instance (v8). */
  SurfaceOpen: 'surface.open',
  /** client->server: relay a viewer input message to an open surface (v8). */
  SurfaceInput: 'surface.input',
  /** client->server: resize an open surface's viewport (v8). */
  SurfaceResize: 'surface.resize',
  /** client->server: detach an open surface instance (v8). */
  SurfaceClose: 'surface.close',
  /** server->client: ask this client to decide a tool-call permission. */
  PermissionCheck: 'permission.check',
  /** server->client: ask this client to confirm an approval checkpoint. */
  ApprovalConfirm: 'approval.confirm',
  /** server->client: list the chats the turn's chat can write to (v39). */
  ChatsList: 'chats.list',
  /** server->client: deliver a message to another chat (v39). */
  ChatsMessage: 'chats.message',
  /** server->client: start a shared work whose steps other chats do (v40). */
  ChatsShareWork: 'chats.shareWork',
} as const;
export type RunnerMethod = (typeof RunnerMethod)[keyof typeof RunnerMethod];

/** Notification methods (no reply). All server->client. */
export const RunnerNotification = {
  /** A new event was appended to the log. */
  Event: 'event',
  /** A turn finished (cleanly or with an error). */
  TurnComplete: 'turn.complete',
  /** The registry snapshot changed (plugin reload, mode switch, …). */
  InfoChanged: 'info.changed',
  /**
   * The runner's event log was reset (`/new` from any client, or a
   * self-hosting channel clearing the local log directly). Mirrors MUST
   * clear: post-reset events restart at seq 0, which a seq-contiguous
   * mirror only accepts from an empty log.
   */
  SessionReset: 'session.reset',
  /**
   * Sent once, immediately before the attach-time replay loop (v6): the
   * first seq this connection will replay/stream. The client rebases its
   * (empty) mirror to `fromSeq` so a partial replay (`replay: 'none'` /
   * `{ tail }`) ingests contiguously instead of dropping every event.
   */
  ReplayStart: 'replay.start',
  /**
   * One outbound frame from an open surface (PTY bytes, a browser frame, a
   * url/title update). Multiplexed by `surfaceId`; the client routes it to the
   * matching pane. Broadcast to every attached client — a client that hasn't
   * opened that surface simply ignores frames it has no pane for (v8).
   */
  SurfaceData: 'surface.data',
  /**
   * The session's Computer Use turns changed (state, cursor, target). Carries
   * every turn of the session, so a client replaces what it showed (v23).
   */
  ComputerChanged: 'computer.changed',
} as const;
export type RunnerNotification = (typeof RunnerNotification)[keyof typeof RunnerNotification];

// ---------------------------------------------------------------------------
// Request params / results
// ---------------------------------------------------------------------------

/**
 * How much history `attach` replays into the client's mirror (v6).
 *   - 'full' (default): everything from seq 0 — the TUI / `moxxy attach` path.
 *   - 'none': nothing — the desktop path, whose renderer history comes from
 *     its own NDJSON chat log; only live events stream after attach.
 *   - { tail: N }: the last N events — enough recent context for a mirror
 *     without paying for the whole conversation.
 * The server announces the chosen start seq via the `replay.start`
 * notification so the client can rebase its mirror before ingesting.
 */
export type AttachReplay = 'full' | 'none' | { readonly tail: number };

export interface AttachParams {
  readonly protocolVersion: number;
  /** Channel role attaching (e.g. 'tui', 'telegram') - informational/logging. */
  readonly role: string;
  /** Replay events from this seq on attach so a late client sees history. */
  readonly sinceSeq?: number;
  /** Replay policy (v6). Older servers strip the key and replay in full. */
  readonly replay?: AttachReplay;
  /**
   * Identity this connection acts on behalf of (v11). The runner stamps it onto
   * every event the connection causes, so a shared session records WHICH client
   * did what instead of collapsing them all into one anonymous stream.
   *
   * Client-asserted, and only ever as trustworthy as the transport: over the
   * 0600 unix socket the peer is already the same local user, so `os` is a
   * statement of fact. A network-facing client must not be believed on this
   * without its own authentication, which is why {@link Principal.issuer}
   * travels with the id.
   */
  readonly principal?: Principal;
}
export interface AttachResult {
  readonly sessionId: string;
  readonly protocolVersion: number;
  readonly info: SessionInfo;
}

export interface RunTurnParams {
  readonly prompt: string;
  readonly model?: string;
  /** User-supplied context-window estimate for a custom model. */
  readonly contextWindow?: number;
  readonly systemPrompt?: string;
  readonly maxIterations?: number;
  readonly attachments?: ReadonlyArray<UserPromptAttachment>;
  /**
   * Client-supplied turn id (v6). When present the server runs the turn under
   * THIS id (so the client's per-turn event filters match) instead of minting
   * one; it must be unique — the server rejects an id already in flight.
   */
  readonly turnId?: string;
  /** Where the turn came from, e.g. another chat (v39). Absent: the person wrote it. */
  readonly origin?: TriggerOrigin;
  /** Chats of the workspace the person pointed to in this message (v39). */
  readonly chats?: ReadonlyArray<MentionedChat>;
  /** Parts of other chats the person took into this message (v40). */
  readonly contexts?: ReadonlyArray<ChatContext>;
}
export interface RunTurnResult {
  readonly turnId: string;
}

export interface AbortParams {
  readonly turnId: string;
}

export interface SetResolverParams {
  /** This client will answer `permission.check` for the turns it owns. */
  readonly permission?: boolean;
  /** This client will answer `approval.confirm` for the turns it owns. */
  readonly approval?: boolean;
  /** This client shows the session's Questions and can answer them (v27). */
  readonly question?: boolean;
  readonly envShare?: boolean;
  /** This client delivers messages between chats (v39): the runner offers the chat tools. */
  readonly chats?: boolean;
}

/** Params for `chats.list` (server->client, v39). */
export interface ChatsListParams {
  readonly turnId: string;
}

/** Params for `chats.message` (server->client, v39). */
export interface ChatsMessageParams {
  readonly turnId: string;
  /** The chat to write to: its id, or its name when only one chat has it. */
  readonly chat: string;
  readonly message: string;
}

/** One step of a shared work, as the leading chat plans it. */
export interface ShareWorkStep {
  readonly title: string;
  readonly why?: string;
  /** The chat that does it (id or exact name); none lets the client pick. */
  readonly chat?: string;
  /** The person named this chat for this step. */
  readonly chosenByPerson?: boolean;
  /** Numbers (from 1) of earlier steps whose results it needs. */
  readonly after?: ReadonlyArray<number>;
}

/** Params for `chats.shareWork` (server->client, v40). */
export interface ChatsShareWorkParams {
  readonly outcome?: 'decision';
  readonly turnId: string;
  readonly title: string;
  readonly steps: ReadonlyArray<ShareWorkStep>;
}

/** A shared work that started: its steps and the chat each went to. */
export interface SharedWorkStarted {
  readonly workId: string;
  readonly title: string;
  readonly steps: ReadonlyArray<{ readonly title: string; readonly chatId: string; readonly chatName: string }>;
}

/** What the client says back to a chat tool, for the model to read. */
export interface ChatsAnswer {
  readonly text: string;
  /** Set when the message went out: what the transcript draws as a sent message. */
  readonly delivered?: ChatDelivery;
  /** Set when a shared work started: what the transcript draws as its card. */
  readonly work?: SharedWorkStarted;
}

/** A message that left for another chat. */
export interface ChatDelivery {
  readonly messageId: string;
  readonly chatId: string;
  readonly chatName: string;
  /** True when the other chat was busy and the message waits in its queue. */
  readonly queued: boolean;
}

/** The client side of the chat tools: lists chats and delivers messages. */
export interface ChatsResolver {
  list(request: ChatsListParams): Promise<ChatsAnswer>;
  message(request: ChatsMessageParams): Promise<ChatsAnswer>;
  /** Start a shared work; a client without it cannot share work. */
  shareWork?(request: ChatsShareWorkParams): Promise<ChatsAnswer>;
}

/** Params for `question.answer` (v27). */
export interface QuestionAnswerParams {
  readonly questionId: string;
  readonly answers: QuestionAnswers;
}

export interface ModeSetActiveParams {
  readonly name: string;
}

/** Reasoning-effort levels accepted by `session.setReasoning` (v9). `off` clears
 *  the preference (no reasoning requested); the others map to
 *  `session.reasoning = { effort }`, the CLI's proven `config.context.reasoning`
 *  shape. */
export type ReasoningEffortLevel = 'off' | 'low' | 'medium' | 'high' | 'xhigh';
export interface SessionSetReasoningParams {
  readonly effort: ReasoningEffortLevel;
}

/** Params for `session.setFast` (v24). */
export interface SessionSetFastParams {
  readonly enabled: boolean;
}

/**
 * Params for `session.loadHistory` (v10). `before` is a `seq` cursor: `null`
 * requests the NEWEST page; a number requests the page of events strictly OLDER
 * than that seq (pass a prior result's `prevCursor` to step back). `limit`
 * bounds the page size in RAW events (see {@link SessionLoadHistoryResult}).
 */
export interface SessionLoadHistoryParams {
  readonly before: number | null;
  readonly limit: number;
}
/**
 * Result of `session.loadHistory` (v10). `events` is one page in ascending
 * `seq` order (oldest-first within the page). `prevCursor` is the cursor to
 * pass as `before` for the NEXT older page — the seq of this page's oldest
 * event — or `null` once the start of history is reached (no older page).
 *
 * `events` is the RAW authoritative log: it includes non-rendered events
 * (e.g. `assistant_chunk` deltas, `provider_request`/`provider_response`
 * bookends), and `limit` counts those too. So a page of `limit` raw events can
 * project to far fewer rendered messages — the renderer filters with
 * `isRenderedEvent` and keeps paging until it has enough RENDERED events
 * ("page-until-K-rendered"), rather than assuming one page == K messages.
 */
export interface SessionLoadHistoryResult {
  readonly events: ReadonlyArray<MoxxyEvent>;
  readonly prevCursor: number | null;
}

/** Params for `session.readAttachment` (v26): attachment `index` of event `seq`, from `offset` characters. */
export interface SessionReadAttachmentParams {
  readonly seq: number;
  readonly index: number;
  readonly offset: number;
}

/** Params for `session.recordExchange` (v20). At least one side carries text. */
export interface SessionRecordExchangeParams {
  readonly userText?: string;
  readonly assistantText?: string;
}
export interface SessionRecordExchangeResult {
  readonly turnId: string;
}

/** Params for `session.setAutoApprove` (v21). */
export interface SessionSetAutoApproveParams {
  readonly enabled: boolean;
}

/** Params for `session.stopBackgroundWork` (v29). */
export interface SessionStopBackgroundWorkParams {
  readonly workId: string;
}

/** Result of `session.stopBackgroundWork`: `false` when the agent runs no such work. */
export interface SessionStopBackgroundWorkResult {
  readonly stopped: boolean;
}

export interface ProviderSetActiveParams {
  readonly name: string;
  readonly config?: Record<string, unknown>;
}

export interface PermissionAddAllowParams {
  readonly name: string;
  readonly reason?: string;
  readonly inputEquals?: Readonly<Record<string, unknown>>;
}

export interface CommandRunParams {
  readonly name: string;
  readonly args: string;
  readonly channel: string;
}
export type CommandRunResult = CommandOutput;

export interface TranscribeParams {
  /** Base64-encoded audio bytes (JSON-safe transport of the binary). */
  readonly audio: string;
  readonly mimeType?: string;
  readonly language?: string;
  readonly prompt?: string;
}
export type TranscribeResult = TranscriptionResult;

export interface McpEnableAndAttachParams {
  readonly name: string;
}
export interface McpDetachParams {
  readonly name: string;
}

export interface WorkflowSetEnabledParams {
  readonly name: string;
  readonly enabled: boolean;
}
export interface WorkflowRunParams {
  readonly name: string;
}
export interface WorkflowValidateDraftParams {
  readonly yaml: string;
}
export interface WorkflowValidateDraftResult {
  readonly ok: boolean;
  readonly errors: ReadonlyArray<string>;
}
export interface WorkflowSaveParams {
  readonly yaml: string;
  readonly previousName?: string;
}
export interface WorkflowSaveResult {
  readonly name: string;
  readonly scope: string;
  readonly path: string;
}
export interface WorkflowGetRunParams {
  readonly name: string;
}
export interface WorkflowGetRunResult {
  readonly name: string;
  readonly scope: string;
  readonly path: string;
  readonly yaml: string;
}
export interface WorkflowResumeParams {
  /** The paused run's id (from the `workflow_paused` event / run result). */
  readonly runId: string;
  /** The operator's reply, fed into the paused step's child agent. */
  readonly reply: string;
}
export interface WorkflowResumeResult {
  readonly ok: boolean;
  readonly output: string;
  readonly error?: string;
  readonly steps: ReadonlyArray<{ readonly id: string; readonly status: string; readonly error?: string }>;
  /** `paused` when the run pauses AGAIN at a later awaitInput step. */
  readonly status?: 'completed' | 'paused' | 'failed' | 'cancelled';
  readonly runId?: string;
}

// Surfaces (v8). Open/relay shape mirrors the SDK's SurfaceHost.
export type SurfaceListResult = ReadonlyArray<SurfaceInfo>;
export interface SurfaceOpenParams {
  readonly kind: string;
}
export type SurfaceOpenResult = OpenSurfaceResult;
export interface SurfaceInputParams {
  readonly surfaceId: string;
  readonly message: SurfaceInputMessage;
}
export interface SurfaceResizeParams {
  readonly surfaceId: string;
  readonly size: SurfaceSize;
}
export interface SurfaceCloseParams {
  readonly surfaceId: string;
}
/** One `surface.data` notification: a frame from an open surface instance. */
export interface SurfaceDataNotification {
  readonly data: SurfaceDataMessage;
}

export interface PermissionCheckParams {
  readonly turnId: string;
  readonly call: PendingToolCall;
  readonly ctx: PermissionContext;
}
export type PermissionCheckResult = PermissionDecision;

export interface ApprovalConfirmParams {
  readonly turnId: string;
  readonly request: ApprovalRequest;
}
export type ApprovalConfirmResult = ApprovalDecision;

// ---------------------------------------------------------------------------
// Notification payloads
// ---------------------------------------------------------------------------

export interface EventNotification {
  readonly event: MoxxyEvent;
}
export interface TurnCompleteNotification {
  readonly turnId: string;
  readonly error?: string;
}
export interface InfoChangedNotification {
  readonly info: SessionInfo;
}
export interface ComputerChangedNotification {
  readonly turns: ReadonlyArray<ComputerControlSnapshot>;
}
export interface ReplayStartNotification {
  /** First seq this connection replays/streams; the mirror rebases to it. */
  readonly fromSeq: number;
}

// ---------------------------------------------------------------------------
// Inbound validation (control plane). The runner validates client->server
// request params before acting on them; large opaque payloads (events, info
// snapshots) ride through as typed pass-throughs since the transport already
// JSON round-trips them and they originate from our own server.
// ---------------------------------------------------------------------------

const attachmentSchema = z
  .object({
    kind: z.string(),
    content: z.string(),
    name: z.string().optional(),
    mediaType: z.string().optional(),
  })
  .passthrough();

/**
 * Trust-boundary schema for an attaching client's asserted identity (v11).
 * Bounded on every field: this crosses a socket and lands verbatim in the event
 * log, so an unbounded id or an unbounded claims bag would let a client bloat
 * every persisted event. Unknown keys are stripped rather than passed through.
 */
export const principalSchema = z.object({
  id: z.string().min(1).max(256),
  kind: z.union([z.literal('human'), z.literal('service')]),
  issuer: z.string().min(1).max(64),
  displayName: z.string().max(256).optional(),
  claims: z.record(z.string().max(64), z.string().max(1024)).optional(),
});

export const attachParamsSchema = z.object({
  protocolVersion: z.number(),
  role: z.string(),
  sinceSeq: z.number().int().nonnegative().optional(),
  replay: z
    .union([
      z.literal('full'),
      z.literal('none'),
      z.object({ tail: z.number().int().positive() }),
    ])
    .optional(),
  principal: principalSchema.optional(),
});

export const runTurnParamsSchema = z.object({
  prompt: z.string(),
  model: z.string().optional(),
  contextWindow: z.number().int().positive().max(10_000_000).optional(),
  systemPrompt: z.string().optional(),
  maxIterations: z.number().int().positive().optional(),
  attachments: z.array(attachmentSchema).optional(),
  // Bounded like the other id-bearing params so a hostile client can't stuff
  // an arbitrary blob into every event of the turn.
  turnId: z.string().min(1).max(120).optional(),
  origin: z
    .object({
      kind: z.enum(['webhook', 'schedule', 'workflow', 'checkpoint', 'voice', 'agent', 'chat', 'work']),
      name: z.string().max(500),
      workId: z.string().max(200).optional(),
      analysis: z.boolean().optional(),
      chat: z
        .object({
          sessionId: z.string().min(1).max(256),
          role: z.enum(['request', 'reply']),
          conversationId: z.string().min(1).max(256),
          hop: z.number().int().min(0).max(1000),
          messageId: z.string().min(1).max(256),
          outcome: z.enum(['answered', 'no-answer', 'unread']).optional(),
        })
        .optional(),
    })
    .optional(),
  chats: z
    .array(z.object({ sessionId: z.string().min(1).max(256), name: z.string().max(500) }))
    .max(20)
    .optional(),
  contexts: z
    .array(
      z.object({ sessionId: z.string().min(1).max(256), name: z.string().max(500), turnId: z.string().min(1).max(256).optional(), text: z.string().min(1).max(20_000) }),
    )
    .max(10)
    .optional(),
});

export const abortParamsSchema = z.object({ turnId: z.string() });

export const setResolverParamsSchema = z.object({
  permission: z.boolean().optional(),
  approval: z.boolean().optional(),
  question: z.boolean().optional(),
  envShare: z.boolean().optional(),
  chats: z.boolean().optional(),
});

export const shareEnvParamsSchema = z.object({
  questionId: z.string().min(1).max(128),
  value: z.string().min(1).max(65536).nullable(),
}).strict();

export const questionAnswerParamsSchema = z
  .object({ questionId: z.string().min(1), answers: questionAnswersSchema })
  .strict();

export const modeSetActiveParamsSchema = z.object({ name: z.string() });

export const sessionSetReasoningParamsSchema = z.object({
  effort: z.enum(['off', 'low', 'medium', 'high', 'xhigh']),
});

export const sessionSetFastParamsSchema = z.object({ enabled: z.boolean() });

/**
 * Params for `session.loadHistory` (v10). `before` is a non-negative seq cursor
 * (or null for the newest page); `limit` is bounded so a hostile client can't
 * demand the entire conversation as one page (the renderer pages incrementally,
 * well under this cap). `nullable()` keeps `before: null` explicit on the wire.
 */
export const MAX_HISTORY_PAGE_LIMIT = 2_000;
export const sessionLoadHistoryParamsSchema = z.object({
  before: z.number().int().nonnegative().nullable(),
  limit: z.number().int().positive().max(MAX_HISTORY_PAGE_LIMIT),
});

export const sessionReadAttachmentParamsSchema = z
  .object({
    seq: z.number().int().nonnegative(),
    index: z.number().int().nonnegative().max(1_000),
    offset: z.number().int().nonnegative(),
  })
  .strict();

/** Bounds one recorded side to the transcript size a single spoken turn can reach. */
export const MAX_RECORDED_EXCHANGE_CHARS = 100_000;
const recordedText = z.string().max(MAX_RECORDED_EXCHANGE_CHARS).optional();
export const sessionRecordExchangeParamsSchema = z
  .object({ userText: recordedText, assistantText: recordedText })
  .strict()
  .refine(
    ({ userText, assistantText }) => Boolean(userText?.trim() || assistantText?.trim()),
    { message: 'An exchange needs user or assistant text' },
  );

export const sessionSetAutoApproveParamsSchema = z.object({ enabled: z.boolean() }).strict();
export const sessionStopBackgroundWorkParamsSchema = z.object({ workId: z.string().min(1) }).strict();

export const providerSetActiveParamsSchema = z.object({
  name: z.string(),
  config: z.record(z.unknown()).optional(),
});

/** `provider.closeAgentSessions` (v34): the agent connection whose live sessions end. */
export const providerCloseAgentSessionsParamsSchema = z.object({
  name: z.string().min(1),
});

export const providerSetEnabledParamsSchema = z.object({
  name: z.string().min(1),
  enabled: z.boolean(),
});

/**
 * Patch for `provider.configure` (v7). Models are validated structurally
 * (id + contextWindow, passthrough for richer descriptor fields) — the same
 * looseness as the provider-admin store schema, so newer descriptor fields
 * round-trip through an older runner without being stripped.
 */
export const providerConfigureParamsSchema = z.object({
  name: z.string().min(1),
  patch: z.object({
    baseURL: z.string().url().optional(),
    defaultModel: z.string().min(1).optional(),
    envVar: z
      .string()
      .regex(/^[A-Z][A-Z0-9_]*$/)
      .optional(),
    models: z
      .array(z.object({ id: z.string().min(1), contextWindow: z.number() }).passthrough())
      .min(1)
      .optional(),
  }),
});

export const permissionAddAllowParamsSchema = z.object({
  name: z.string(),
  reason: z.string().optional(),
  inputEquals: z.record(z.string(), z.unknown()).optional(),
});

export const commandRunParamsSchema = z.object({
  // `name`/`channel` are short identifiers; `args` is free-form command input
  // (can be a pasted block) so it gets a generous cap rather than an id-sized
  // one. All bounded so a hostile client can't stream unbounded strings here.
  name: z.string().min(1).max(120),
  args: z.string().max(100_000),
  channel: z.string().min(1).max(120),
});

/**
 * Largest base64-encoded audio clip a single `transcribe` call may carry. Every
 * other payload field in this file is length-capped so a hostile/buggy same-user
 * client can't drive an unbounded allocation; the audio blob was the lone
 * exception. The only prior backstop was the 64 MB NDJSON frame cap — but that
 * still lets one frame decode to a ~48 MB `Buffer` and hand it to a transcriber.
 * 32 MB of base64 (~24 MB decoded) comfortably clears any legitimate voice
 * dictation while bounding the worst case well under the frame cap.
 */
export const MAX_TRANSCRIBE_AUDIO_B64_BYTES = 32 * 1024 * 1024;
/** TTS input is short by nature; bound it like the workflow human-reply field so
 *  a hostile client can't stream megabytes of text into a synthesizer. */
export const MAX_SYNTHESIZE_TEXT_BYTES = 100_000;
/** Small descriptor fields (mime/language/voice/prompt) — generous but bounded,
 *  matching the 120-char id convention used across this file. */
const MEDIA_DESCRIPTOR_MAX = 4_000;

export const transcribeParamsSchema = z.object({
  audio: z.string().max(MAX_TRANSCRIBE_AUDIO_B64_BYTES),
  mimeType: z.string().max(MEDIA_DESCRIPTOR_MAX).optional(),
  language: z.string().max(MEDIA_DESCRIPTOR_MAX).optional(),
  prompt: z.string().max(MEDIA_DESCRIPTOR_MAX).optional(),
});

export const synthesizeParamsSchema = z.object({
  requestId: z.string().min(1).max(128).regex(/^[A-Za-z0-9-]+$/).optional(),
  text: z.string().max(MAX_SYNTHESIZE_TEXT_BYTES),
  voice: z.string().max(MEDIA_DESCRIPTOR_MAX).optional(),
  language: z.string().max(MEDIA_DESCRIPTOR_MAX).optional(),
  rate: z.number().optional(),
});

export const cancelSynthesizeParamsSchema = z.object({
  requestId: z.string().min(1).max(128).regex(/^[A-Za-z0-9-]+$/),
});

/** Wire result for `synthesize`: base64-encoded audio + its MIME type. */
export interface SynthesizeResult {
  /** Base64-encoded audio bytes. */
  readonly audio: string;
  readonly mimeType: string;
}

export const mcpEnableAndAttachParamsSchema = z.object({ name: z.string() });
export const mcpNamedEntrySchema = z.object({ name: z.string().min(1).max(256) });
export const mcpSourceParamsSchema = mcpNamedEntrySchema.extend({ source: z.enum(['agent', 'moxxy']) });
const mcpStrings = z.record(z.string().max(8192)).refine((map) => Object.keys(map).length <= 64, 'too many entries');
export const mcpAddServerParamsSchema = z.object({
  entry: z.object({
    name: z.string().min(1).max(60),
    kind: z.enum(['stdio', 'http', 'sse']),
    command: z.string().min(1).max(4096).optional(),
    args: z.array(z.string().max(8192)).max(256).optional(),
    env: mcpStrings.optional(),
    cwd: z.string().max(4096).optional(),
    url: z.string().max(4096).optional(),
    headers: mcpStrings.optional(),
  }),
});
export const mcpDetachParamsSchema = z.object({ name: z.string() });

export const workflowSetEnabledParamsSchema = z.object({
  name: z.string(),
  enabled: z.boolean(),
});
export const workflowRunParamsSchema = z.object({ name: z.string() });
// Builder params. YAML is bounded like the desktop IPC contract so a hostile
// client can't OOM the runner; the YAML is parsed + schema-validated downstream.
export const workflowValidateDraftParamsSchema = z.object({
  yaml: z.string().min(1).max(1_000_000),
});
export const workflowSaveParamsSchema = z.object({
  yaml: z.string().min(1).max(1_000_000),
  previousName: z.string().min(1).max(120).optional(),
});
export const workflowGetRunParamsSchema = z.object({ name: z.string().min(1).max(120) });
// Resume params. The reply is bounded so a hostile client can't OOM the runner
// (it is forwarded verbatim into the paused step's child agent prompt).
export const workflowResumeParamsSchema = z.object({
  runId: z.string().min(1).max(120),
  reply: z.string().min(1).max(100_000),
});

// Surface params (v8). The viewer message + size are surface-specific, so the
// shapes are intentionally loose (passthrough) — each kind defines its payload.
// The surfaceId and kind are bounded like the other id-bearing params; the
// input message is capped so a hostile client can't OOM the runner with a giant
// "paste" frame (a real paste is far below 1 MB).
export const surfaceOpenParamsSchema = z.object({
  kind: z.string().min(1).max(64),
});
/**
 * Bound a surface input message to ≤ 1 MB serialized WITHOUT paying a full
 * `JSON.stringify(m)` on the hot path. Surface input frames are tiny shallow
 * objects (a `type` discriminator plus a few primitive fields — terminal
 * `{type:'data', data}`, browser `{type:'click', fx, fy}`, etc.) sent at
 * keystroke/paste rate, so re-serializing the whole already-parsed object per
 * frame is wasted work + a throwaway string allocation.
 *
 * Fast path: walk the top-level entries once and accumulate a SAFE UPPER BOUND
 * on `JSON.stringify(m).length` (worst-case escaping for keys + string values,
 * fixed maxima for number/boolean/null). If that upper bound is ≤ 1 MB the
 * message provably fits, so we accept after an O(keys) scan with no stringify.
 * Because it only ever OVER-estimates, the fast path can never accept a message
 * the real serializer would reject.
 *
 * Slow path: a non-primitive value (nested object/array — not a shape any real
 * surface emits) or an upper bound over 1 MB falls back to the EXACT
 * `JSON.stringify(m).length <= 1_000_000` check. So the accepted/rejected set is
 * IDENTICAL to the prior unconditional stringify guard — the 1 MB cap holds for
 * every input; no wire-contract change.
 */
const MAX_SURFACE_INPUT_BYTES = 1_000_000;

function surfaceInputWithinCap(m: Record<string, unknown>): boolean {
  // `{` + `}` framing.
  let upper = 2;
  let primitiveOnly = true;
  for (const key in m) {
    if (!Object.prototype.hasOwnProperty.call(m, key)) continue;
    const v = m[key];
    const t = typeof v;
    // JSON omits undefined/function-valued keys entirely — don't count them.
    if (v === undefined || t === 'function') continue;
    // Per entry: `"key":value,` — quoted key (worst-case \uXXXX escaping is 6×
    // per char, + 2 quotes), a colon, the value, and a trailing comma.
    upper += key.length * 6 + 2 + 1 + 1;
    if (t === 'string') {
      // Worst-case every char escapes to \uXXXX (6×), plus the 2 quotes.
      upper += (v as string).length * 6 + 2;
    } else if (t === 'number') {
      upper += 25; // longest JSON number form
    } else if (t === 'boolean' || v === null) {
      upper += 5; // "false" / "null"
    } else {
      // Nested object/array — cannot bound cheaply.
      primitiveOnly = false;
      break;
    }
    if (upper > MAX_SURFACE_INPUT_BYTES) break; // can't conclude "fits" cheaply
  }
  if (primitiveOnly && upper <= MAX_SURFACE_INPUT_BYTES) return true;
  // Exact boundary, identical to the original guard.
  return JSON.stringify(m).length <= MAX_SURFACE_INPUT_BYTES;
}

export const surfaceInputParamsSchema = z.object({
  surfaceId: z.string().min(1).max(120),
  message: z
    .object({ type: z.string().min(1).max(64) })
    .passthrough()
    .refine((m) => surfaceInputWithinCap(m as Record<string, unknown>), {
      message: 'surface input message too large',
    }),
});
export const surfaceResizeParamsSchema = z.object({
  surfaceId: z.string().min(1).max(120),
  size: z.object({
    cols: z.number().int().positive().max(10_000).optional(),
    rows: z.number().int().positive().max(10_000).optional(),
    width: z.number().int().positive().max(100_000).optional(),
    height: z.number().int().positive().max(100_000).optional(),
  }),
});
export const surfaceCloseParamsSchema = z.object({
  surfaceId: z.string().min(1).max(120),
});
