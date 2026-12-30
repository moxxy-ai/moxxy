import type { AgentStepEvent, AgentStepRequest } from '@moxxy/sdk';
import { newSessionNote, newSessionNotice, type NewSessionBecause } from './return-to-session.js';

/**
 * What an agent does not have of its conversation: all of it in a new session,
 * the turns it was away for in its own. It stays owed until the agent took a
 * message, so one that ended before gets it again.
 */
export class ConversationHandover {
  private because: NewSessionBecause | undefined;
  private told = false;
  /** The Moxxy turn whose message the agent took last. */
  private taken: string | undefined;

  constructor(private readonly agent: string) {}

  /** The agent opened a new session. While it took nothing in one, the reason for the first holds. */
  newSession(because: NewSessionBecause): void {
    this.because ??= because;
  }

  /** The agent took nothing yet in a session that is new. */
  get inNewSession(): boolean {
    return this.because !== undefined;
  }

  /** What goes in front of the turn's message. The person is told first, once, that the session was replaced. */
  *forTurn(req: Pick<AgentStepRequest, 'earlierConversation' | 'missedTurns'>): Generator<AgentStepEvent, string | undefined, undefined> {
    if (this.because === undefined) return req.missedTurns?.(this.taken);
    const note = newSessionNote(this.because, req.earlierConversation?.());
    const notice = newSessionNotice(this.agent, this.because);
    if (note !== undefined && notice !== undefined && !this.told) {
      this.told = true;
      yield { type: 'session_replaced', notice };
    }
    return note;
  }

  /** The agent took the turn's message, and what went with it. */
  takenBy(turnId: string | undefined): void {
    this.because = undefined;
    this.told = false;
    this.taken = turnId;
  }
}
