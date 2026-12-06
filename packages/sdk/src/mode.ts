import type { CacheStrategyDef } from './cache-strategy.js';
import type { CompactorDef } from './compactor.js';
import type { EmittedEvent, MoxxyEvent } from './events.js';
import type { HookDispatcher } from './hooks.js';
import type { ServiceRegistry } from './services.js';
import type { SessionId, TurnId } from './ids.js';
import type { EventLogReader } from './log.js';
import type { PermissionResolver } from './permission.js';
import type { LLMProvider, ReasoningEffort } from './provider.js';
import type { LoopGuardSettings } from './mode/stuck-loop.js';
import type { QuestionAskOptions, QuestionItem, QuestionOutcome } from './question.js';
import type { Skill } from './skill.js';
import type { SubagentSpawner } from './subagent.js';
import type { ToolDef } from './tool.js';

export interface ToolRegistry {
  list(): ReadonlyArray<ToolDef>;
  get(name: string): ToolDef | undefined;
  execute(name: string, input: unknown, signal: AbortSignal, opts?: ToolExecuteOpts): Promise<unknown>;
}

export interface ToolExecuteOpts {
  readonly callId?: string;
  readonly sessionId?: string;
  readonly turnId?: string;
  readonly log?: EventLogReader;
  readonly cwd?: string;
}

export interface SkillRegistry {
  list(): ReadonlyArray<Skill>;
  get(id: string): Skill | undefined;
  byName(name: string): Skill | undefined;
  filterByTriggers(prompt: string): ReadonlyArray<Skill>;
}

export interface PluginHostHandle {
  list(): ReadonlyArray<{
    name: string;
    version: string;
    loaded: boolean;
    /**
     * Contribution categories the plugin registered (e.g. `['provider']`,
     * `['tool','command']`). Lets a UI group plugins by kind. Optional so a
     * thin-client `RemoteSession` can omit it.
     */
    kinds?: ReadonlyArray<string>;
  }>;
  reload(): Promise<void>;
  /**
   * The plugin (package) that contributed the named tool, or undefined for
   * unknown / dynamically-attached tools. Optional so a thin-client
   * `RemoteSession` can omit it; powers plugin-level security routing
   * (`security.perPlugin`) and package-scoped audit views.
   */
  ownerOfTool?(toolName: string): string | undefined;
}

/**
 * Turn-boundary elision (context-on-demand) settings, resolved from config and
 * carried on the ModeContext. All fields optional; {@link runElisionIfNeeded}
 * applies defaults and floors (e.g. keepRecentTurns is floored at 2).
 */
export interface ElisionSettings {
  readonly enabled?: boolean;
  readonly keepRecentTurns?: number;
  readonly minContextRatioToElide?: number;
  readonly elideConversational?: boolean;
  readonly conversationalRecallThreshold?: number;
  readonly maxRecallBytes?: number;
  readonly neverElideTools?: ReadonlyArray<string>;
}

export interface ModeContext {
  readonly sessionId: SessionId;
  readonly turnId: TurnId;
  /**
   * The session's working directory and environment, mirrored from
   * {@link AppContext}. Threaded into the `dispatchToolCall` hook context so
   * `onToolCall` hooks that gate on cwd/env (path-based policy/security hooks)
   * see the real per-session values rather than empty placeholders. Tools
   * themselves get cwd via the tool registry's default; this carries the same
   * truth to the hook layer so the two never disagree.
   */
  readonly cwd: string;
  /**
   * The folder the person gave this chat, when it is not `cwd` (see
   * `working-directory.ts`); read once at the start of the turn. Moxxy's own
   * loop names it in every request and runs tools there by default. Agent
   * connections run their own tools and do not use it.
   */
  readonly workingDirectory?: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly model: string;
  /** User-supplied context-window estimate for a custom model, if known. */
  readonly contextWindowOverride?: number;
  readonly systemPrompt?: string;
  readonly provider: LLMProvider;
  readonly tools: ToolRegistry;
  /**
   * Every tool of the session, in any mode (`tools` is this turn's mode's,
   * plus any it adds for itself). An agent connection lists these to the
   * vendor agent, which reads its tool list once, and refuses a call to one
   * this mode does not offer.
   */
  readonly allTools?: ToolRegistry;
  readonly skills: SkillRegistry;
  readonly log: EventLogReader;
  readonly compactor: CompactorDef | null;
  /** Active prompt-caching strategy (or null when none is registered). */
  readonly cacheStrategy: CacheStrategyDef | null;
  /** Elision (context-on-demand) settings; undefined → defaults apply. */
  readonly elision?: ElisionSettings;
  /**
   * Send only always-on + loaded tool schemas and index the rest. Unset means
   * automatic: on once the registry holds more than `LAZY_TOOLS_AUTO_THRESHOLD` tools.
   */
  readonly lazyTools?: boolean;
  /**
   * Per-provider reasoning/thinking preference, resolved from the active
   * provider's config at session build. Forwarded to the provider as
   * `ProviderRequest.reasoning` by {@link collectProviderStream}, gated on the
   * active model's `supportsReasoning`. Absent/false → reasoning off.
   */
  readonly reasoning?: { readonly effort?: ReasoningEffort } | boolean;
  /** Ask for the provider's faster tier; forwarded only to a model with `supportsFast`. */
  readonly fast?: boolean;
  /**
   * The reminder at the end of a turn that ended on a step that did not get
   * done (config `context.unfinishedStepCheck`). Unset means on.
   */
  readonly unfinishedStepCheck?: boolean;
  readonly permissions: PermissionResolver;
  /**
   * Optional generic "ask the user a question" gate. Any loop strategy can
   * call this to surface a checkpoint to the user — plan-execute uses it
   * after producing a plan, but a code-execution loop could use it for
   * "run this command?" or a refactor loop for "apply this diff?". When
   * absent (headless / non-TTY), strategies should proceed as if the user
   * picked the default option, or fail closed depending on the strategy.
   */
  readonly approval?: ApprovalResolver;
  /**
   * Ask the person a Question in this turn (the conversation's Questions).
   * Absent where nobody can be asked (subagents, synthetic test contexts).
   */
  readonly ask?: (questions: ReadonlyArray<QuestionItem>, opts?: QuestionAskOptions) => Promise<QuestionOutcome>;
  readonly hooks: HookDispatcher;
  readonly pluginHost: PluginHostHandle;
  /** Inter-plugin service registry (mirrors {@link AppContext.services}). */
  readonly services: ServiceRegistry;
  readonly signal: AbortSignal;
  readonly maxIterations?: number;
  /**
   * Loop-guard tuning (config `context.loopGuard`), forwarded to each mode's
   * stuck-loop detector. When omitted the detector uses its defaults.
   */
  readonly loopGuard?: LoopGuardSettings;
  /**
   * Spawn one or more child agents that share the parent's registries
   * but run in isolation. Children stream their events back to the
   * parent log as `plugin_event` records with `subagent_*` subtypes.
   * Absent in synthetic test contexts that don't model a full Session.
   */
  readonly subagents?: SubagentSpawner;
  /**
   * True when this context belongs to a spawned child agent (set by the
   * subagent runtime). The shared ReAct loop disarms turn-end checkpoints in
   * subagent sessions — the recursion backstop that keeps a checkpoint which
   * (mistakenly) spawns a child in a checkpoint-bearing mode from gating the
   * child's turn-end and recursing forever.
   */
  readonly isSubagent?: boolean;
  /**
   * Request the session switch its active mode AFTER this turn fully drains.
   * Used by terminal workflow modes (BMAD finishing its last phase) to hand
   * control back to a normal mode so the next message isn't trapped in the
   * workflow, and by {@link ModeDef.transient} modes (goal) to disarm
   * themselves once their objective concludes. The switch is applied
   * post-turn by the runner; an unknown / unregistered mode name is ignored.
   * Absent in synthetic test contexts.
   */
  readonly requestModeSwitch?: (modeName: string) => void;
  /**
   * Name of the mode that was active before the current one (per the mode
   * registry), when known. Lets a {@link ModeDef.transient} mode hand control
   * back to whatever the user was in before arming it (`/goal` from research
   * mode reverts to research, not blindly to default). Absent when the
   * registry has no history (first mode of the session) or in synthetic test
   * contexts — callers should fall back to `'default'`.
   */
  readonly previousModeName?: string;
  emit(event: EmittedEvent): Promise<MoxxyEvent>;
}

/**
 * Generic approval-dialog request. The TUI renders `title` as the header,
 * `body` as a verbatim block (plan text, diff, command preview, etc.), and
 * a single-select list of `options`. An option may set `requestsText` so
 * the dialog prompts for follow-up text after selection (e.g. redraft
 * feedback). `kind` is a loose tag the dialog/CLI can use for styling.
 */
export interface ApprovalRequest {
  readonly title: string;
  readonly body: string;
  readonly options: ReadonlyArray<ApprovalOption>;
  readonly defaultOptionId?: string;
  readonly kind?: string;
}

export interface ApprovalOption {
  readonly id: string;
  readonly label: string;
  readonly hotkey?: string;
  readonly description?: string;
  readonly requestsText?: boolean;
  readonly textPrompt?: string;
  readonly danger?: boolean;
}

export interface ApprovalDecision {
  readonly optionId: string;
  /** Free-text follow-up the user typed when the option had `requestsText: true`. */
  readonly text?: string;
}

export interface ApprovalResolver {
  readonly name: string;
  confirm(req: ApprovalRequest, context?: { readonly turnId: string }): Promise<ApprovalDecision>;
}

/**
 * Optional presentation hint a mode can advertise so channels render a
 * persistent, accent-coloured badge while it is active — even mid-run,
 * when the usual mode footer is hidden behind a "Thinking" marker. This
 * lets a high-autonomy mode (e.g. goal mode, which auto-approves tools and
 * keeps working unattended) always be obvious to the user. Modes that omit
 * it get the plain `mode: <name>` footer treatment.
 *
 * Carried on {@link SessionInfo.activeModeBadge} so thin clients (desktop
 * over RPC) see it too — keep it plain data (it crosses the wire).
 */
export interface ModeBadge {
  /** Short, uppercase label for the badge (e.g. "GOAL"). Keep it tiny. */
  readonly label: string;
  /**
   * Accent tone each channel maps to its palette. `attention` for
   * elevated / autonomous modes the user must always notice; `info` for a
   * quieter highlight. Defaults to `info` when omitted.
   */
  readonly tone?: 'attention' | 'info';
}

export interface ModeDef {
  readonly name: string;
  /**
   * One-line summary of what this mode does. Rendered next to the mode
   * name in the TUI /mode picker so users have context without
   * memorising plugin internals. Keep short — the picker truncates.
   */
  readonly description?: string;
  /**
   * Optional presentation hint. When set, channels surface a persistent
   * accent badge while this mode is active. See {@link ModeBadge}.
   */
  readonly badge?: ModeBadge;
  /**
   * Marks a "special" mode — one the user does NOT pick from `/mode`. Set this
   * and the mode is, uniformly across every surface (TUI, desktop):
   *   - **hidden** from every mode list / picker (presence), and
   *   - **refused** by the normal mode-switch by name (execution) — it can only
   *     be entered through its own invocation (a slash command, a spawned
   *     agent's `MOXXY_MODE`, …) via the raw registry `setActive`.
   * The mode stays registered + runnable; it's just never *offered* or
   * name-switched. Extensible: any number of special modes opt in the same way. See {@link isSelectableMode}.
   */
  readonly special?: ModeSpecial;
  /**
   * Marks a mode that arms for a SINGLE objective rather than becoming the
   * session's standing behavior (goal mode). Uniformly across surfaces:
   *
   *   - it is never persisted as the category default (`plugins.mode.default`)
   *     — `/goal` once must not make every future session boot autonomous;
   *   - a persisted/config default naming it is refused at boot (the
   *     protected default stays active instead);
   *   - the mode itself is expected to hand control back (via
   *     `ctx.requestModeSwitch`, typically to `ctx.previousModeName`) when
   *     its objective concludes.
   *
   * Switching INTO it (picker, `/goal`, `setMode` RPC) still works normally.
   */
  readonly transient?: boolean;
  run(ctx: ModeContext): AsyncIterable<MoxxyEvent>;
}

/** Descriptor for a {@link ModeDef.special} mode — see that field. */
export interface ModeSpecial {
  /**
   * Human-facing entry point that enters this mode, e.g. `'goal'` (the
   * `/goal` command). Surfaced when the user tries to pick/switch it ("entered
   * via /goal") so the UI can point at the right action.
   */
  readonly invokedBy?: string;
}

/**
 * Whether a mode is user-selectable — i.e. NOT a {@link ModeDef.special} mode.
 * The single predicate every surface (TUI/desktop mode lists + the
 * by-name mode-switch) uses to filter/refuse special modes uniformly. The
 * parameter is intentionally loose (`{ special? }`) so it also applies to the
 * minimal `{ name }` rows the swap-UI registries expose — non-mode defs simply
 * carry no `special` and are always selectable.
 */
export function isSelectableMode(mode: { readonly special?: unknown }): boolean {
  return mode.special === undefined;
}

/**
 * Legacy mode-name → current-name map for backward compatibility. Modes were
 * renamed/slimmed: `tool-use`→`default`, `deep-research`→`research`, and the
 * removed `plan-execute`/`bmad`/`developer` modes fall back to `default`. Any
 * mode name arriving from persisted or external state — config files,
 * `~/.moxxy/preferences.json`, a desktop workspace's stored mode, a runner
 * `setMode` RPC — is funneled through {@link migrateModeName} so an old name
 * resolves to the current one instead of crashing with "Mode not registered".
 */
const LEGACY_MODE_NAMES: Readonly<Record<string, string>> = {
  'tool-use': 'default',
  'deep-research': 'research',
  'plan-execute': 'default',
  bmad: 'default',
  developer: 'default',
};

/** Map a possibly-legacy mode name to its current name (identity if unknown). */
export function migrateModeName(name: string): string {
  // Own-property check: `name` is externally-sourced (config / preferences /
  // setMode RPC). A bare `LEGACY_MODE_NAMES[name]` index would resolve inherited
  // Object.prototype members (`toString`, `constructor`, `__proto__`, …) — all
  // truthy Functions, so `?? name` would NOT fall through and the function would
  // return a Function, breaking its `string` contract and shadowing a mode
  // legitimately named `toString`.
  return Object.hasOwn(LEGACY_MODE_NAMES, name) ? LEGACY_MODE_NAMES[name]! : name;
}
