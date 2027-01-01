import type {
  QuestionAsker,
  AppContext,
  ApprovalResolver,
  CacheStrategyDef,
  CompactorDef,
  ElisionSettings,
  HookDispatcher,
  LLMProvider,
  LoopGuardSettings,
  ModeDef,
  PermissionResolver,
  PluginHostHandle,
  ReasoningEffort,
  SessionId,
  SkillRegistry,
  TurnActivity,
  TurnId,
} from '@moxxy/sdk';

import type { EventLog } from './events/log.js';
// The concrete `Session` carries core's own richer tool registry (extra
// methods the SDK surface doesn't model); use it here so consumers like
// `buildFilteredToolRegistry` keep type-checking.
import type { ToolRegistry } from './registries/tools.js';

/**
 * The slice of the concrete `Session` that the turn driver (`run-turn.ts`)
 * and the subagent runtime (`subagents/spawn.ts`, `subagents/events.ts`)
 * actually consume. Those modules depend on *this* interface rather than
 * importing the `Session` class directly.
 *
 * Why: `session.ts` value-imports `runTurn`, so if `run-turn.ts` (and the
 * subagent modules it pulls in) imported the `Session` class back, the
 * package would have an import cycle — flagged by `pnpm check:deps` because
 * dependency-cruiser tracks type-only edges (`tsPreCompilationDeps`). Routing
 * through this leaf contract keeps the value graph a DAG
 * (`session → run-turn → subagents → spawn → events`) with no edges pointing
 * back at `session.ts`.
 *
 * `Session implements SessionRuntime`, so the contract can't silently drift
 * from the class it abstracts.
 */
export interface SessionRuntime {
  readonly id: SessionId;
  readonly log: EventLog;
  readonly signal: AbortSignal;
  readonly tools: ToolRegistry;
  readonly skills: SkillRegistry;
  readonly providers: { getActive(): LLMProvider };
  readonly modes: {
    getActive(): ModeDef;
    list(): ReadonlyArray<ModeDef>;
    has(name: string): boolean;
    /** Post-turn mode hand-off (one mode handing back to another). Throws on an
     *  unknown name; run-turn guards the call. */
    setActive(name: string): void;
    /** Mode active before the current one (or null) — surfaced onto the
     *  ModeContext so a transient mode (goal) can revert to it. */
    getPreviousActiveName(): string | null;
  };
  readonly compactors: { getActive(): CompactorDef | null };
  readonly cacheStrategies: { getActive(): CacheStrategyDef | null };
  readonly resolver: PermissionResolver;
  readonly approvalResolver: ApprovalResolver | null;
  /** The conversation's Questions; a turn asks through them (`ModeContext.ask`). */
  readonly questions?: {
    readonly ask: QuestionAsker;
    /** Close the questions other turns still wait on: the person wrote again instead of answering. */
    closeOnNewMessage(turnId: TurnId): Promise<unknown>;
  };
  readonly elisionSettings: ElisionSettings | null;
  readonly lazyTools: boolean | undefined;
  readonly unfinishedStepCheck: boolean | undefined;
  /** Reasoning/thinking preference (effort), forwarded to each turn's ModeContext. */
  readonly reasoning?: { readonly effort?: ReasoningEffort } | boolean | undefined;
  /** The reasoning a turn runs with: `reasoning`, or low on an agent connection without an effort set. */
  turnReasoning(): { readonly effort?: ReasoningEffort } | boolean | undefined;
  readonly fast?: boolean;
  /** Stuck-loop guard tuning, forwarded to each turn's ModeContext. */
  readonly loopGuard?: LoopGuardSettings;
  readonly dispatcher: HookDispatcher;
  readonly pluginHost: PluginHostHandle;
  /**
   * Model id resolved by the most recent `runTurn()` on this session, except
   * for a trigger that named a model of its own.
   * Out-of-band spawns (workflow triggers, schedulers) read this so their
   * children inherit whatever the user is currently talking to instead of a
   * stale hardcoded default. Last-writer-wins under concurrent turns — it is
   * a "current conversation model" hint, not a per-turn record. Null until
   * the first turn resolves a model.
   */
  lastResolvedModel: string | null;
  /** The provider of `lastResolvedModel`, so a switch of provider does not carry it over. */
  lastResolvedProvider: string | null;
  /** The model each provider runs when a turn names none and the conversation has not run yet. */
  readonly defaultModels?: Readonly<Record<string, string>>;
  /** The turns that run now, whoever drives them. One set for every view of the session. */
  readonly runningTurns?: Set<TurnId>;
  /** Settles once auto-approve says how the active agent runs, which may still be being read as a message comes. */
  autoApproveSettled?: (signal: AbortSignal) => Promise<void>;
  /** Set while the conversation is being cleared: a message that comes meanwhile waits, and opens the new one. */
  clearing?: Promise<void>;
  /** How many times clearing the conversation was asked for: what began before the last of them belongs to the old one. */
  readonly clearings?: number;
  /** Reads the skill folders again; a turn does so first, so a skill saved while the chat was open counts. */
  refreshSkills?: () => Promise<void>;
  startTurn(): { turnId: TurnId };
  appContext(): AppContext;
  /** Broadcast ephemeral turn progress/heartbeat without writing to the event log. */
  emitTurnActivity?(activity: TurnActivity): void;
}
