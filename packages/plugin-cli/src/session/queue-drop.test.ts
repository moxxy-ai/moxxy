/** Dropping messages that wait, in the whole terminal view. */
import { describe, expect, it } from 'vitest';
import { ENTER, workingTerminal } from './working-terminal.test-support.js';

const SEND_AHEAD = '\x14';
const DROP = '\x02';

describe('dropping messages that wait', () => {
  it('drops the first one with ⌃B', async () => {
    const t = await workingTerminal();
    await t.press('first', ENTER, 'second', ENTER, 'third', ENTER, DROP);
    expect(t.screen()).toContain('queued: third');
    await t.finish();
    expect(t.agent.given).toEqual(['first', 'third']);
  });

  it('drops the one sent ahead with ⌃B, and keeps the one behind it', async () => {
    const t = await workingTerminal();
    await t.press('first', ENTER, 'second', ENTER, 'third', ENTER, SEND_AHEAD);
    expect(t.screen()).toContain('next: second');

    await t.press(DROP);
    expect(t.screen()).toContain('queued: third');
    await t.finish();
    expect(t.agent.given).toEqual(['first', 'third']);
  });

  it('drops the one sent ahead with ⌃B when nothing waits behind it', async () => {
    const t = await workingTerminal();
    await t.press('first', ENTER, 'second', ENTER, SEND_AHEAD, DROP);
    expect(t.screen()).toContain('dropped the first queued message');
    await t.finish();
    expect(t.agent.given).toEqual(['first']);
  });

  it('counts the one sent ahead in /queue', async () => {
    const t = await workingTerminal();
    await t.press('first', ENTER, 'second', ENTER, 'third', ENTER, SEND_AHEAD, '/queue', ENTER);
    expect(t.screen()).toContain('2 queued messages:');
    expect(t.screen()).toContain('1. second');
    expect(t.screen()).toContain('2. third');
  });

  it('drops the one sent ahead with /clear-queue too', async () => {
    const t = await workingTerminal();
    await t.press('first', ENTER, 'second', ENTER, 'third', ENTER, SEND_AHEAD, '/clear-queue', ENTER);
    expect(t.screen()).toContain('dropped 2 queued messages');
    await t.finish();
    expect(t.agent.given).toEqual(['first']);
  });

  it('sends none of them after a command that resets the conversation', async () => {
    const t = await workingTerminal();
    t.session.commands.register({
      name: 'start-over',
      description: 'Reset the conversation',
      handler: () => ({ kind: 'session-action', action: 'new' }),
    });
    await t.press('first', ENTER, 'second', ENTER, 'third', ENTER, SEND_AHEAD, '/start-over', ENTER);
    expect(t.agent.stopped).toBe(1);
    expect(t.screen()).not.toContain('second');
    expect(t.agent.given).toEqual(['first']);
  });
});
