import { describe, expect, it } from 'vitest';
import type { Action } from './reducer.js';
import { parseInputChunk, type ParseCtx } from './parse-input.js';

function makeCtx(overrides: Partial<ParseCtx> = {}): { ctx: ParseCtx; actions: Action[] } {
  const actions: Action[] = [];
  const ctx: ParseCtx = {
    inPaste: false,
    pasteAccum: { text: '' },
    dispatch: (action) => actions.push(action),
    onSubmit: () => undefined,
    onCancel: () => undefined,
    onSlashUp: () => undefined,
    onSlashDown: () => undefined,
    onSlashAccept: () => undefined,
    slashOpen: false,
    bufferRef: { current: { buffer: '', cursor: 0 } },
    ...overrides,
  };
  return { ctx, actions };
}

describe('parseInputChunk command hotkeys', () => {
  it('routes Ctrl+R to commandHotkeys.r without inserting text', () => {
    let called = 0;
    const { ctx, actions } = makeCtx({
      commandHotkeys: {
        r: () => {
          called += 1;
        },
      },
    });

    const remainder = parseInputChunk('\x12', ctx);

    expect(remainder).toBe('');
    expect(called).toBe(1);
    expect(actions).toEqual([]);
  });

  it('routes kitty-encoded Ctrl+R to commandHotkeys.r', () => {
    let called = 0;
    let cancelled = false;
    const { ctx, actions } = makeCtx({
      onCancel: () => {
        cancelled = true;
      },
      commandHotkeys: {
        r: () => {
          called += 1;
        },
      },
    });

    const remainder = parseInputChunk('\x1b[114;5u', ctx);

    expect(remainder).toBe('');
    expect(called).toBe(1);
    expect(cancelled).toBe(false);
    expect(actions).toEqual([]);
  });
});

describe('parseInputChunk Ctrl+C', () => {
  it('routes 0x03 to onInterrupt (graceful) instead of a hard exit when wired', () => {
    let interrupts = 0;
    const { ctx, actions } = makeCtx({
      onInterrupt: () => {
        interrupts += 1;
      },
    });

    const remainder = parseInputChunk('\x03', ctx);

    expect(interrupts).toBe(1);
    expect(remainder).toBe('');
    // No editor action is dispatched for Ctrl+C.
    expect(actions).toEqual([]);
  });

  it('stops parsing the chunk at Ctrl+C (does not dispatch trailing bytes)', () => {
    let interrupts = 0;
    const { ctx, actions } = makeCtx({
      onInterrupt: () => {
        interrupts += 1;
      },
    });

    // A byte after 0x03 must not be inserted — the interrupt short-circuits.
    parseInputChunk('\x03x', ctx);

    expect(interrupts).toBe(1);
    expect(actions).toEqual([]);
  });
});

describe('parseInputChunk Ctrl+letter from a terminal that names the key', () => {
  const named = (letter: string) => `\x1b[${letter.charCodeAt(0)};5u`;
  const byte = (letter: string) => String.fromCharCode(letter.charCodeAt(0) - 96);

  it('does what the control byte does', () => {
    for (const letter of 'abcdefghijklmnopqrstuvwxyz') {
      const doneBy = (chunk: string) => {
        const calls: string[] = [];
        const { ctx, actions } = makeCtx({
          onInterrupt: () => calls.push('interrupt'),
          onSubmit: () => calls.push('submit'),
          onSlashAccept: () => calls.push('accept'),
          slashOpen: true,
          commandHotkeys: { t: () => calls.push('t'), a: () => calls.push('a') },
        });
        const rest = parseInputChunk(chunk, ctx);
        return { calls, actions, rest };
      };
      expect(doneBy(named(letter)), `Ctrl+${letter}`).toEqual(doneBy(byte(letter)));
    }
  });
});

describe('parseInputChunk keys the session may take', () => {
  const taken = (chunk: string, overrides: Partial<ParseCtx> = {}): string[] => {
    const calls: string[] = [];
    const { ctx } = makeCtx({
      onUp: () => calls.push('up'),
      onEscape: () => calls.push('escape'),
      onCancel: () => calls.push('clear'),
      onSlashUp: () => calls.push('slash up'),
      ...overrides,
    });
    parseInputChunk(chunk, ctx);
    return calls;
  };

  it('hands ↑ on when no command list is open', () => {
    expect(taken('\x1b[A')).toEqual(['up']);
    expect(taken('\x1b[A', { slashOpen: true })).toEqual(['slash up']);
  });

  it('hands Esc on, however the terminal sends it', () => {
    expect(taken('\x1b[27u')).toEqual(['escape']);
    expect(taken('\x1b\x1b')).toEqual(['escape']);
  });

  it('leaves the field alone when nobody takes Esc', () => {
    expect(taken('\x1b[27u', { onEscape: undefined })).toEqual([]);
    expect(taken('\x1b\x1b', { onEscape: undefined })).toEqual(['clear']);
  });
});
