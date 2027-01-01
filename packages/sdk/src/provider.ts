import type { HostedTool, ToolDef } from './tool.js';
import type { ReasoningReplayItem } from './events.js';
import type { StopReason } from './provider-utils.js';
import type { QuestionAskOptions, QuestionItem, QuestionOutcome } from './question.js';
import type { AgentAccountLimit } from './agent-account-limit.js';
import type { Skill } from './skill.js';
import type { TurnActivitySignal } from './turn-activity.js';

/** Which copy of an MCP server a vendor agent uses: its own, or the one Moxxy lends it. */
export type McpEntrySource = 'agent' | 'moxxy';

/** One of the person's MCP servers that the agent has under the same name. */
export interface McpSourceChoice {
  readonly name: string;
  /** The copy new chats with the agent use. */
  readonly source: McpEntrySource;
  /** Whether the person can pick: Moxxy offers tools for this server. */
  readonly selectable: boolean;
  /** The agent's own copy does not work, so Moxxy lends its copy. */
  readonly ownBroken?: boolean;
  /** The copy the open chat uses, when it has this server. */
  readonly currentSource?: McpEntrySource;
}

/** The chat's agent's MCP servers that Moxxy also has, for the MCP settings. */
export interface McpSourcesView {
  /** The agent's name as people know it ("Codex", "Claude Code"). */
  readonly agent: string;
  /** Null when the agent could not say which servers it has. */
  readonly choices: ReadonlyArray<McpSourceChoice> | null;
}

export interface ProviderMessage {
  readonly role: 'system' | 'user' | 'assistant' | 'tool_result';
  readonly content: ReadonlyArray<ContentBlock>;
}

export type ContentBlock =
  | { readonly type: 'text'; readonly text: string }
  | { readonly type: 'tool_use'; readonly id: string; readonly name: string; readonly input: unknown }
  | { readonly type: 'tool_result'; readonly toolUseId: string; readonly content: string; readonly isError?: boolean }
  | { readonly type: 'image'; readonly mediaType: string; readonly data: string }
  | { readonly type: 'audio'; readonly mediaType: string; readonly data: string }
  /**
   * A document the model reads natively (e.g. a PDF). `data` is base64-encoded
   * bytes and `mediaType` the document MIME (e.g. `application/pdf`). Providers
   * that support documents translate it to their native shape (Anthropic
   * `document`, OpenAI `file`, Responses `input_file`); those that don't degrade
   * to a text placeholder. Text/Office files are inlined as `text` instead — only
   * formats a model ingests as bytes become `document` blocks.
   */
  | { readonly type: 'document'; readonly mediaType: string; readonly data: string; readonly name?: string }
  /**
   * A model reasoning/thinking block, preserved in conversation history so it
   * can be replayed on the next request. Anthropic REQUIRES the signed
   * `thinking` block be sent back (as the first block of an assistant turn that
   * also carries tool_use) on an interleaved-thinking continuation — a missing
   * or unsigned block is a hard 400, so the loop drops unsigned reasoning from
   * what it replays. `redacted` blocks carry only `encrypted` (the opaque blob)
   * and `text: ''`; they are replayed verbatim, never shown. Providers without
   * reasoning ignore this block.
   */
  | {
      readonly type: 'reasoning';
      readonly text: string;
      readonly signature?: string;
      readonly redacted?: boolean;
      readonly encrypted?: string;
      readonly replayItems?: ReadonlyArray<ReasoningReplayItem>;
    };

/**
 * Provider-neutral instruction for where a prompt-cache breakpoint should be
 * placed. A {@link CacheStrategyDef} emits these; providers that support
 * caching (e.g. Anthropic via `cache_control`) translate them into their
 * native marker, and providers that don't simply ignore them.
 *
 * `tools` / `system` mark the end of those (session-stable) regions;
 * `{ messageIndex }` marks the end of the message at that index in the
 * request's `messages` array (used for the rolling prefix breakpoint).
 * Anthropic honors at most 4 breakpoints per request.
 */
export interface CacheHint {
  readonly target: 'tools' | 'system' | { readonly messageIndex: number };
}

/** How deeply a reasoning model should think; `xhigh` is the deepest. */
export type ReasoningEffort = 'low' | 'medium' | 'high' | 'xhigh';

export interface ProviderRequest {
  readonly model: string;
  /**
   * Extra system text delivered IN ADDITION to any `role: 'system'`
   * messages in `messages`. The loop helpers project the composed system
   * prompt as the leading system message (so cache hints can target it)
   * and leave this unset; `onBeforeProviderCall` hooks use it as the
   * side channel for per-request system injections (e.g. plugin-memory's
   * consolidation nudge), and direct callers (e.g. skill synthesis) may
   * set it instead of crafting a system message. Providers MUST deliver
   * it — appended after the message-derived system text — never drop it.
   */
  readonly system?: string;
  readonly messages: ReadonlyArray<ProviderMessage>;
  readonly tools?: ReadonlyArray<ToolDef>;
  readonly maxTokens?: number;
  readonly temperature?: number;
  readonly signal?: AbortSignal;
  /** Where to place prompt-cache breakpoints. Set by the active CacheStrategy. */
  readonly cacheHints?: ReadonlyArray<CacheHint>;
  /**
   * Request reasoning/thinking from the model. `false`/absent = off. Providers
   * gate on this AND the model descriptor's `supportsReasoning`; unsupported
   * providers/models ignore it. The loop sets it from the active provider's
   * reasoning config (see the per-provider reasoning setting). `effort` maps to
   * each provider's native knob (Anthropic thinking budget, OpenAI/Codex
   * `reasoning.effort`).
   */
  readonly reasoning?: { readonly effort?: ReasoningEffort } | boolean;
  /**
   * Serve this request on the provider's faster, pricier tier (OpenAI
   * `service_tier: "priority"`). Set by the loop only for a model whose
   * descriptor has `supportsFast`.
   */
  readonly fast?: boolean;
}

export type ProviderEvent =
  | { readonly type: 'message_start'; readonly model: string }
  | { readonly type: 'text_delta'; readonly delta: string }
  | { readonly type: 'tool_use_start'; readonly id: string; readonly name: string }
  | { readonly type: 'tool_use_delta'; readonly id: string; readonly partialInput: string }
  | { readonly type: 'tool_use_end'; readonly id: string; readonly input: unknown }
  | { readonly type: 'message_end'; readonly stopReason: 'end_turn' | 'tool_use' | 'max_tokens' | 'stop_sequence' | 'error'; readonly usage?: TokenUsage }
  | { readonly type: 'error'; readonly message: string; readonly retryable: boolean }
  /** A streamed reasoning/thinking text delta (visible summary). */
  | { readonly type: 'reasoning_delta'; readonly delta: string }
  /**
   * End-of-reasoning-block metadata for history round-trip, emitted once per
   * reasoning block. `signature` is Anthropic's thinking-block signature;
   * `encrypted` carries an opaque blob (Anthropic redacted_thinking data /
   * Codex reasoning encrypted_content) that must be replayed verbatim;
   * `redacted` marks reasoning that must never be displayed.
   */
  | { readonly type: 'reasoning_signature'; readonly signature?: string; readonly redacted?: boolean; readonly encrypted?: string; readonly replayItem?: ReasoningReplayItem }
  /** Ephemeral live progress or liveness heartbeat (not persisted to the event log). */
  | ({ readonly type: 'activity' } & TurnActivitySignal);

export interface TokenUsage {
  /** Non-cached prompt tokens. Providers whose raw usage includes cached
   *  tokens inside the prompt total must subtract them before setting this. */
  readonly inputTokens: number;
  readonly outputTokens: number;
  /** Prompt tokens served from cache, not included in inputTokens. */
  readonly cacheReadTokens?: number;
  /** Prompt tokens written into cache, not included in inputTokens. */
  readonly cacheCreationTokens?: number;
}

export interface ModelDescriptor {
  readonly id: string;
  readonly contextWindow: number;
  readonly maxOutputTokens?: number;
  readonly supportsTools: boolean;
  readonly supportsStreaming: boolean;
  /**
   * Whether this model accepts `image` ContentBlocks in user messages.
   * Channels gate image attachments on this flag — if a user drops an
   * image while a non-vision model is active, the channel either
   * refuses or warns instead of silently dropping the bytes.
   */
  readonly supportsImages?: boolean;
  /**
   * Whether this model accepts `document` ContentBlocks (e.g. native PDF) in
   * user messages. When false, the desktop reader extracts text instead of
   * shipping the raw bytes, so the attachment still reaches the model — just
   * without full-document fidelity (figures/layout).
   */
  readonly supportsDocuments?: boolean;
  /**
   * Whether this model accepts `audio` ContentBlocks in user messages
   * (GPT-4o, Gemini-Live-class models). When false, channels with audio
   * input route through the session's active `Transcriber` and forward
   * the transcript as text instead.
   */
  readonly supportsAudio?: boolean;
  /**
   * Whether this model can emit reasoning/thinking summaries (Anthropic
   * extended thinking, OpenAI o-series / Codex reasoning). Gates the
   * per-provider reasoning config UI and whether the loop requests reasoning
   * for this model. When false, `ProviderRequest.reasoning` is ignored.
   */
  readonly supportsReasoning?: boolean;
  /** Whether the provider can serve this model on a faster tier (see `ProviderRequest.fast`). */
  readonly supportsFast?: boolean;
  /**
   * Tools executed by the provider on behalf of this model (for example
   * OpenAI Responses or Anthropic server tools). A matching client ToolDef
   * may be replaced by the hosted implementation while retaining its handler
   * as the fallback for other models/providers.
   */
  readonly hostedTools?: ReadonlyArray<HostedTool['type']>;
}

export interface LLMProvider {
  readonly name: string;
  readonly models: ReadonlyArray<ModelDescriptor>;
  /**
   * The model a new conversation starts on while the person chose no default
   * for this provider: a light one, so an unset default does not spend their
   * plan on the biggest model. Ignored when the provider does not list it.
   */
  readonly starterModel?: string;
  /** For an agent connection, the agent's name as the person knows it ("Codex"), the same as its `ProviderDef.agentName`. */
  readonly agentName?: string;
  /**
   * Optional provider-owned metadata preparation for a dynamically selected
   * model. The runtime awaits it before it calculates context budgets, so a
   * provider whose catalog is discovered at runtime can publish the exact
   * descriptor without trusting a client-supplied context-window value.
   */
  prepareModel?(
    model: string,
    options?: { readonly signal?: AbortSignal },
  ): Promise<void>;
  stream(req: ProviderRequest): AsyncIterable<ProviderEvent>;
  /**
   * Present on an agent connection: run one turn of the vendor's own coding
   * agent. The shared loop then calls this instead of {@link stream} for the
   * conversation's turns; `stream` still serves one-shot text calls.
   */
  agentStep?(req: AgentStepRequest): AsyncIterable<AgentStepEvent>;
  /**
   * On an agent connection: the plan and goal the vendor's agent keeps itself
   * (Claude, Codex), handed back as `plan` and `goal` events. Moxxy's plan and
   * goal modes steer an agent without them like any model: through
   * `plan_complete` / `goal_complete` it calls over MCP, and a nudge when it
   * stops without one.
   */
  readonly agentOwns?: AgentOwnModes;
  /**
   * On an agent connection whose agent can start a turn by itself (Claude after
   * a task it ran in the background finished): tell the listener when it does
   * while no Moxxy turn is running, so the conversation opens a turn for it
   * (`origin.kind: 'agent'`) whose `agentStep` reads the agent's turn
   * (`continuesAgentTurn`). Returns the unsubscribe.
   */
  onAgentTurn?(listener: (start: AgentTurnStart) => void): () => void;
  /**
   * On an agent connection: what the agent's background work does while no
   * Moxxy turn runs (its helpers' steps, `background_work` as it changes), for
   * the conversation to record at once rather than at its next turn. Returns
   * the unsubscribe.
   */
  onAgentActivity?(listener: (activity: AgentActivity) => void): () => void;
  /**
   * On an agent connection: stop one work the agent runs in the background in
   * the conversation (`AgentBackgroundWork.id`). Resolves `false` when the
   * agent has no such work running.
   */
  stopBackgroundWork?(sessionId: string, workId: string): Promise<boolean>;
  /**
   * On an agent connection: what a command the agent runs in the background in
   * the conversation (`AgentBackgroundWork.id`) has printed, at most its last
   * `AGENT_WORK_OUTPUT_LIMIT`. Read again while someone watches it, so it is
   * cheap and writes nothing down. Resolves `null` when the agent runs no such
   * command or does not say what it prints.
   */
  readBackgroundOutput?(sessionId: string, workId: string): Promise<string | null>;
  countTokens(req: Pick<ProviderRequest, 'model' | 'messages' | 'system' | 'tools'>): Promise<number>;
}

export type ProviderKeyValidation =
  | { readonly ok: true }
  | { readonly ok: false; readonly message: string };

/**
 * Minimal vault interface exposed to provider auth flows. Implementations
 * (typically `@moxxy/plugin-vault`) supply encrypted storage; the auth
 * descriptor doesn't need anything richer, so we keep the contract small
 * and SDK-Node-free.
 */
export interface ProviderVault {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, tags?: ReadonlyArray<string>): Promise<void>;
  delete?(key: string): Promise<boolean>;
}

/**
 * Runtime supplied to a provider's OAuth `login(ctx)` callback. The host
 * (e.g. `moxxy init`, `moxxy login <provider>`) constructs this and hands
 * it off; the provider plugin runs the flow end-to-end and persists
 * credentials via `ctx.vault`.
 */
export interface ProviderAuthContext {
  readonly vault: ProviderVault;
  /** Effective per-provider configuration from `plugins.provider.items.<name>.config`. */
  readonly providerConfig?: Readonly<Record<string, unknown>>;
  /**
   * True when there is no usable browser or interactive TTY. OAuth flows
   * should fall back to device-code (or equivalent) in this mode rather
   * than spawning a local callback server / opening a browser.
   */
  readonly headless: boolean;
  /**
   * Progress-message sink. The host wires this to its preferred renderer
   * (clack `log.*`, plain stdout, …) so providers don't have to know
   * whether they're running inside a wizard or a one-shot command.
   */
  readonly write: (chunk: string) => void;
  /**
   * True when a GUI host owns browser opening. OAuth implementations still
   * build the loopback URL and report it through {@link onAuthUrl}, but must not
   * invoke their process-local browser helper.
   */
  readonly noOpen?: boolean;
  /**
   * Browser authorization URL produced by a loopback flow. GUI hosts relay it
   * over their authenticated transport, validate it again, and open it using
   * their native browser API.
   */
  readonly onAuthUrl?: (url: string) => void;
  /**
   * Optional single-line input prompt. Present when the host has an
   * interactive TTY; absent in headless runs. Flows that need the user to
   * paste something back — out-of-band / manual authorization-code flows,
   * or an existing-token paste — call this; flows that capture the code via
   * a loopback server ignore it. Pass `{ mask: true }`
   * for secrets so the host can hide the echoed characters.
   */
  readonly prompt?: (question: string, opts?: { readonly mask?: boolean }) => Promise<string>;
}

/**
 * Context supplied when a provider resolves the configuration needed by
 * `createClient`. This keeps subscription tokens, external CLI probes, token
 * refresh callbacks, and other provider-specific credential details inside the
 * provider plugin instead of teaching hosts about individual providers.
 */
export interface ProviderHostContext {
  /** Absolute workspace used by the session that is activating the provider. */
  readonly cwd: string;
}

export interface ProviderCredentialContext {
  readonly vault: ProviderVault;
  readonly providerConfig: Readonly<Record<string, unknown>>;
  /** Provider-neutral host state that must survive activation and runtime switching. */
  readonly host: ProviderHostContext;
}

export interface ProviderOAuthResult {
  /** Human-readable account identifier shown in the success message. */
  readonly accountId?: string | null;
  /** UNIX-ms expiry of the persisted credential; surfaced to users. */
  readonly expiresAt?: number;
}

/**
 * Self-describing auth metadata a provider plugin attaches to its
 * `ProviderDef`. Lets the CLI's setup wizard and `moxxy login` operate
 * generically over any installed provider — no CLI-side branch table.
 *
 * `none`    : the provider requires no credentials; config passes through.
 * `apiKey`  : the host prompts for a key and calls `validateKey` (if any).
 * `oauth`   : the host hands the provider a `ProviderAuthContext`; the
 *             provider drives the full OAuth dance, including any local
 *             callback server, and persists tokens to `ctx.vault`.
 */
export type ProviderAuthDescriptor =
  | {
      readonly kind: 'none';
    }
  | {
      readonly kind: 'apiKey';
      /** Canonical env-var name (e.g. `ANTHROPIC_API_KEY`). Inferred when omitted. */
      readonly envVar?: string;
      /** Short hint shown next to the prompt (e.g. "starts with `sk-ant-`"). */
      readonly hint?: string;
    }
  | {
      readonly kind: 'oauth';
      /** Human-readable name of the upstream service (e.g. "ChatGPT Pro/Plus"). */
      readonly serviceName?: string;
      /**
       * True when `login` honours `ctx.headless` with a real no-browser
       * (device-code / manual-URL) flow, so the host may offer the user a
       * browser-vs-no-browser choice even on a TTY. When omitted/false the
       * host only goes headless when it has to (no TTY) and never presents the
       * choice, since forcing `headless` would just fail with
       * "no headless flow".
       */
      readonly supportsHeadless?: boolean;
      /**
       * Drive the OAuth flow and persist credentials. Throws on failure /
       * user cancellation; the host typically offers a retry prompt.
       */
      login(ctx: ProviderAuthContext): Promise<ProviderOAuthResult>;
      /**
       * Optional logout — remove persisted credentials from the vault.
       * Returns true if anything was removed, false if there was nothing
       * stored. Used by `moxxy login logout <provider>`.
       */
      logout?(ctx: ProviderAuthContext): Promise<boolean>;
      /**
       * Optional status probe — returns a brief description of the stored
       * credential, or null if none. Used by `moxxy login status`.
       */
      status?(ctx: ProviderAuthContext): Promise<ProviderOAuthStatus | null>;
    };

export interface ProviderOAuthStatus {
  readonly accountId?: string | null;
  readonly expiresAt?: number;
  /** Vault key the credentials are stored under (informational). */
  readonly vaultKey?: string;
  /** Optional provider-specific state for keyless/external authentication. */
  readonly authState?: string;
  /** Actionable status detail shown by CLI and desktop surfaces. */
  readonly message?: string;
}

/**
 * Where an agent connection's CLI stands on this computer:
 * - `missing`: not found, so the connection cannot work until it is installed;
 * - `update-required`: older than the oldest version Moxxy was checked against;
 * - `update-available`: works, and the vendor has published a newer one;
 * - `current`: works, and nothing newer is known;
 * - `unknown`: found, but its version could not be read.
 */
export type AgentCliState = 'missing' | 'update-required' | 'update-available' | 'current' | 'unknown';

/**
 * Where an agent CLI came from, by where its file really is: the vendor's
 * installer, Homebrew, a global npm install, inside an app (which updates it
 * itself), or none of these.
 */
export type AgentCliOrigin =
  | 'installer'
  | 'homebrew'
  | 'winget'
  | 'npm'
  | 'bun'
  | 'pnpm'
  | 'yarn'
  | 'volta'
  | 'vite-plus'
  | 'mise'
  | 'app'
  | 'unknown';

/** The last check of an agent connection's CLI, as every surface shows it. */
export interface AgentCliReport {
  readonly state: AgentCliState;
  /** The CLI's command ("codex"), which also names it to `moxxy agents`. */
  readonly command: string;
  /** The version found on this computer; null when missing or unreadable. */
  readonly installed: string | null;
  /** The file that was checked, which a conversation also runs; absent when missing. */
  readonly path?: string;
  /** Where that file came from; absent when missing. */
  readonly origin?: AgentCliOrigin;
  /** What the person does to update it, for a copy Moxxy must not update itself. */
  readonly manualUpdate?: string;
  /**
   * What brings back an agent that is there and does not start: an update when
   * the tool that installed it brings its files again, the vendor's installer,
   * or the person (`manualUpdate` says how). Absent when it starts.
   */
  readonly repair?: 'update' | 'install' | 'by-hand';
  /** The vendor's latest published version; null when the registry could not be asked. */
  readonly latest: string | null;
  /** The oldest version Moxxy works with. */
  readonly minimum: string;
  /** When the check ran, in epoch milliseconds. */
  readonly checkedAt: number;
  /** Whether the agent is signed in; absent when the CLI is missing or the connection does not say. */
  readonly signedIn?: boolean;
  /** Who it is signed in as, in the agent's words (Claude's e-mail, "ChatGPT" for Codex); null when it does not say. */
  readonly account?: string | null;
  /**
   * A version Moxxy knows breaks with it: the one installed, or the newest
   * one, which is then not offered (`latest` stays at the installed one).
   * Absent when neither is known to break.
   */
  readonly knownIssue?: { readonly version: string; readonly reason: string };
}

/** How an agent connection's CLI is checked; the host runs it at start and every hour. */
export interface ProviderAgentCli {
  /** `refresh` asks the vendor's registry again instead of trusting a recent answer. */
  check(opts?: { readonly refresh?: boolean }): Promise<AgentCliReport>;
  /**
   * The models the agent offers the signed-in account now, as its own picker
   * lists them. Asked after a check finds the agent installed and signed in;
   * the connection's built-in `models` stay the answer until it succeeds.
   */
  models?(): Promise<ReadonlyArray<ModelDescriptor>>;
  /**
   * End every live session of this agent in this process, keeping the
   * connection usable: the next turn starts a fresh one. Called before a
   * sign-out, so no running agent keeps (and saves back) the old account.
   */
  closeSessions?(): Promise<void>;
}

export interface ProviderDef {
  readonly name: string;
  readonly models: ReadonlyArray<ModelDescriptor>;
  /** What {@link LLMProvider.starterModel} says, known before the provider is built. */
  readonly starterModel?: string;
  /** For an agent connection, the agent's name as the person knows it ("Codex"), which surfaces use to say what it does. */
  readonly agentName?: string;
  /** For an agent connection, how its CLI is checked for presence and updates. */
  readonly agentCli?: ProviderAgentCli;
  /**
   * For an agent connection, whether the agent as the person set it up acts
   * without asking in `cwd` (`undefined` when it cannot tell). Read as a
   * conversation starts on the connection, so its auto-approve is the truth
   * from the first moment; a switch the conversation recorded always wins.
   */
  ownAutoApprove?(opts: { readonly cwd: string }): Promise<boolean | undefined>;
  /**
   * A vendor agent with MCP servers of its own: which of the person's servers
   * it also has, and the person's pick of copy for new chats. `list` answers
   * null when the agent cannot say; `sessionId` names the open chat, if any.
   */
  readonly mcpSources?: {
    readonly agent: string;
    list(opts: { cwd: string; names: readonly string[]; tools: readonly ToolDef[]; sessionId?: string }): Promise<readonly McpSourceChoice[] | null>;
    set(name: string, source: McpEntrySource): Promise<void>;
  };
  /**
   * True when the provider can return its current model catalog at runtime.
   * Hosts use this capability signal to offer live discovery instead of
   * presenting the provider's build-time fallback catalog as authoritative.
   */
  readonly supportsLiveModelDiscovery?: boolean;
  createClient(config: Record<string, unknown>): LLMProvider;
  /**
   * Optional provider-owned credential/config resolver. Hosts call this before
   * activation and pass the result to `createClient`. Providers that omit it
   * use the generic API-key resolver (or their supplied config when auth is
   * explicitly `none`).
   */
  resolveCredentials?(ctx: ProviderCredentialContext): Promise<Record<string, unknown>>;
  /**
   * Optional check that the given key is actually accepted by the vendor.
   * Implementations should be cheap (a free metadata call or a 1-token
   * completion). Used by `moxxy init` to verify keys before persisting.
   */
  validateKey?(apiKey: string): Promise<ProviderKeyValidation>;
  /**
   * Optional auth descriptor. When omitted, the host treats the provider
   * as `{ kind: 'apiKey' }` — i.e. prompt for a key, call `validateKey`
   * if defined, store under the canonical vault entry.
   */
  readonly auth?: ProviderAuthDescriptor;
}

/**
 * Agent connections: the vendor's own coding agent (Claude, Codex, OpenCode)
 * does the turn, unmodified. A provider that runs one implements
 * `LLMProvider.agentStep`; the shared loop then runs one agent turn instead of
 * "call the model, run the tools, repeat" and records what the agent did as
 * ordinary Moxxy events. Everything the agent needs from Moxxy (its tools, the
 * person's approval, a Question) goes through {@link AgentStepHost}.
 */

/** One turn of the vendor's agent. */
export interface AgentStepRequest {
  /** The Moxxy conversation, so an adapter keeps one live agent per conversation. */
  readonly sessionId: string;
  /** The Moxxy turn this step belongs to; a turn may take several steps. */
  readonly turnId?: string;
  /** The model the person picked, exactly as the agent names it. */
  readonly model: string;
  /** The person's message for this turn (or the loop's follow-up), with its images and documents. */
  readonly prompt: ReadonlyArray<ContentBlock>;
  readonly cwd: string;
  /** The active Moxxy mode (`default`, `plan`, `goal`, …), mapped by the adapter onto the agent's own. */
  readonly mode: string;
  /** Moxxy tools this mode offers; the adapter lends the ones the agent lacks over Moxxy's MCP server. */
  readonly tools: ReadonlyArray<ToolDef>;
  /**
   * Every Moxxy tool of the conversation, in any mode. Agents read their tool
   * list once (Codex as a thread opens, Claude as it starts), so the adapter
   * lists these and refuses, with the reason, a call to one `tools` lacks.
   */
  readonly allTools?: ReadonlyArray<ToolDef>;
  /** The conversation's Moxxy skills now; the adapter offers the agent those meant for it, through Moxxy's MCP server. */
  readonly skills?: ReadonlyArray<Skill>;
  /** The agent's own session from an earlier turn of this conversation, to resume. */
  readonly resumeSessionId?: string;
  /**
   * The conversation before this turn, from Moxxy's record, for an agent that
   * starts a new session of its own while the conversation already has turns
   * (its earlier session is gone, or it joins partway). `undefined` when no
   * turn came before. Built only when called.
   */
  readonly earlierConversation?: () => string | undefined;
  /**
   * The turns that ran on another connection since the last one this agent
   * took, from Moxxy's record, for an agent that goes on in its own session: it
   * was away for them. `taken` is the turn (`turnId`) whose message it took
   * last, when it still runs since; without it Moxxy goes by what the agent
   * answered. `undefined` when it missed none or never ran here. Built only
   * when called.
   */
  readonly missedTurns?: (taken?: string) => string | undefined;
  /** The conversation's auto-approve, one state with the agent's approval policy. */
  readonly autoApprove: boolean;
  /**
   * The conversation recorded a switch: the adapter keeps `autoApprove` as it
   * is, never the agent's own setup over it. Until one is recorded, the agent
   * runs and shows the way the person set it up.
   */
  readonly autoApproveRecorded?: boolean;
  /**
   * The switch in force is the agent's own setup Moxxy took on, not the
   * person's choice; an agent whose own setup still asks the person about
   * something (OpenCode: work outside the project) keeps asking then.
   */
  readonly autoApproveFromAgent?: boolean;
  readonly reasoning?: { readonly effort?: ReasoningEffort } | boolean;
  /** The person asked for fast mode; the adapter runs the agent on its own faster tier, where it has one. */
  readonly fast?: boolean;
  /**
   * A schedule, a webhook or a workflow started the turn, so nobody waits for it:
   * what only the person can decide ends it with an error instead of a question.
   */
  readonly unattended?: true;
  readonly signal: AbortSignal;
  readonly host: AgentStepHost;
  /**
   * The turn is one the agent started by itself (see `onAgentTurn`): read the
   * agent's turn through to its end and send it nothing; `prompt` is only the
   * marker Moxxy recorded for it.
   */
  readonly continuesAgentTurn?: true;
}

/** The agent started a turn by itself in a Moxxy conversation. */
export interface AgentTurnStart {
  /** The Moxxy conversation (`AgentStepRequest.sessionId`). */
  readonly sessionId: string;
  /** What the agent took up, for the marker that opens the turn ("List files finished in the background"). */
  readonly name: string;
  /** The background work whose end it took up (`AgentBackgroundWork.id`), when the agent says. */
  readonly workId?: string;
}

/** What Moxxy does for the agent during its turn. */
export interface AgentStepHost {
  /** Run a Moxxy tool the agent called (over MCP) through Moxxy's hooks, permissions and log. */
  runTool(call: AgentToolCall): Promise<AgentToolOutcome>;
  /**
   * Decide whether the agent may run one of its own tools. The person answers
   * unless auto-approve or a standing rule does; with `policyOnly` only hooks
   * and standing rules (`permissions.json`) are consulted, never the person;
   * with `askPerson` the person answers even while auto-approve is on.
   */
  approve(request: AgentApprovalRequest): Promise<AgentApprovalDecision>;
  /** Show the agent's Question in every Moxxy window of the conversation. */
  ask(questions: ReadonlyArray<QuestionItem>, opts?: QuestionAskOptions): Promise<QuestionOutcome>;
}

export interface AgentToolCall {
  readonly callId: string;
  readonly name: string;
  readonly input: unknown;
}

export type AgentToolOutcome =
  | { readonly ok: true; readonly output: unknown }
  | {
      readonly ok: false;
      readonly message: string;
      /** The person refused a tool whose refusal ends the turn: stop the agent's turn. */
      readonly endsTurn?: boolean;
    };

export interface AgentApprovalRequest extends AgentToolCall {
  /** What the agent says of this call. Left out, the person sees the tool's name and its input alone. */
  readonly description?: string;
  readonly policyOnly?: boolean;
  /** The agent's own setting would have asked the person about this call, and auto-approve was not their choice. */
  readonly askPerson?: boolean;
}

export type AgentApprovalDecision =
  | { readonly allow: true; /** The person allowed it for the rest of the session. */ readonly always?: boolean }
  | { readonly allow: false; readonly reason: string };

export type AgentGoalStatus = 'active' | 'complete';

export interface AgentOwnModes {
  readonly plan?: boolean;
  readonly goal?: boolean;
}

/**
 * Work an agent connection's agent runs in the background: a command it left
 * running, or a helper agent going on after the turn that started it.
 */
export interface AgentBackgroundWork {
  /** The agent's id for it; a helper's is the `id` of its `subagent_*` events. */
  readonly id: string;
  readonly kind: 'command' | 'agent';
  /** What it does, as the agent names it ("npm run dev", "inspect folder"). */
  readonly label: string;
}

/**
 * A time the agent of an agent connection set itself to come back to the
 * conversation by itself (Claude's ScheduleWakeup, `/loop`, CronCreate).
 */
export interface AgentScheduledWakeup {
  /** The agent's id for it. */
  readonly id: string;
  /** What the agent is told when it comes back. */
  readonly prompt: string;
  /** When it comes back next (epoch ms); null when it cannot be told. */
  readonly dueAtMs: number | null;
  /** Comes back on every match of its schedule, not once. */
  readonly recurring: boolean;
}

/** How a background work ended. */
export type AgentWorkEnd = 'completed' | 'failed' | 'stopped';

/** What the agent's background work did while no Moxxy turn ran, for the conversation `sessionId`. */
export interface AgentActivity {
  readonly sessionId: string;
  readonly events: ReadonlyArray<AgentStepEvent>;
}

/** What the agent did, in the order it did it. */
export type AgentStepEvent =
  | { readonly type: 'text_delta'; readonly delta: string; readonly commentary?: true }
  | { readonly type: 'reasoning_delta'; readonly delta: string }
  /** A finished assistant message; `tool_use` when the agent went on to call tools. */
  | { readonly type: 'message'; readonly text: string; readonly stopReason?: StopReason }
  | { readonly type: 'reasoning'; readonly text: string }
  /** A tool the agent runs itself (its Bash, Edit, …). */
  | { readonly type: 'tool_call'; readonly callId: string; readonly name: string; readonly input: unknown }
  | { readonly type: 'tool_result'; readonly callId: string; readonly ok: boolean; readonly output?: unknown; readonly error?: string }
  /** The agent's own session id, kept to resume it. */
  | { readonly type: 'session'; readonly sessionId: string }
  /** The agent goes on in a new session although the conversation already has turns; `notice` tells the person why, in one sentence. */
  | { readonly type: 'session_replaced'; readonly notice: string }
  /**
   * The agent's real approval policy; it becomes the conversation's auto-approve.
   * `elsewhere` when it changed without Moxxy (a hook, another client, the agent itself).
   */
  | { readonly type: 'auto_approve'; readonly enabled: boolean; readonly elsewhere?: true }
  /**
   * Something outside Moxxy let the agent act without asking while auto-approve
   * was off, and the connection set it back: only the person turns auto-approve on.
   */
  | { readonly type: 'auto_approve_restored' }
  /** The state of the agent's own goal after its turn: still open, or met. */
  | { readonly type: 'goal'; readonly status: AgentGoalStatus }
  /** The agent's own finished plan (Markdown), waiting for the person to carry it out. */
  | { readonly type: 'plan'; readonly text: string }
  /**
   * A helper agent the agent started itself (Claude's Agent tool, a Codex subagent, OpenCode's task),
   * its tool calls, and its end. `id` ties them together; it need not be a Moxxy session.
   */
  /** `toolsUnseen` when the agent does not report the subagent's own tool calls (OpenCode). */
  | { readonly type: 'subagent_started'; readonly id: string; readonly label: string; readonly agentType: string; readonly prompt?: string; readonly toolsUnseen?: true }
  | { readonly type: 'subagent_tool_call'; readonly id: string; readonly name: string; readonly input: unknown }
  /** What a subagent said as it worked, before its answer. */
  | { readonly type: 'subagent_message'; readonly id: string; readonly text: string }
  | {
      readonly type: 'subagent_completed';
      readonly id: string;
      readonly text: string;
      readonly tokensUsed?: number;
      readonly error?: string;
      /** It ended because it was stopped (by the person, or by the agent), not because it failed. */
      readonly stopped?: true;
    }
  /** Everything the agent runs in the background now; it replaces the list before, so a missed end cannot leave work shown running. */
  | { readonly type: 'background_work'; readonly work: ReadonlyArray<AgentBackgroundWork> }
  /** Every time the agent set itself to come back; it replaces the list before. Not recorded in the log: it is what is planned now. */
  | { readonly type: 'scheduled_wakeups'; readonly wakeups: ReadonlyArray<AgentScheduledWakeup> }
  /** One background work ended; `output` is what a command printed last. */
  | {
      readonly type: 'background_work_ended';
      readonly id: string;
      readonly kind: AgentBackgroundWork['kind'];
      readonly label: string;
      readonly status: AgentWorkEnd;
      readonly summary?: string;
      readonly output?: string;
    }
  /** How much of the person's account the agent may still use; a reached limit ends the turn without a raw error. */
  | { readonly type: 'account_limit'; readonly limit: AgentAccountLimit }
  | { readonly type: 'usage'; readonly usage: TokenUsage }
  /** How many tokens the agent's context holds now, when its usage is not per call (a whole turn's total). */
  | { readonly type: 'context_used'; readonly tokens: number }
  /** The context window the agent runs the model with, as it reports it after a response. */
  | { readonly type: 'context_window'; readonly model: string; readonly tokens: number }
  /** Ephemeral live progress or liveness heartbeat (not persisted to the event log). */
  | ({ readonly type: 'activity' } & TurnActivitySignal)
  | { readonly type: 'error'; readonly message: string; readonly retryable: boolean };
