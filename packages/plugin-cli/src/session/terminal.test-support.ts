/**
 * The terminal a test opens the real screen in: a stream that keeps what ink
 * writes, and a keyboard the test types on.
 */
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { stripVTControlCharacters } from 'node:util';
import { render } from 'ink';
import type React from 'react';
import { expect, vi } from 'vitest';

// The prompt sets the modes of the process's own terminal, which is the
// developer's, and sets them back a moment after the screen has closed.
vi.spyOn(process.stdout, 'write').mockReturnValue(true);

export type TestTerminal = ReturnType<typeof openTerminal>;

export function openTerminal(element: React.ReactElement) {
  let screen = '';
  const stdout = Object.assign(new EventEmitter(), {
    columns: 100,
    rows: 40,
    write(chunk: string) {
      const text = stripVTControlCharacters(chunk);
      if (text.trim()) screen = text;
      return true;
    },
  });
  const stdin = Object.assign(new PassThrough(), { isTTY: true, setRawMode: vi.fn(), ref: vi.fn(), unref: vi.fn() });
  const app = render(element, { stdout: stdout as never, stdin: stdin as never, debug: true, patchConsole: false });
  // Asked for now: ink never answers it once the screen has closed.
  const closed = app.waitUntilExit();

  const until = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 5_000 });
  const shown = (text: string): Promise<void> => until(() => expect(screen).toContain(text));
  const type = async (text: string): Promise<void> => {
    stdin.write(text);
    await shown(text);
  };
  return {
    screen: () => screen,
    shown,
    gone: (text: string): Promise<void> => until(() => expect(screen).not.toContain(text)),
    press: (key: string) => stdin.write(key),
    /** Writes into the prompt without sending it. */
    type,
    /** Writes a line and sends it. */
    enter: async (line: string): Promise<void> => {
      await type(line);
      stdin.write('\r');
    },
    close: () => app.unmount(),
    /** Settles once the screen has closed, also when the person closes it. */
    closed,
  };
}
