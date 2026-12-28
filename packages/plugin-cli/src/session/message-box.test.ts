/** The message box and its keys, in the whole terminal view. */
import { describe, expect, it, vi } from 'vitest';
import { ENTER, ESC, UP, paste, workingTerminal } from './working-terminal.test-support.js';

describe('Esc outside an edit', () => {
  for (const [terminalKind, esc] of [
    ['sends the byte', ESC],
    ['names the key', '\x1b[27u'],
  ] as const) {
    it(`stops the agent and keeps the draft, on a terminal that ${terminalKind}`, async () => {
      const t = await workingTerminal();
      await t.press('first', ENTER, 'half', esc);
      await t.settle(ESC);
      expect(t.agent.stopped).toBe(1);
      expect(t.field()).toBe('half');
    });

    it(`leaves the next key alone, on a terminal that ${terminalKind}`, async () => {
      const t = await workingTerminal();
      await t.press('first', ENTER, 'ab', esc);
      await t.settle(ESC);
      await t.press('b', '\x1b[D', 'c', ENTER);
      expect(t.agent.given).toEqual(['first', 'abcb']);
    });

    it(`clears the field when pressed twice, on a terminal that ${terminalKind}`, async () => {
      const t = await workingTerminal();
      await t.press('a draft', esc);
      await t.settle(ESC);
      await t.press(esc);
      await t.settle(ESC);
      await t.press('new', ENTER);
      expect(t.agent.given).toEqual(['new']);
    });
  }
});

describe('the words in the field', () => {
  it('stay when the agent asks for a permission', async () => {
    const t = await workingTerminal();
    await t.press('first', ENTER, 'half a sentence');
    await t.refusePermission();
    expect(t.field()).toBe('half a sentence');
  });

  it('can be typed after a dialog came up in the middle of a paste', async () => {
    const t = await workingTerminal();
    await t.press('\x1b[200~half a pas');
    await t.refusePermission();
    await t.press('typed');
    expect(t.field()).toBe('typed');
  });

  it('do not open anything with ↑ when nothing waits', async () => {
    const t = await workingTerminal();
    await t.press('a draft', UP);
    expect(t.field()).toBe('a draft');
    expect(t.screen()).not.toContain('editing');
  });
});

describe('many characters at once', () => {
  const long = 'word '.repeat(40).trim();
  // A terminal that does not mark a paste hands it over like typed text, and a
  // long one, marked or not, comes in many pieces.
  for (const [what, pieces, left] of [
    ['a text in one piece', [long], long],
    ['a key held down', [long, '\x7f'.repeat(150)], long.slice(0, -150)],
    ['a marked paste in many pieces', paste(long).match(/.{1,2}/gs)!, long],
  ] as const) {
    it(`reach the field without a complaint on the screen: ${what}`, async () => {
      const complaint = vi.spyOn(console, 'error').mockReturnValue();
      const t = await workingTerminal();
      for (const piece of pieces) t.type(piece);
      await t.settle();
      expect(t.screen().replace(/\s+/g, ' ')).toContain(left);
      expect(complaint).not.toHaveBeenCalled();
      complaint.mockRestore();
    });
  }
});

describe('the modes of the terminal', () => {
  it('are set back when the process ends without closing the screen first', async () => {
    const others = process.listeners('exit');
    await workingTerminal();
    const written = vi.mocked(process.stdout.write);
    written.mockClear();
    for (const listener of process.listeners('exit').filter((one) => !others.includes(one))) listener(0);
    expect(written.mock.calls.map(([text]) => text).join('')).toContain('\x1b[?2004l\x1b[<u');
  });

  it('leave nothing for the end of the process once the screen has closed', async () => {
    const others = process.listeners('exit');
    const t = await workingTerminal();
    const own = process.listeners('exit').filter((one) => !others.includes(one));
    t.close();
    await t.settle();
    expect(own).not.toEqual([]);
    expect(process.listeners('exit').filter((one) => own.includes(one))).toEqual([]);
  });
});
