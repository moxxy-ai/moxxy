import type { ToolCallRequestedEvent } from './events.js';

export type PermissionMode = 'allow' | 'allow_session' | 'allow_always' | 'deny';

export interface PermissionDecision {
  readonly mode: PermissionMode;
  readonly reason?: string;
  /** Narrow an `allow_session` grant to calls with matching input values. */
  readonly sessionScope?: { readonly inputKeys: ReadonlyArray<string> };
  /**
   * This call was decided now: a prompt answered for it, or the run's own
   * allow-list or auto-approve. Left unset by a standing rule and by an earlier
   * answer reused, so a tool can tell consent to this call from a blanket one.
   */
  readonly decidedNow?: boolean;
}

export interface PermissionRule {
  readonly action: 'allow' | 'deny' | 'prompt';
  readonly pattern?: { name?: string | RegExp; inputMatches?: Record<string, string | RegExp> };
  /**
   * Apply this rule only when every declared path resolves inside the active
   * workspace. Core validates the real paths, including symlink targets.
   */
  readonly workspace?: {
    readonly pathInputs: ReadonlyArray<{
      readonly key: string;
      /** Missing input means the workspace root itself. */
      readonly defaultToWorkspace?: boolean;
    }>;
  };
  readonly reason?: string;
  /**
   * How far an "allow for this session" answer reaches for this tool: only
   * later calls with the same values under these input keys. For a tool whose
   * approval grants something by itself (access to an app), where a grant of
   * the whole tool would let every later, wider request through unasked.
   */
  readonly sessionScope?: { readonly inputKeys: ReadonlyArray<string> };
}

export interface PendingToolCall {
  readonly callId: ToolCallRequestedEvent['callId'];
  readonly name: string;
  readonly input: unknown;
  /**
   * Sequence number of the `tool_call_requested` event in the EventLog.
   * Optional because permission resolvers may construct PendingToolCalls
   * for evaluations that aren't yet on the log (e.g., hook rewrites).
   */
  readonly requestedAtSeq?: number;
}

/**
 * A standing "allow" rule a channel saves to the person's permissions.json:
 * the whole tool, or with `inputEquals` only calls whose inputs have exactly
 * these values (`null` for a left-out one).
 */
export interface StandingAllowRule {
  readonly name: string;
  readonly reason?: string;
  readonly inputEquals?: Readonly<Record<string, unknown>>;
}

export interface PermissionContext {
  readonly turnId?: string;
  /**
   * What the person is told of the call: the Moxxy tool's description, or an
   * agent's words on a tool of its own. Never look it up by the call's name,
   * which an agent's tool can share with a Moxxy tool.
   */
  readonly toolDescription?: string;
  /**
   * The rule declared by the tool this turn offers under the call's name. A
   * mode may offer tools the session registry does not hold (plan mode's
   * `plan_complete`), so the resolver needs it from the call site. For an
   * agent's own tool it says that the person decides, never what a Moxxy tool
   * of the same name declares.
   */
  readonly toolPermission?: PermissionRule;
  /**
   * The person answers even while auto-approve is on (standing rules still
   * decide first): the agent's own setting would have asked them, and they
   * never chose auto-approve for it.
   */
  readonly askPerson?: boolean;
  readonly skillContext?: string;
  readonly sessionId: string;
}

export interface PermissionResolver {
  readonly name: string;
  check(call: PendingToolCall, ctx: PermissionContext): Promise<PermissionDecision>;
  /** Host-scoped approval that unattended modes must not bypass. */
  mandatoryCheck?(call: PendingToolCall, ctx: PermissionContext): Promise<PermissionDecision | null>;
  /**
   * Optional prompt-free policy probe. Returns the decision the persistent
   * policy layer would make for this call (user deny/allow rules from
   * `~/.moxxy/permissions.json`, then the tool's own declared rule), or
   * `null` when no rule matches — WITHOUT falling through to the
   * interactive prompt path that `check` takes.
   *
   * Core's session resolver (the policy wrapper) implements this; bare
   * resolvers may omit it. Auto-approving modes (e.g. goal mode) consult it
   * before allowing, so a configured deny rule still denies in unattended
   * runs while nothing can ever block on a prompt.
   */
  policyCheck?(call: PendingToolCall, ctx: PermissionContext): Promise<PermissionDecision | null>;
}
