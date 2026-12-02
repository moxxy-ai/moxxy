import type { MoxxyEvent, TurnId } from '@moxxy/sdk';
import { isGoalMetEvent, isTurnSettled, isWorkingScreenshot, TURN_SETTLED_SUBTYPE, WORKING_SCREENSHOTS_PLUGIN_ID } from '@moxxy/sdk';
import type { SessionRuntime } from './session-runtime.js';

/**
 * Record that `turnId` finished normally, so the working screenshots still open
 * in the conversation settle (the newest kept, the others closed; see the SDK's
 * `working-screenshots.ts`). Recorded only when there is one to settle, so a
 * conversation without them keeps the log it always had, and only when the
 * turn's last word was the model's own answer: a stopped or failed turn leaves
 * them open for the turn that continues it.
 *
 * `MOXXY_WORKING_SCREENSHOTS=keep` turns it off: nothing settles, nothing is
 * deleted, the model is sent every screenshot as before.
 */
export async function settleWorkingScreenshots(session: SessionRuntime, turnId: TurnId, modeName: string | undefined): Promise<void> {
  if (process.env['MOXXY_WORKING_SCREENSHOTS'] === 'keep') return;
  if (modeName !== 'default' && modeName !== 'goal') return;
  const events = session.log.slice();
  if (!finishedNormally(events, turnId) || !hasOpenWorkingScreenshot(events)) return;
  if (modeName === 'goal' && !events.some((event) => event.turnId === turnId && isGoalMetEvent(event))) return;
  await session.log.append({
    type: 'plugin_event',
    sessionId: session.id,
    turnId,
    source: 'system',
    pluginId: WORKING_SCREENSHOTS_PLUGIN_ID,
    subtype: TURN_SETTLED_SUBTYPE,
    payload: {},
  });
}

/** Whether the turn's last ending event is the model's finished answer, not an error or an abort. */
function finishedNormally(events: ReadonlyArray<MoxxyEvent>, turnId: TurnId): boolean {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const event = events[i];
    if (!event || event.turnId !== turnId) continue;
    if (event.type === 'abort' || (event.type === 'error' && event.kind !== 'retryable' && event.kind !== 'tool_threw')) return false;
    if (event.type === 'assistant_message') return event.stopReason === 'end_turn';
  }
  return false;
}

/** Whether a working screenshot was taken since the conversation last settled. */
function hasOpenWorkingScreenshot(events: ReadonlyArray<MoxxyEvent>): boolean {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const event = events[i];
    if (!event) continue;
    if (isTurnSettled(event)) return false;
    if (event.type === 'tool_result' && event.ok && isWorkingScreenshot(event.output)) return true;
  }
  return false;
}
