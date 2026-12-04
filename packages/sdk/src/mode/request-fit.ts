import { requestRoom, resolveModelContext, runCompactionIfNeeded } from '../compactor-helpers.js';
import type { ModeContext } from '../mode.js';
import type { ProviderMessage } from '../provider.js';
import { forecastRequestTokens, type RequestForecast } from '../request-forecast.js';
import { requestPayload } from './collect-stream.js';

/**
 * Make the next request fit before it is sent. The loop projects the log,
 * forecasts the size of the whole request (instructions, tool definitions,
 * history), and when that plus room for the reply exceeds the window it asks
 * the compactor for room (which may summarize finished steps of this very
 * turn) and projects again. Only model calls are repeated here; no tool runs.
 */

export interface Projection {
  readonly messages: ReadonlyArray<ProviderMessage>;
  readonly stablePrefixIndex: number;
}

export interface FittedRequest extends Projection {
  readonly forecast: RequestForecast;
}

/** Compactions tried for one request before sending it anyway and letting the server decide. */
const MAX_FIT_COMPACTIONS = 3;

export async function projectWithinWindow(
  ctx: ModeContext,
  project: () => Projection,
  /** The limit the server enforced when it last rejected a request this turn. */
  serverLimit?: number,
): Promise<FittedRequest> {
  let projection = project();
  let forecast = forecastFor(ctx, projection.messages);
  for (let round = 0; round < MAX_FIT_COMPACTIONS && !fitsWindow(ctx, forecast.tokens, serverLimit); round++) {
    const compacted = await runCompactionIfNeeded(ctx, {
      force: true,
      forecastTokens: forecast.tokens,
      ...(serverLimit !== undefined ? { overflow: { limitTokens: serverLimit } } : {}),
    });
    if (!compacted || ctx.signal.aborted) break;
    const smaller = project();
    const next = forecastFor(ctx, smaller.messages);
    projection = smaller;
    const shrank = next.chars < forecast.chars;
    forecast = next;
    if (!shrank) break;
  }
  return { ...projection, forecast };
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

/** Does a request of `tokens` leave room for the reply? Unknown windows always fit. */
export function fitsWindow(ctx: ModeContext, tokens: number, serverLimit?: number): boolean {
  const resolved = resolveModelContext(ctx);
  if (!resolved) return true;
  const room = requestRoom(resolved, serverLimit);
  return tokens + room.reserveForOutput <= room.contextWindow;
}
