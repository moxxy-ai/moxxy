import { pageEvents, readSessionEventPage } from '@moxxy/core';
import { historyPageForClient, readAttachmentChunk, type AttachmentChunk, type MoxxyEvent } from '@moxxy/sdk';
import {
  commandRunParamsSchema,
  modeSetActiveParamsSchema,
  permissionAddAllowParamsSchema,
  sessionLoadHistoryParamsSchema,
  sessionReadAttachmentParamsSchema,
  sessionReadBackgroundOutputParamsSchema,
  sessionRecordExchangeParamsSchema,
  sessionSetAutoApproveParamsSchema,
  sessionStopBackgroundWorkParamsSchema,
  sessionSetReasoningParamsSchema,
  sessionSetFastParamsSchema,
  type CommandRunResult,
  type SessionLoadHistoryResult,
  type SessionReadBackgroundOutputResult,
  type SessionRecordExchangeResult,
  type SessionStopBackgroundWorkResult,
} from '../protocol.js';
import type { HandlerContext } from './context.js';

export function handleModeSetActive(ctx: HandlerContext, raw: unknown): Record<string, never> {
  const { name } = modeSetActiveParamsSchema.parse(raw);
  // setActive fires onActiveChange → broadcastInfo (wired in the ctor), so
  // no explicit broadcast needed here.
  ctx.session.modes.setActive(name);
  return {};
}

/**
 * Set the session's reasoning/thinking effort (v9). Mirrors the CLI's proven
 * `config.context.reasoning` path: `off` clears the preference, the others map
 * onto `session.reasoning = { effort }`. `run-turn` forwards it to each turn's
 * ModeContext, and `collectProviderStream` gates it on the active model's
 * `supportsReasoning` flag — so a provider that ignores the knob is unaffected.
 * Broadcast the fresh snapshot so attached clients reflect the new effort.
 */
export function handleSessionSetReasoning(
  ctx: HandlerContext,
  raw: unknown,
): Record<string, never> {
  const { effort } = sessionSetReasoningParamsSchema.parse(raw);
  ctx.session.reasoning = effort === 'off' ? undefined : { effort };
  ctx.broadcastInfo();
  return {};
}

/** Switch the provider's faster tier (v24); `run-turn` forwards it to models with `supportsFast`. */
export function handleSessionSetFast(ctx: HandlerContext, raw: unknown): Record<string, never> {
  ctx.session.fast = sessionSetFastParamsSchema.parse(raw).enabled;
  ctx.broadcastInfo();
  return {};
}

/**
 * Page the runner's AUTHORITATIVE event history (v10). Backs the desktop's
 * dual-history retirement — the renderer reads transcript history from here
 * instead of its own NDJSON store. Newest-first paging: `before: null` is the
 * newest page; `prevCursor` is the cursor for the next older page (`null` once
 * the start of history is reached).
 *
 * Source of truth: the runner's in-memory `EventLog` is the live, append-only
 * authority and (for the runner's own session) always holds the conversation
 * from seq 0 — `restoreEvents` re-sequences a resumed log to 0..n-1 and live
 * turns append from there. So when `log.baseSeq === 0` we page straight out of
 * the in-memory log (no disk read; includes live-streamed events not yet
 * flushed). The disk reader is the fallback for the "log isn't all in memory"
 * case (a future tail-seeded log, `baseSeq > 0`): it pages one window out of the
 * persisted JSONL without re-materializing the whole conversation. Both paths
 * share {@link pageEvents}' exact semantics so a client crossing between them
 * sees no discontinuity.
 */
export async function handleSessionLoadHistory(
  ctx: HandlerContext,
  raw: unknown,
): Promise<SessionLoadHistoryResult> {
  const { before, limit } = sessionLoadHistoryParamsSchema.parse(raw);
  const log = ctx.session.log;
  // The in-memory log holds the start of history — page it directly. A
  // tail-seeded / partial in-memory log reads one page off disk instead so the
  // oldest history (below the in-memory base) is still reachable. Either way
  // the client gets its own form of the page (see historyPageForClient).
  const page =
    log.baseSeq === 0
      ? pageEvents(log.toJSON(), before, limit)
      : await readSessionEventPage(String(ctx.session.id), { before, limit }, ctx.sessionsDir);
  return historyPageForClient(page);
}

/**
 * Read back one slice of an attachment a client received without its bytes
 * (v26) — e.g. to draw an image preview. Slices are bounded, so even a very
 * large file never travels as one frame.
 */
export async function handleSessionReadAttachment(
  ctx: HandlerContext,
  raw: unknown,
): Promise<AttachmentChunk> {
  const { seq, index, offset } = sessionReadAttachmentParamsSchema.parse(raw);
  return readAttachmentChunk(await eventAt(ctx, seq), index, offset);
}

async function eventAt(ctx: HandlerContext, seq: number): Promise<MoxxyEvent> {
  const log = ctx.session.log;
  if (seq >= log.baseSeq) {
    const inMemory = log.slice(seq, seq + 1)[0];
    if (inMemory) return inMemory;
    throw new Error(`no event ${seq} in this session`);
  }
  const { events } = await readSessionEventPage(
    String(ctx.session.id),
    { before: seq + 1, limit: 1 },
    ctx.sessionsDir,
  );
  const onDisk = events[0];
  if (onDisk && onDisk.seq === seq) return onDisk;
  throw new Error(`no event ${seq} in this session`);
}

/**
 * Append an exchange that was produced outside the agent loop (v20). A realtime
 * voice model answers the user itself; recording both sides as one ordinary
 * turn keeps the runner log the complete authoritative history — every mirror
 * renders it, and the next agent turn projects it as conversation context.
 */
export async function handleSessionRecordExchange(
  ctx: HandlerContext,
  raw: unknown,
): Promise<SessionRecordExchangeResult> {
  const exchange = sessionRecordExchangeParamsSchema.parse(raw);
  return { turnId: await ctx.spokenExchanges.record(exchange) };
}

/** Switch the conversation's auto-approve (v21); the log records it for every client. */
export async function handleSessionSetAutoApprove(
  ctx: HandlerContext,
  raw: unknown,
): Promise<Record<string, never>> {
  const { enabled } = sessionSetAutoApproveParamsSchema.parse(raw);
  await ctx.session.setAutoApprove(enabled);
  return {};
}

/** Stop one work the agent runs in the background (v29). */
export async function handleSessionStopBackgroundWork(
  ctx: HandlerContext,
  raw: unknown,
): Promise<SessionStopBackgroundWorkResult> {
  const { workId } = sessionStopBackgroundWorkParamsSchema.parse(raw);
  return { stopped: await ctx.session.stopBackgroundWork(workId) };
}

/** What a command the agent runs in the background has printed (v40). */
export async function handleSessionReadBackgroundOutput(
  ctx: HandlerContext,
  raw: unknown,
): Promise<SessionReadBackgroundOutputResult> {
  const { workId } = sessionReadBackgroundOutputParamsSchema.parse(raw);
  return { output: await ctx.session.readBackgroundOutput(workId) };
}

export async function handlePermissionAddAllow(
  ctx: HandlerContext,
  raw: unknown,
): Promise<Record<string, never>> {
  const { name, reason, inputEquals } = permissionAddAllowParamsSchema.parse(raw);
  await ctx.session.permissions.addAllow({ name, ...(reason ? { reason } : {}), ...(inputEquals ? { inputEquals } : {}) });
  return {};
}

export async function handleCommandRun(
  ctx: HandlerContext,
  raw: unknown,
): Promise<CommandRunResult> {
  const { session, broadcastInfo } = ctx;
  const { name, args, channel } = commandRunParamsSchema.parse(raw);
  const cmd = session.commands.get(name);
  if (!cmd) return { kind: 'error', message: `unknown command: /${name}` };
  const result = await cmd.handler({
    channel,
    sessionId: session.id,
    args,
    session,
  });
  // A command may have changed registries (e.g. /model-ish plugins).
  broadcastInfo();
  return result;
}
