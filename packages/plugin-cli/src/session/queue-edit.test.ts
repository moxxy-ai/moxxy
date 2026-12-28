/** Editing a message that waits, in the whole terminal view. */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { removeDirSync } from '@moxxy/vitest-preset/fs';
import { ENTER, ESC, UP, paste, workingTerminal } from './working-terminal.test-support.js';

describe('editing a message that waits', () => {
  it('opens in the field with ↑, and Enter puts the new words in its place', async () => {
    const t = await workingTerminal();
    await t.press('first', ENTER, 'second', ENTER);
    expect(t.screen()).toContain('queued: second');
    expect(t.screen()).toContain('↑ edit');

    await t.press(UP);
    expect(t.field()).toBe('second');
    expect(t.screen()).toContain('editing');

    await t.press(' try', ENTER);
    expect(t.screen()).toContain('queued: second try');
    await t.finish();
    expect(t.agent.given).toEqual(['first', 'second try']);
  });

  it('is left as it was by Esc, which gives the draft back and does not stop the agent', async () => {
    const t = await workingTerminal();
    await t.press('first', ENTER, 'second', ENTER, 'a draft', UP);
    expect(t.field()).toBe('second');

    await t.press(' changed', ESC);
    expect(t.field()).toBe('a draft');
    expect(t.screen()).toContain('queued: second ');
    expect(t.agent.stopped).toBe(0);

    await t.finish();
    expect(t.agent.given).toEqual(['first', 'second']);
  });

  it('is not sent while it is edited, and goes out as soon as it is saved', async () => {
    const t = await workingTerminal();
    await t.press('first', ENTER, 'second', ENTER, 'third', ENTER, UP);
    await t.finish();
    expect(t.agent.given).toEqual(['first']);

    await t.press(' try', ENTER);
    expect(t.agent.given).toEqual(['first', 'second try\n\nthird']);
  });

  it('goes out as soon as the edit is cancelled, when its turn has come', async () => {
    const t = await workingTerminal();
    await t.press('first', ENTER, 'second', ENTER, UP);
    await t.finish();
    await t.press(ESC);
    expect(t.agent.given).toEqual(['first', 'second']);
  });

  it('hands over to the next message with ↑, which keeps the words written so far', async () => {
    const t = await workingTerminal();
    await t.press('first', ENTER, 'second', ENTER, 'third', ENTER, UP, ' try', UP);
    expect(t.field()).toBe('third');
    expect(t.screen()).toContain('editing 2 of 2');

    await t.press('!', ENTER);
    await t.finish();
    expect(t.agent.given).toEqual(['first', 'second try\n\nthird!']);
  });

  it('keeps the words while the agent asks for a permission', async () => {
    const t = await workingTerminal();
    await t.press('first', ENTER, 'second', ENTER, 'a draft', UP, ' try');
    await expect(t.refusePermission()).resolves.toMatchObject({ mode: 'deny' });
    expect(t.field()).toBe('second try');

    await t.press(ENTER);
    expect(t.field()).toBe('a draft');
    await t.finish();
    expect(t.agent.given).toEqual(['first', 'second try']);
  });

  it('stays a message when its new words look like a command', async () => {
    const t = await workingTerminal();
    await t.press('first', ENTER, 'x', ENTER, UP, '\x7f', '/help', ENTER);
    await t.finish();
    expect(t.agent.given).toEqual(['first', '/help']);
  });

  it('leaves the keys that send and drop a message to the time after it', async () => {
    const t = await workingTerminal();
    await t.press('first', ENTER, 'second', ENTER, 'third', ENTER, UP, '\x14', '\x02', ESC);
    await t.finish();
    expect(t.agent.given).toEqual(['first', 'second\n\nthird']);
  });

  it('edits the message that was sent ahead too', async () => {
    const t = await workingTerminal();
    await t.press('first', ENTER, 'second', ENTER, 'third', ENTER, '\x14', UP);
    expect(t.field()).toBe('second');
    await t.press(' try', ENTER);
    await t.finish();
    expect(t.agent.given).toEqual(['first', 'second try']);
    await t.finish();
    expect(t.agent.given).toEqual(['first', 'second try', 'third']);
  });
});

describe('the images of a message that waits', () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'queue-edit-'));
  const image = (name: string) => {
    const file = path.join(folder, name);
    writeFileSync(file, 'image');
    return paste(file);
  };
  afterAll(() => removeDirSync(folder));

  it('stay with it, next to one that is added', async () => {
    const t = await workingTerminal({ supportsImages: true });
    await t.press('first', ENTER, 'see ', image('one.png'), ENTER, image('draft.png'), UP);
    expect(t.field()).toBe('see [Image #1]');
    await t.press(' and ', image('two.png'), ENTER);
    expect(t.field()).toBe('[Image #1]');

    await t.finish();
    expect(t.agent.given).toEqual(['first', 'see [Image #1] and [Image #2]']);
    expect(t.imagesSent()).toEqual(['one.png', 'two.png']);
    await t.press(ENTER);
    await t.finish();
    expect(t.imagesSent()).toEqual(['draft.png']);
  });

  it('that the model cannot take leave the edit open, with the words in it', async () => {
    const t = await workingTerminal();
    await t.press('first', ENTER, 'second', ENTER, UP, ' ', image('one.png'), ENTER);
    expect(t.screen()).toContain("doesn't accept images");
    expect(t.field()).toBe('second [Image #1]');
    await t.press(ESC);
    await t.finish();
    expect(t.agent.given).toEqual(['first', 'second']);
  });
});
