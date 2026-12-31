import type { MoxxyEvent, ToolCallRequestedEvent, ToolResultEvent } from './events.js';
import type { EventLogReader } from './log.js';
import type { PendingToolCall } from './permission.js';
import type { ProviderRequest } from './provider.js';
import type { SessionId, TurnId } from './ids.js';
import type { Principal } from './principal.js';
import type { ServiceRegistry } from './services.js';

export interface AppContext {
  readonly sessionId: SessionId;
  readonly cwd: string;
  readonly log: EventLogReader;
  readonly env: Readonly<Record<string, string | undefined>>;
  /**
   * Who the session is attributed to, when the surface could establish it.
   * This is what lets a policy or audit hook answer "who is asking" instead of
   * only "what is being asked". Absent means unattributed: a hook that gates on
   * identity must fail closed on `undefined` rather than assuming an admin.
   */
  readonly actor?: Principal;
  /**
   * Inter-plugin service registry — publish a service in `onInit` for sibling
   * plugins to consume in theirs. See {@link ServiceRegistry}.
   */
  readonly services: ServiceRegistry;
}

export interface TurnContext extends AppContext {
  readonly turnId: TurnId;
  readonly iteration: number;
}

export interface ToolCallContext extends TurnContext {
  readonly call: PendingToolCall;
}

export interface ToolResultContext extends TurnContext {
  readonly result: ToolResultEvent;
}

export type ToolCallVerdict =
  | { readonly action: 'allow' }
  | { readonly action: 'deny'; readonly reason: string }
  | { readonly action: 'rewrite'; readonly input: unknown };

export interface LifecycleHooks {
  onInit?(ctx: AppContext): void | Promise<void>;
  onTurnStart?(ctx: TurnContext): void | Promise<void>;
  onBeforeProviderCall?(req: ProviderRequest, ctx: TurnContext): ProviderRequest | void | Promise<ProviderRequest | void>;
  onToolCall?(ctx: ToolCallContext): ToolCallVerdict | void | Promise<ToolCallVerdict | void>;
  onToolResult?(ctx: ToolResultContext): ToolResultEvent | void | Promise<ToolResultEvent | void>;
  onEvent?(event: MoxxyEvent, ctx: AppContext): void | Promise<void>;
  onTurnEnd?(ctx: TurnContext): void | Promise<void>;
  /**
   * The conversation is being cleared (`/new`) and goes on empty under the same
   * id: end what belongs to the old one, such as an agent that remembers it.
   * What was said is still in the log here, and is gone once every plugin is done.
   */
  onReset?(ctx: AppContext): void | Promise<void>;
  onShutdown?(ctx: AppContext): void | Promise<void>;
  /**
   * What of this plugin still needs the process it runs in, in a few words
   * ("a command runs"), or nothing. Asked before a process nobody uses is
   * ended, and acted on at once, so the answer must not wait for anything. A
   * plugin with an `onShutdown` that does not declare this counts as in use.
   */
  onIdleCheck?(ctx: AppContext): string | undefined;
}

export interface HookDispatcher {
  dispatchInit(ctx: AppContext): Promise<void>;
  dispatchTurnStart(ctx: TurnContext): Promise<void>;
  dispatchBeforeProviderCall(req: ProviderRequest, ctx: TurnContext): Promise<ProviderRequest>;
  dispatchToolCall(ctx: ToolCallContext): Promise<ToolCallVerdict>;
  dispatchToolResult(ctx: ToolResultContext): Promise<ToolResultEvent>;
  dispatchEvent(event: MoxxyEvent, ctx: AppContext): Promise<void>;
  dispatchTurnEnd(ctx: TurnContext): Promise<void>;
  dispatchShutdown(ctx: AppContext): Promise<void>;
}

export type ToolCallRequest = ToolCallRequestedEvent;
