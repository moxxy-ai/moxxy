/**
 * What the terminal opens on: the welcome of a first run, or the conversation
 * of a resumed one. The session and the screen are real. The terminal is the
 * boundary: a stream that keeps what ink writes, and a keyboard nobody types on.
 */
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { stripVTControlCharacters } from 'node:util';
import { render } from 'ink';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Session, silentLogger } from '@moxxy/core';
import { asTurnId } from '@moxxy/sdk';
import { InteractiveSession } from './BootShell.js';
import type { InteractiveBootStep, InteractiveSessionProps } from './props.js';

const STEPS: ReadonlyArray<InteractiveBootStep['kind']> = [
  'config-loaded',
  'plugins-registered',
  'provider-activated',
  'prefs-applied',
  'skills-loaded',
  'init-hooks-done',
];
const WELCOME = 'Start with a real task.';

// The prompt sets the modes of the process's own terminal, which is the
// developer's, and sets them back a moment after the screen has closed.
vi.spyOn(process.stdout, 'write').mockReturnValue(true);

let session: Session;
let screen: string;
let app: ReturnType<typeof render>;

/** Starts a run in the terminal and waits until the person can write. */
async function open(props: Partial<InteractiveSessionProps>): Promise<void> {
  screen = '';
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
  const element = React.createElement(InteractiveSession, {
    bootstrap: async (progress) => {
      for (const kind of STEPS) progress({ kind });
      return session;
    },
    registerInteractiveResolver: () => undefined,
    ...props,
  });
  app = render(element, { stdout: stdout as never, stdin: stdin as never, debug: true, patchConsole: false });
  await shown('ask about this workspace');
}

const shown = (text: string): Promise<void> => vi.waitFor(() => expect(screen).toContain(text), { timeout: 5_000 });

beforeEach(async () => {
  session = new Session({ cwd: '/work/acme', logger: silentLogger });
  await session.log.append({
    type: 'user_prompt',
    sessionId: session.id,
    turnId: asTurnId('t1'),
    source: 'user',
    text: 'what did we say yesterday',
  });
});

afterEach(async () => {
  app.unmount();
  await session.close();
});

describe('the terminal, once its session is there', () => {
  it('opens a resumed run on its conversation, never on the welcome', async () => {
    await open({ firstRun: true, resumed: true });

    expect(screen).not.toContain(WELCOME);
    await shown('what did we say yesterday');
  });

  it('opens a first run on the welcome', async () => {
    await open({ firstRun: true });

    expect(screen).toContain(WELCOME);
  });

  it('opens a later run without the welcome', async () => {
    await open({ firstRun: false });

    expect(screen).not.toContain(WELCOME);
  });
});
