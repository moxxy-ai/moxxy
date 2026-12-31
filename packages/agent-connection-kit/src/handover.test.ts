/**
 * What an agent is given of the conversation it does not have, and what the
 * person is told when the agent goes on in a new session.
 */
import type { AgentStepEvent } from '@moxxy/sdk';
import { describe, expect, it } from 'vitest';
import { ConversationHandover } from './handover.js';

const RECORD = 'Person: plan the trip\nAgent: Done.';

/** What one turn shows the person and tells the agent. */
function turn(handover: ConversationHandover, req: { readonly earlier?: string; readonly missed?: (taken?: string) => string | undefined } = {}) {
  const given = handover.forTurn({ earlierConversation: () => req.earlier, ...(req.missed ? { missedTurns: req.missed } : {}) });
  const shown: AgentStepEvent[] = [];
  for (;;) {
    const step = given.next();
    if (step.done) return { shown, note: step.value };
    shown.push(step.value);
  }
}

describe('the handover of a conversation', () => {
  it('tells the person once that the session was replaced, and gives the agent the record until it takes it', () => {
    const handover = new ConversationHandover('Codex');
    handover.newSession('missing');

    const first = turn(handover, { earlier: RECORD });
    const again = turn(handover, { earlier: RECORD });
    handover.takenBy('turn-3');
    const after = turn(handover, { earlier: RECORD, missed: (taken) => `after ${taken}` });

    expect(first.shown).toEqual([{ type: 'session_replaced', notice: expect.stringContaining('no longer exists') }]);
    expect(first.note).toContain(RECORD);
    expect(again.shown).toEqual([]);
    expect(again.note).toBe(first.note);
    expect(after).toEqual({ shown: [], note: 'after turn-3' });
  });

  it('gives an agent that joins the conversation the record and tells the person nothing', () => {
    const handover = new ConversationHandover('Codex');
    handover.newSession('joining');

    const { shown, note } = turn(handover, { earlier: RECORD });

    expect(shown).toEqual([]);
    expect(note).toContain(RECORD);
  });

  it('says nothing at all when there is no conversation to hand over', () => {
    const handover = new ConversationHandover('Codex');
    handover.newSession('missing');

    expect(turn(handover)).toEqual({ shown: [], note: undefined });
  });

  it('keeps the first reason while the agent has taken nothing in between', () => {
    const handover = new ConversationHandover('Codex');
    handover.newSession('joining');
    handover.newSession('missing');

    expect(turn(handover, { earlier: RECORD }).shown).toEqual([]);
  });

  it('tells of a second replacement as of the first', () => {
    const handover = new ConversationHandover('Codex');
    handover.newSession('missing');
    turn(handover, { earlier: RECORD });
    handover.takenBy('turn-1');
    handover.newSession('chosen');

    expect(handover.inNewSession).toBe(true);
    expect(turn(handover, { earlier: RECORD }).shown).toHaveLength(1);
  });

  it('gives an agent in its own session the turns it was away for', () => {
    const handover = new ConversationHandover('Codex');

    expect(handover.inNewSession).toBe(false);
    expect(turn(handover, { missed: (taken) => (taken === undefined ? 'by its answers' : taken) })).toEqual({ shown: [], note: 'by its answers' });
  });
});
