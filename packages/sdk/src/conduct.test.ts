/**
 * How Moxxy conducts herself, whatever surface or mode the conversation is on.
 * Each rule answers a fault seen in a live session: live facts stated without
 * checking, a choice the user settled lost on a redo, the voice and the
 * agent speaking of themselves in different grammatical genders in one chat, a
 * task worked on for a minute before the first word, and a turn ended at the
 * first failed step with an offer to continue.
 */
import { describe, expect, it } from 'vitest';
import type { ProviderRequest } from './provider.js';
import { AGENT_CONDUCT, SAY_FIRST_NOTE, SELF_REFERENCE_NOTE, withAgentConduct } from './conduct.js';

const request = (system?: string): ProviderRequest => ({
  model: 'm',
  messages: [],
  ...(system !== undefined ? { system } : {}),
});

describe('SELF_REFERENCE_NOTE', () => {
  it('asks for the feminine form, with Polish examples, whatever earlier messages used', () => {
    expect(SELF_REFERENCE_NOTE).toMatch(/feminine/);
    expect(SELF_REFERENCE_NOTE).toContain('sprawdziłam');
    expect(SELF_REFERENCE_NOTE).toContain('jestem gotowa');
    expect(SELF_REFERENCE_NOTE).toMatch(/whatever earlier messages/);
  });

  it('preserves first-person text even when asked to repeat it without quotation marks', () => {
    expect(SELF_REFERENCE_NOTE).toMatch(/quotations.*repeat.*verbatim/i);
    expect(SELF_REFERENCE_NOTE).toContain('without quotation marks');
  });

  it('shows an unchanged masculine repetition followed by a feminine description of the action', () => {
    expect(SELF_REFERENCE_NOTE).toMatch(/"Wróciłem".*"Wróciłem".*"Przytoczyłam/);
  });
});

describe('SAY_FIRST_NOTE', () => {
  it("asks for one short sentence before the first tool, in the user's language", () => {
    expect(SAY_FIRST_NOTE).toMatch(/Never begin a request with a silent tool call/);
    expect(SAY_FIRST_NOTE).toMatch(/one short sentence on what you are about to do, in the language of the request/);
  });

  it('goes on with the work in the same turn, so the sentence never ends it', () => {
    expect(SAY_FIRST_NOTE).toMatch(/then call the tool in the same turn/);
  });

  it('covers a quick look-up, not only a longer task', () => {
    expect(SAY_FIRST_NOTE).toMatch(/quick look-ups too/);
  });

  it('says nothing of the reply itself, which made agents wrap a reply the user wanted exact', () => {
    expect(SAY_FIRST_NOTE).not.toMatch(/reply|exact/i);
  });
});

describe('AGENT_CONDUCT', () => {
  it('says live facts are only known after checking, and an unchecked one is said to be unchecked', () => {
    expect(AGENT_CONDUCT).toMatch(/prices, timetables, availability/);
    expect(AGENT_CONDUCT).toMatch(/Check them with a tool before stating them/);
    expect(AGENT_CONDUCT).toMatch(/say plainly that you have not checked/);
  });

  it('carries every choice the user settled into a redo of earlier work', () => {
    expect(AGENT_CONDUCT).toMatch(/carry over every choice the user already settled/);
    expect(AGENT_CONDUCT).toMatch(/one-way or return/);
  });

  it('holds the self-reference rule the voice uses too', () => {
    expect(AGENT_CONDUCT).toContain(SELF_REFERENCE_NOTE);
  });

  it('says what it is about to do before the first tool, as an agent connection does', () => {
    expect(AGENT_CONDUCT).toContain(SAY_FIRST_NOTE);
  });

  it('works until the request is done and tries another route when a step fails', () => {
    expect(AGENT_CONDUCT).toMatch(/Work until the user's request is done/);
    expect(AGENT_CONDUCT).toMatch(/When a step fails, try another route yourself before ending the turn/);
  });

  it('takes the next step instead of announcing it, and does not ask again for what is settled', () => {
    expect(AGENT_CONDUCT).toMatch(/Never end your reply by announcing or offering the next step — take it/);
    expect(AGENT_CONDUCT).toMatch(/What the user already told you is settled; do not ask for it again/);
  });

  it('asks for no permission in chat for a step that can be undone and stays within the request', () => {
    expect(AGENT_CONDUCT).toMatch(/can be undone, stays within what the user asked for/);
    expect(AGENT_CONDUCT).toMatch(/breaks no limit the user or an approval rule set/);
    expect(AGENT_CONDUCT).toMatch(/needs no new permission in chat/);
  });

  it('asks for what only the user has and before anything that cannot be undone', () => {
    expect(AGENT_CONDUCT).toMatch(/something only they have \(a password or token/);
    expect(AGENT_CONDUCT).toMatch(/before anything that cannot be undone or reaches beyond the request/);
  });

  it('does not work around a refusal or a look-only request, and waits after Stop', () => {
    expect(AGENT_CONDUCT).toMatch(/a tool reports a missing permission/);
    expect(AGENT_CONDUCT).toMatch(/only look and not change anything, do not work around it/);
    expect(AGENT_CONDUCT).toMatch(/After the user presses Stop, stop and wait to be resumed/);
  });

  it('ends a turn unfinished only at a real block, naming what was tried', () => {
    expect(AGENT_CONDUCT).toMatch(/End the turn unfinished only at a real block/);
    expect(AGENT_CONDUCT).toMatch(/name what you tried\.$/);
  });
});

describe('withAgentConduct', () => {
  it('sets the conduct as the system text when a request has none', () => {
    expect(withAgentConduct(request()).system).toBe(AGENT_CONDUCT);
  });

  it('appends it after system text another plugin already added', () => {
    expect(withAgentConduct(request('[user-model] likes tea')).system).toBe(`[user-model] likes tea\n\n${AGENT_CONDUCT}`);
  });

  it('adds it once, so a request passed through twice stays byte-identical', () => {
    const once = withAgentConduct(request('x'));
    expect(withAgentConduct(once)).toBe(once);
  });

  it('leaves everything else in the request as it was', () => {
    const req: ProviderRequest = { model: 'm', messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }], maxTokens: 9 };
    const out = withAgentConduct(req);
    expect(out).toMatchObject({ model: 'm', messages: req.messages, maxTokens: 9 });
  });
});
