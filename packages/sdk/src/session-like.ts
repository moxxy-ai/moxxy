import type { MoxxyEvent, TriggerOrigin, UserPromptAttachment } from './events.js';
import type { SessionId, TurnId } from './ids.js';
import type { CapabilitySpec } from './isolation.js';
import type { EventLogReader } from './log.js';
import type { ApprovalResolver, ModeBadge } from './mode.js';
import type { SessionQuestions } from './question.js';
import type { PermissionResolver } from './permission.js';
import type { AgentBackgroundWork, AgentScheduledWakeup, AgentCliReport, ModelDescriptor, ProviderKeyValidation, ReasoningEffort } from './provider.js';
import type { PluginSetupSpec } from './schemas.js';
import type { ToolIcon } from './tool-icon.js';
import type { ToolCompactPresentation } from './tool.js';
import type { ClientChromeItem } from './client-chrome.js';
import type { ComputerControlService } from './computer-control.js';

/**
 * Options accepted by `SessionLike.runTurn`. Defined here (rather than in
 * `@moxxy/core`) so the runner client and any consumer can reference it
 * without importing the runtime. `@moxxy/core` re-exports it.
 */
export interface RunTurnOptions {
  readonly model?: string;
  /** Optional context-window estimate for a custom model that is not in the provider catalog. */
  readonly contextWindow?: number;
  readonly systemPrompt?: string;
  readonly maxIterations?: number;
  /**
   * Per-turn abort signal. Aborting it cancels this turn without tainting
   * the session's own controller (e.g. "user hit Esc on a runaway loop").
   */
  readonly signal?: AbortSignal;
  /** Inline attachments shipped alongside the prompt (images, audio, stdin). */
  readonly attachments?: ReadonlyArray<UserPromptAttachment>;
  /**
   * Provenance for a machine-initiated turn (a fired webhook/schedule/workflow).
   * Stamped onto the resulting {@link UserPromptEvent} so renderers show a
   * compact "trigger fired" marker instead of the raw synthesized prompt. Omit
   * for an ordinary user-typed turn.
   */
  readonly origin?: TriggerOrigin;
  /**
   * Pre-minted turn id. When omitted, `runTurn` mints one. The runner passes
   * this so it can return the id to the client *before* the turn starts and
   * associate per-turn permission prompts with the originating client.
   */
  readonly turnId?: TurnId;
}

/**
 * The read side of the event log plus the live subscription a channel needs
 * to render in real time. A `RemoteSession` backs this with a local mirror
 * fed by the runner's event stream; a local `Session` backs it with the real
 * `EventLog`.
 */
export interface SessionLogReader extends EventLogReader {
  subscribe(fn: (event: MoxxyEvent) => void | Promise<void>): () => void;
}

/** How a provider authenticates. UIs use this to decide whether to
 *  show an API-key field or kick off an OAuth flow. */
export type ProviderAuthKind = 'api-key' | 'oauth';

/** Serializable provider metadata (models + context windows + auth)
 *  for display. */
export interface ProviderInfo {
  readonly name: string;
  readonly models: ReadonlyArray<ModelDescriptor>;
  /** The light model a new conversation starts on while the person chose no
   *  default (see `startingModel`); absent when the provider names none. */
  readonly starterModel?: string;
  /** 'oauth' when the provider declares an oauth login on its plugin
   *  definition, 'api-key' otherwise. Defaults to 'api-key' for
   *  providers that don't declare. */
  readonly authKind: ProviderAuthKind;
  /** For an agent connection, the agent's name as the person knows it ("Codex"). */
  readonly agentName?: string;
  /** For an agent connection, the last check of its CLI; absent until the first check ends, and from older runners. */
  readonly agentCli?: AgentCliReport;
  /** True when the provider's plugin can list its models live (e.g.
   *  via /v1/models). Lets the desktop's model picker show a
   *  "Fetch live" affordance only where it makes sense. */
  readonly supportsLiveModelDiscovery: boolean;
  /**
   * False when the user disabled this provider (it stays registered but can't
   * be activated and is excluded from boot's candidate walk). Optional for
   * wire back-compat — an older runner omits it; treat absent as enabled.
   */
  readonly enabled?: boolean;
}

/** Serializable tool metadata for status lines / slash menus / compact rendering. */
export interface ToolInfo {
  readonly name: string;
  readonly description: string;
  /** Compact presentation hint (plain data - crosses the wire intact). */
  readonly compact?: ToolCompactPresentation;
  /** Declared icon, so a surface renders the tool's own choice, not a guess. */
  readonly icon?: ToolIcon;
}

/** Serializable skill metadata. */
export interface SkillInfo {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  /** Other names an @ mention can use; the first is what the @ menu inserts. */
  readonly aliases?: ReadonlyArray<string>;
  /** How the @ menu shows the skill ("Computer Use"); a skill with one is offered first. */
  readonly label?: string;
}

/** Serializable slash-command metadata for the picker / `/help`. */
export interface CommandInfo {
  readonly name: string;
  readonly description: string;
  readonly aliases?: ReadonlyArray<string>;
  readonly channels?: ReadonlyArray<string>;
  readonly pendingNotice?: string;
}

/** Product-facing summary of organization policy active for a session. */
export interface GovernanceInfo {
  readonly managed: true;
  /** Signed bundle id when available, otherwise a neutral organization label. */
  readonly label: string;
  /** A verified cached bundle is in force because its remote source was unavailable. */
  readonly stale?: boolean;
}

/**
 * A wire-friendly snapshot of a session's registries - everything a channel
 * needs to *render* (status line, pickers, slash suggestions) without
 * reaching into live registry objects (`LLMProvider`, `ModeDef`, `ToolDef`)
 * whose methods can't cross a transport. A local `Session` builds it from its
 * registries; a `RemoteSession` fetches it from the runner and refreshes it
 * when the runner reports `info.changed`.
 */
export interface SessionInfo {
  readonly sessionId: SessionId;
  readonly cwd: string;
  /** Present only when a system profile or signed policy bundle governs the run. */
  readonly governance?: GovernanceInfo;
  /** Bounded status-slot items contributed by loaded plugins. */
  readonly clientChrome?: ReadonlyArray<ClientChromeItem>;
  readonly activeProvider: string | null;
  readonly providers: ReadonlyArray<ProviderInfo>;
  readonly activeMode: string | null;
  /**
   * Presentation hint for the active mode, when it advertises one (see
   * {@link ModeBadge}). Lets channels render a persistent accent badge for
   * autonomous modes like goal mode. `null` when no mode is active or the
   * active mode declares no badge.
   */
  readonly activeModeBadge: ModeBadge | null;
  readonly modes: ReadonlyArray<string>;
  readonly tools: ReadonlyArray<ToolInfo>;
  readonly skills: ReadonlyArray<SkillInfo>;
  readonly commands: ReadonlyArray<CommandInfo>;
  /** Provider names the runner has activated (credentials resolved). */
  readonly readyProviders: ReadonlyArray<string>;
  readonly hasTranscriber: boolean;
  /** Name of the active transcriber, or null. Lets a thin client proxy STT. */
  readonly activeTranscriber: string | null;
  /** Whether any text-to-speech backend is registered. */
  readonly hasSynthesizer: boolean;
  /** Name of the active synthesizer, or null. Lets a thin client proxy TTS
   *  (the desktop routes "Read aloud" through it; null → OS voice fallback). */
  readonly activeSynthesizer: string | null;
  /** Tool calls run without asking in this conversation (see `auto-approve.ts`).
   *  Absent from runners that predate the shared switch. */
  readonly autoApprove?: boolean;
  /**
   * How deeply the model thinks in this conversation: a set effort, `default` when reasoning is on at the
   * provider's own default effort, null when it is off. Absent from older runners.
   */
  readonly reasoningEffort?: ReasoningEffort | 'default' | null;
  /** Whether turns ask for the provider's faster tier. Absent from older runners. */
  readonly fast?: boolean;
  /**
   * The model a turn runs on when it names none: the one the conversation last ran on, else the one set as the
   * active provider's default, else the first that provider lists. Absent without an active provider, and from older runners.
   */
  readonly defaultModel?: string;
  /** Turns running now, whichever client (or in-process channel) started them.
   *  Reported by a runner to its clients; absent from runners that predate it. */
  readonly runningTurns?: ReadonlyArray<string>;
  /** What the conversation's agent runs in the background now; absent from runners that predate it. */
  readonly backgroundWork?: ReadonlyArray<AgentBackgroundWork>;
  /** When the conversation's agent set itself to come back by itself; absent from runners that predate it. */
  readonly scheduledWakeups?: ReadonlyArray<AgentScheduledWakeup>;
}

/**
 * Resolves a provider's stored credentials (vault tokens / API keys) into the
 * config object `providers.setActive` needs. The host installs one on a local
 * Session at boot; it is undefined across a `RemoteSession` transport (a closure
 * can't cross the wire — the runner side resolves credentials there instead).
 */
export type CredentialResolver = (providerName: string) => Promise<Record<string, unknown>>;

/** One server's status in {@link McpAdminView.listServers}. */
export interface McpServerStatusView {
  readonly name: string;
  readonly enabled: boolean;
  readonly connected: boolean;
}

export type McpEntryTest =
  | { readonly source: 'moxxy'; readonly ok: true; readonly toolCount: number }
  | { readonly source: 'moxxy'; readonly ok: false; readonly error: string };

/**
 * The slice of the MCP admin API a channel needs to drive the MCP picker and
 * status line. Present on a local Session when the MCP admin plugin is wired;
 * a `RemoteSession` leaves {@link SessionLike.mcpAdmin} undefined and the UI
 * degrades gracefully.
 */
/** An MCP server the person entered by hand. Secrets in `env`/`headers` are `${vault:NAME}` references, never plaintext. */
export interface McpAddServerEntry {
  readonly name: string;
  readonly kind: 'stdio' | 'http' | 'sse';
  readonly command?: string;
  readonly args?: ReadonlyArray<string>;
  readonly env?: Readonly<Record<string, string>>;
  readonly cwd?: string;
  readonly url?: string;
  readonly headers?: Readonly<Record<string, string>>;
}

export interface McpAdminView {
  /** Test the entry, save it with its tools and make them callable; rejects a taken name or an entry that does not connect. */
  addServer?(entry: McpAddServerEntry): Promise<{ readonly name: string; readonly toolCount: number }>;
  testServer?(name: string): Promise<McpEntryTest>;
  enableAndAttach(name: string): Promise<{ toolNames: ReadonlyArray<string> } | null>;
  detach(name: string): Promise<boolean>;
  listServers(): Promise<ReadonlyArray<McpServerStatusView>>;
}

/**
 * Editable fields of a stored (runtime-registered) provider entry. Mirrors
 * the persisted `providers.json` shape owned by `@moxxy/plugin-provider-admin`
 * minus the immutable identity (`name`, `kind`).
 */
export interface ProviderConfigurePatch {
  readonly baseURL?: string;
  readonly defaultModel?: string;
  /** Override the API-key env-var/vault name (`<NAME>_API_KEY` by default). */
  readonly envVar?: string;
  readonly models?: ReadonlyArray<ModelDescriptor>;
}

/**
 * The slice of the provider admin API a channel needs to edit a stored
 * (runtime-registered) provider in place. Present on a local Session when
 * `@moxxy/plugin-provider-admin` is wired (mirrors {@link McpAdminView});
 * a `RemoteSession` proxies it over the runner protocol (v7+). Built-in
 * providers are not configurable through this view — their config is code.
 */
export interface ProviderAdminView {
  /**
   * Patch a stored provider's entry: re-registers the live provider def and
   * persists the merged entry to providers.json. Throws a MoxxyError when no
   * stored provider has that name or the patch is inconsistent (e.g. a
   * defaultModel missing from the models list).
   */
  configure(name: string, patch: ProviderConfigurePatch): Promise<void>;
}

/** One workflow's summary for the `/workflows` modal. */
export interface WorkflowSummaryView {
  readonly name: string;
  readonly description: string;
  readonly enabled: boolean;
  readonly scope: string;
  readonly steps: number;
  /** Human-readable trigger summary, e.g. `cron(0 8 * * *)` or `on-demand`. */
  readonly triggers: string;
  /**
   * Session this workflow's triggered runs are pinned to (where they run +
   * display), or null when unpinned. Optional for wire back-compat — an older
   * runner omits it; the desktop treats absent as null.
   */
  readonly targetSessionId?: string | null;
}

/** Result of running a workflow from the modal. */
export interface WorkflowRunView {
  readonly ok: boolean;
  readonly output: string;
  readonly error?: string;
  readonly steps: ReadonlyArray<{ readonly id: string; readonly status: string; readonly error?: string }>;
  /**
   * Terminal status of the run. `paused` means it parked on an `awaitInput`
   * step and is awaiting the operator's reply (resume via {@link WorkflowsView.resume}
   * with `runId`). Optional for back-compat — absent from older hosts that
   * never paused. A run/resume that completes or fails reports those.
   */
  readonly status?: 'completed' | 'paused' | 'failed' | 'cancelled';
  /** Set when `status` is `paused` — pass to {@link WorkflowsView.resume}. */
  readonly runId?: string;
}

/** Validation result for a draft YAML — backs the visual builder (phase 2). */
export interface WorkflowValidateView {
  readonly ok: boolean;
  /** One readable line per issue; empty when `ok`. */
  readonly errors: ReadonlyArray<string>;
}

/** Result of persisting a workflow from the builder. */
export interface WorkflowSaveView {
  readonly name: string;
  readonly scope: string;
  readonly path: string;
}

/**
 * The slice of the workflows API a channel needs to drive the `/workflows`
 * modal (list, enable/disable toggle, run). Present on a local Session when
 * `@moxxy/plugin-workflows` is wired; a `RemoteSession` leaves
 * {@link SessionLike.workflows} undefined and the UI degrades gracefully.
 *
 * `validateDraft` / `save` / `getRun` back the upcoming visual workflow
 * builder (phase 2); they are optional so older hosts and remote sessions
 * stay capability-detectable — a channel must feature-check before calling.
 */
export interface WorkflowsView {
  delete?(name: string): Promise<void>;
  readonly approvals?: import('./workflow-approval.js').WorkflowApprovalsView;
  list(): Promise<ReadonlyArray<WorkflowSummaryView>>;
  setEnabled(name: string, enabled: boolean): Promise<void>;
  run(name: string): Promise<WorkflowRunView>;
  /** Parse + validate a draft YAML without saving it. */
  validateDraft?(yaml: string): Promise<WorkflowValidateView>;
  /**
   * Persist a workflow from full YAML (create or overwrite). `previousName`
   * (the name the builder loaded) supports rename: when it differs from the
   * YAML's name, the old file + registry entry are removed so a rename doesn't
   * leave an orphaned duplicate.
   */
  save?(yaml: string, previousName?: string): Promise<WorkflowSaveView>;
  /** Fetch one saved workflow's canonical YAML + on-disk metadata. */
  getRun?(name: string): Promise<{ readonly name: string; readonly scope: string; readonly path: string; readonly yaml: string } | null>;
  /**
   * Answer a paused workflow's `awaitInput` question and resume the run (the
   * human-in-the-loop flow). `runId` comes from the `workflow_paused` event;
   * `reply` is the operator's answer, fed into the paused step's child agent.
   * Resolves with the (now usually completed) run result. Optional so older
   * hosts / remote sessions stay capability-detectable — a channel must
   * feature-check before calling.
   */
  resume?(runId: string, reply: string): Promise<WorkflowRunView>;
}

/** One installable plugin in {@link PluginsAdminView.catalog}. */
export interface InstallablePluginView {
  readonly id: string;
  readonly label: string;
  readonly packageName: string;
  readonly installSpec: string;
  readonly kind?: string;
  readonly startCommand?: string;
  /** Registry contributions the package provides (category + name) — lets
   *  surfaces offer install-on-first-use for a missing capability. */
  readonly provides?: ReadonlyArray<{ readonly category: string; readonly name: string }>;
}

/** One loaded plugin in {@link PluginsAdminView.loaded}, grouped by `kinds`. */
export interface LoadedPluginView {
  readonly name: string;
  readonly version: string;
  /** Contribution categories (e.g. `['provider']`, `['tool','command']`). */
  readonly kinds: ReadonlyArray<string>;
  /**
   * True when discovered from `~/.moxxy/plugins` (installed on demand), false/
   * absent when statically bundled into the binary. Lets surfaces distinguish
   * "installed" from "built-in". Optional so a thin-client `RemoteSession` may
   * omit it (treated as built-in).
   */
  readonly installed?: boolean;
}

/** One swappable contribution within a {@link CategoryView}. */
export interface CategoryItemView {
  /** Contribution name (e.g. provider `anthropic`, compactor `summarize`). */
  readonly name: string;
  /** Whether this item is the active default for its category. */
  readonly isDefault: boolean;
}

/**
 * One registry category in {@link PluginsAdminView.categories} — the active
 * default plus the available items to swap between. Powers the per-category
 * tabs in the `/plugins` picker and the `list_defaults` tool.
 */
export interface CategoryView {
  /** Registry kind, e.g. `provider` | `compactor` | `mode`. */
  readonly category: string;
  /** Active default contribution name, or null when the category is empty. */
  readonly active: string | null;
  /** The protected floor's name (never disableable), or null when none. */
  readonly floor: string | null;
  /** Swappable contributions registered for this category. */
  readonly items: ReadonlyArray<CategoryItemView>;
}

/**
 * The slice of plugin management a channel needs to drive the `/plugins`
 * picker: which plugins are disabled, what's installable, and a persist+
 * hot-apply enable/disable toggle (plug/unplug). Present on a local Session
 * when `@moxxy/plugin-plugins-admin` is wired; a `RemoteSession` leaves
 * {@link SessionLike.pluginsAdmin} undefined and the UI degrades gracefully.
 */
export interface PluginsAdminView {
  /** Currently-loaded plugins with their contribution kinds (for kind tabs). */
  loaded(): ReadonlyArray<LoadedPluginView>;
  /** Package names currently disabled (config `plugins.packages[name].enabled=false`). */
  disabled(): ReadonlyArray<string>;
  /** Kernel package names that cannot be disabled (swap their default instead). */
  protectedPackages(): ReadonlyArray<string>;
  /** Curated installable-plugin catalog for the picker's "Installable" tab. */
  catalog(): ReadonlyArray<InstallablePluginView>;
  /** Persist `plugins.packages[name].enabled` AND apply it to the live session. */
  setEnabled(packageName: string, enabled: boolean): Promise<void>;
  /**
   * Per-category active default + swappable items (the swap axis). Powers the
   * `/plugins` category tabs and the `list_defaults` tool.
   */
  categories(): ReadonlyArray<CategoryView>;
  /**
   * Persist `plugins.<category>.default` AND apply it to the live session
   * (`setActive`). Rejects an unknown category or an unregistered name.
   */
  setCategoryDefault(category: string, name: string): Promise<void>;
  /**
   * Install a plugin (npm into `~/.moxxy/plugins`), persist its enable, and
   * hot-reload the plugin host so its contributions register live. Accepts a
   * catalog id, a package name, or a full npm spec. Resolves with the spec
   * that installed plus the diff of contribution names that registered,
   * keyed by kind (`tools`, `providers`, `modes`, …). Optional capability
   * per the seam convention: a `RemoteSession` leaves it undefined and the
   * picker falls back to printing the `moxxy plugins install` command.
   */
  install?(idOrSpec: string): Promise<{
    readonly installed: string;
    readonly registered: Readonly<Partial<Record<string, ReadonlyArray<string>>>>;
    /**
     * Combined capability surface of the tools this install registered —
     * the package's blast radius, so a channel can render post-install
     * consent (third-party packages) or an info line (first-party). Absent
     * when the install registered no tools or the host cannot introspect
     * isolation specs.
     */
    readonly capabilities?: {
      /** Tools that declared an isolation spec. */
      readonly declared: number;
      /** Tools the install registered. */
      readonly total: number;
      /** Widest-wins union of the declared specs. */
      readonly surface: CapabilitySpec;
      /** Tools with NO declaration: their surface is unknown, not empty. */
      readonly undeclaredTools?: ReadonlyArray<string>;
    };
    /** Present when the package declares a `moxxy.setup` step to complete. */
    readonly needsSetup?: { readonly title: string; readonly required: boolean };
  }>;
  /**
   * The package's declarative setup step (`moxxy.setup`), read from its
   * installed package.json — plain data, safe to render anywhere. Null when
   * absent. Powers the post-install dialog and `/setup`.
   */
  setupSpec?(packageName: string): Promise<PluginSetupSpec | null>;
  /**
   * Persist collected setup values: secrets → vault + `${vault:NAME}` option
   * ref; other kinds → `plugins.packages.<pkg>.options.<key>`. A complete
   * required setup re-enables the package; an incomplete one disables it
   * (mirrors the init wizard). Optional capability per the seam convention.
   */
  applySetup?(
    packageName: string,
    values: Readonly<Record<string, string | boolean>>,
  ): Promise<{ readonly complete: boolean; readonly missing: ReadonlyArray<string> }>;
}

/** IO a channel supplies to drive an interactive OAuth flow inside its own
 *  UI — mirrors `ProviderAuthContext` minus vault/headless (the host adds
 *  those). `write` receives the flow's progress lines (sign-in URL, status);
 *  `prompt` renders a single-line input (paste-back codes), masked for
 *  secrets. */
export interface ProviderConnectIo {
  readonly write: (chunk: string) => void;
  readonly prompt?: (question: string, opts?: { readonly mask?: boolean }) => Promise<string>;
}

/**
 * The slice of provider onboarding a channel needs to connect a provider
 * WITHOUT leaving the session: install it if it's catalog-only, collect +
 * validate + store an API key, or drive an OAuth sign-in. Present on a local
 * Session (wired by the CLI, which owns vault + catalog); a `RemoteSession`
 * leaves {@link SessionLike.providerSetup} undefined and the UI falls back
 * to pointing at `moxxy init` / `moxxy login`.
 */
export interface ProviderSetupView {
  /**
   * How this provider authenticates: from its registered def, else the
   * first-party catalog; null when the id is unknown to both.
   */
  authKind(providerId: string): 'apiKey' | 'oauth' | 'none' | null;
  /**
   * Ensure the provider's package is registered — a catalog-only provider is
   * npm-installed + enabled + hot-reloaded. Resolves false when the provider
   * still isn't registered afterwards (unknown id, bad install).
   */
  ensureInstalled(providerId: string): Promise<boolean>;
  /** Validate a key against the provider's own `validateKey` (if it has one). */
  testKey(providerId: string, key: string): Promise<ProviderKeyValidation>;
  /** Store the key in the vault under the provider's canonical key name and
   *  mark the provider ready for this session. */
  saveKey(providerId: string, key: string): Promise<void>;
  /**
   * Drive the provider's OAuth flow. `io` routes the flow's output/prompts
   * into the calling channel's UI; when omitted the host's default terminal
   * prompting applies (the clack path `moxxy init`/`moxxy login` use).
   * `opts.headless` forces the provider's no-browser (device-code) flow —
   * only meaningful for providers whose auth descriptor declares
   * `supportsHeadless`.
   */
  loginOAuth(
    providerId: string,
    io?: ProviderConnectIo,
    opts?: { readonly headless?: boolean },
  ): Promise<{ readonly accountId?: string | null; readonly expiresAt?: number }>;
}

/**
 * The session surface a `Channel` depends on, decoupled from whether the
 * session runs in-process (`@moxxy/core`'s `Session`) or is a thin-client
 * proxy (`RemoteSession` from `@moxxy/runner`). The same channel code drives
 * both - the runner/thin-client split hinges on this interface.
 *
 * Behavioral methods (`runTurn`, resolvers, `close`) and the live event log
 * are the contract; richer registry *behavior* (executing a tool, streaming a
 * provider) stays server-side and is never exposed here. For display, use the
 * serializable `getInfo()` snapshot instead of live registry objects.
 */
export interface SessionLike {
  readonly id: SessionId;
  readonly cwd: string;
  readonly log: SessionLogReader;
  runTurn(prompt: string, opts?: RunTurnOptions): AsyncIterable<MoxxyEvent>;
  setPermissionResolver(resolver: PermissionResolver): void;
  setApprovalResolver(resolver: ApprovalResolver | null): void;
  /** Wire-friendly registry snapshot for rendering. */
  getInfo(): SessionInfo;
  close(reason?: string): Promise<void>;

  /**
   * Authoritative session reset (`/new`): wipe the conversation history at
   * its source so it cannot resurrect. On an in-process `Session` this clears
   * the real `EventLog` (and, via the log's clear listeners, truncates the
   * persistence sidecar so `--resume` sees an empty session). On a
   * `RemoteSession` it invokes the runner's `session.reset` RPC — the runner
   * aborts in-flight turns, clears ITS log, and broadcasts a reset
   * notification so every attached mirror clears in lockstep. Optional
   * capability per the seam convention: callers MUST guard and fall back to
   * `log.clear()` when absent, and MUST surface a rejection instead of
   * claiming the history was cleared.
   */
  reset?(): Promise<void>;

  /**
   * Live runtime capabilities present only on an in-process Session; a
   * `RemoteSession` thin client leaves them undefined, so callers MUST guard.
   * For plain display prefer the serializable {@link getInfo} snapshot — these
   * are for the mutate/guard paths a channel drives (provider switch, MCP picker).
   */
  /** Providers whose credentials resolved this session (live, mutable). */
  readyProviders?: Set<string>;
  /** Re-resolves a provider's credentials before `providers.setActive`. */
  credentialResolver?: CredentialResolver;
  /**
   * Read the models of the connected providers that list them at runtime and
   * tell the clients. A `RemoteSession` gets them through the session info.
   */
  refreshProviderModels?(options?: { readonly signal?: AbortSignal; readonly refresh?: boolean }): Promise<void>;
  /** MCP admin slice backing the MCP picker / status line. */
  mcpAdmin?: McpAdminView;
  /** Provider admin slice — edit stored (runtime-registered) providers. */
  providerAdmin?: ProviderAdminView;
  /** Optional human control of the session's native Computer Use turns. */
  computerControl?: ComputerControlService;
  /** Workflows slice backing the `/workflows` modal. */
  workflows?: WorkflowsView;
  /** Plugin-management slice backing the `/plugins` picker. */
  pluginsAdmin?: PluginsAdminView;
  /** Provider onboarding slice backing in-channel connect (key entry / OAuth). */
  providerSetup?: ProviderSetupView;
  /**
   * Questions the agent asks the person. Open questions are read from the log
   * with `openQuestionsFromEvents`; this slice attaches a surface and answers.
   * Optional capability per the seam convention: callers MUST guard.
   */
  readonly questions?: SessionQuestions;
  /**
   * Re-read the merged config from disk and live-apply the safe subset —
   * backs the TUI /settings panel's write-then-apply. Structurally matches
   * @moxxy/config's ConfigApplyResult (the SDK stays config-free). Absent on
   * a RemoteSession: writes still land, but apply waits for a restart.
   */
  configAdmin?: {
    apply(): Promise<{
      readonly applied: ReadonlyArray<string>;
      readonly pending: ReadonlyArray<string>;
    }>;
  };
}
