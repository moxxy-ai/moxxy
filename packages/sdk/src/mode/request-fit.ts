import { exceedsBudget, requestRoom, resolveModelContext, runCompactionIfNeeded } from '../compactor-helpers.js';
import type { ModeContext } from '../mode.js';
import type { ProviderMessage } from '../provider.js';
import { forecastRequestTokens, type RequestForecast } from '../request-forecast.js';
import { requestPayload } from './collect-stream.js';

/**
 * Make room for the next request before it is sent, between the steps of the
 * running request, the way Codex compacts mid-turn. The loop projects the log
 * and forecasts the whole request (instructions, tool definitions, history):
 *
 *  - over: the request plus room for the reply does not fit. The compactor is
 *    asked for room until it fits, a few rounds at most.
 *  - nearly full: the request passed 90% of the usable window. The compactor
 *    is asked once, so the steps still to come have room, but not again until
 *    the context has grown by a twentieth of the window: summarizing on every
 *    step would cost a model call each time and save nothing.
 *
 * Only model calls are repeated here; no tool runs.
 */

export interface Projection {
  readonly messages: ReadonlyArray<ProviderMessage>;
  readonly stablePrefixIndex: number;
}

export interface FittedRequest extends Projection {
  readonly forecast: RequestForecast;
  /** Forecast right after the last attempt to make room, for the next call's growth check. */
  readonly roomMadeAt?: number;
}

export interface FitOptions {
  /** The limit the server enforced when it last rejected a request this turn. */
  readonly serverLimit?: number;
  /** Forecast right after the previous attempt to make room this turn. */
  readonly roomMadeAt?: number;
}

export type Room = 'fits' | 'nearly_full' | 'over';

/** Compactions tried for one request before sending it anyway and letting the server decide. */
const MAX_FIT_COMPACTIONS = 3;
/** Growth needed before a nearly full context is compacted again. */
const MIN_GROWTH_SHARE = 0.05;
const MIN_GROWTH_TOKENS = 1_024;

export async function projectWithinWindow(
  ctx: ModeContext,
  project: () => Projection,
  opts: FitOptions = {},
): Promise<FittedRequest> {
  let projection = project();
  let forecast = forecastFor(ctx, projection.messages);
  let roomMadeAt = opts.roomMadeAt;
  for (let round = 0; round < MAX_FIT_COMPACTIONS; round++) {
    const room = roomFor(ctx, forecast.tokens, opts.serverLimit);
    if (room === 'fits') break;
    if (room === 'nearly_full' && (round > 0 || !grownSince(ctx, roomMadeAt, forecast.tokens))) break;
    const compacted = await runCompactionIfNeeded(ctx, {
      force: true,
      forecastTokens: forecast.tokens,
      ...(opts.serverLimit !== undefined ? { overflow: { limitTokens: opts.serverLimit } } : {}),
    });
    // Even an attempt that found nothing to summarize counts: retrying it on
    // the next step, with the same steps, would find nothing again.
    roomMadeAt = forecast.tokens;
    if (!compacted || ctx.signal.aborted) break;
    const smaller = project();
    const next = forecastFor(ctx, smaller.messages);
    projection = smaller;
    const shrank = next.chars < forecast.chars;
    forecast = next;
    roomMadeAt = forecast.tokens;
    if (!shrank) break;
  }
  return { ...projection, forecast, ...(roomMadeAt !== undefined ? { roomMadeAt } : {}) };
}

export function forecastFor(ctx: ModeContext, messages: ReadonlyArray<ProviderMessage>): RequestForecast {
  const payload = requestPayload(ctx, messages);
  return forecastRequestTokens({
    log: ctx.log,
    provider: ctx.provider.name,
    model: ctx.model,
    request: { messages: payload.messages, ...(payload.tools ? { tools: payload.tools } : {}) },
  });
}

/** Where a request of `tokens` stands against the window. Unknown windows always fit. */
export function roomFor(ctx: ModeContext, tokens: number, serverLimit?: number): Room {
  const resolved = resolveModelContext(ctx);
  if (!resolved) return 'fits';
  const room = requestRoom(resolved, serverLimit);
  if (tokens + room.reserveForOutput > room.contextWindow) return 'over';
  return exceedsBudget({ ...room, estimatedTokens: tokens }) ? 'nearly_full' : 'fits';
}

/** Has the context grown enough since room was last made to be worth another try? */
function grownSince(ctx: ModeContext, roomMadeAt: number | undefined, tokens: number): boolean {
  if (roomMadeAt === undefined) return true;
  const window = resolveModelContext(ctx)?.contextWindow ?? 0;
  return tokens - roomMadeAt >= Math.max(MIN_GROWTH_TOKENS, Math.floor(window * MIN_GROWTH_SHARE));
}
