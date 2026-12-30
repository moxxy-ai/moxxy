import type { AgentStepEvent, AgentStepRequest } from '@moxxy/sdk';
import { untilStopped } from './inbox.js';
import { sessionAnswer, sessionQuestion, SessionUnclearError } from './return-to-session.js';
import type { AgentSessionLease, LiveSession } from './session-pool.js';

/** An agent that does a conversation's turns. */
export interface AgentTurnTaker extends LiveSession {
  /** It can take the next turn too. */
  readonly isAlive: boolean;
  /** Throws a `SessionUnclearError` when its saved session turns out unclear before it took the message. */
  turn(req: AgentStepRequest): AsyncIterable<AgentStepEvent>;
}

/**
 * One turn on the conversation's agent. When its saved session cannot be
 * opened and nothing says that it is gone, the person decides: only they give
 * up what the agent knew. The agent's place is free while they think.
 */
export async function* runAgentTurn<T extends AgentTurnTaker>(
  req: AgentStepRequest,
  /** Takes the running agent, or starts one: in its saved session, or in a new one in its place. */
  lease: (startOver: boolean) => Promise<AgentSessionLease<T>>,
): AsyncGenerator<AgentStepEvent> {
  let startOver = false;
  let startedAgain = false;
  for (;;) {
    const unclear = yield* attempt(req, () => lease(startOver));
    if (unclear === undefined || req.signal.aborted) return;
    // A start tries for a while by itself; a session that got unclear only in the turn has not been tried again yet.
    if (unclear.during === 'turn' && !startedAgain) {
      startedAgain = true;
      continue;
    }
    const answer = await answerOf(unclear.error, req);
    if (req.signal.aborted) return;
    if (answer === 'none') {
      yield failed(unclear.error);
      return;
    }
    startOver = answer === 'new-session';
    startedAgain = false;
  }
}

interface Unclear {
  readonly error: SessionUnclearError;
  readonly during: 'start' | 'turn';
}

async function* attempt<T extends AgentTurnTaker>(req: AgentStepRequest, take: () => Promise<AgentSessionLease<T>>): AsyncGenerator<AgentStepEvent, Unclear | undefined> {
  let lease: AgentSessionLease<T>;
  try {
    lease = await take();
  } catch (error) {
    if (error instanceof SessionUnclearError) return { error, during: 'start' };
    if (!req.signal.aborted) yield failed(error);
    return undefined;
  }
  try {
    yield* lease.session.turn(req);
    return undefined;
  } catch (error) {
    if (error instanceof SessionUnclearError) return { error, during: 'turn' };
    throw error;
  } finally {
    if (lease.session.isAlive) lease.release();
    else await lease.discard();
  }
}

async function answerOf(error: SessionUnclearError, req: AgentStepRequest): Promise<ReturnType<typeof sessionAnswer>> {
  if (req.unattended) return 'none';
  return sessionAnswer(await untilStopped(req.host.ask([sessionQuestion(error)]), req.signal, { kind: 'dismissed', reason: 'cancelled' }));
}

function failed(error: unknown): AgentStepEvent {
  return { type: 'error', message: error instanceof Error ? error.message : String(error), retryable: false };
}
