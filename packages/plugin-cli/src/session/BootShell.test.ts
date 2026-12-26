/**
 * What the terminal opens on: the welcome of a first run, or the conversation
 * of a resumed one. The session and the screen are real.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Session, silentLogger } from '@moxxy/core';
import { asTurnId } from '@moxxy/sdk';
import { InteractiveSession } from './BootShell.js';
import type { InteractiveBootStep, InteractiveSessionProps } from './props.js';
import { openTerminal, type TestTerminal } from './terminal.test-support.js';

const STEPS: ReadonlyArray<InteractiveBootStep['kind']> = [
  'config-loaded',
  'plugins-registered',
  'provider-activated',
  'prefs-applied',
  'skills-loaded',
  'init-hooks-done',
];
const WELCOME = 'Start with a real task.';

let session: Session;
let terminal: TestTerminal;

/** Starts a run in the terminal and waits until the person can write. */
async function open(props: Partial<InteractiveSessionProps>): Promise<void> {
  terminal = openTerminal(
    React.createElement(InteractiveSession, {
      bootstrap: async (progress) => {
        for (const kind of STEPS) progress({ kind });
        return session;
      },
      registerInteractiveResolver: () => undefined,
      ...props,
    }),
  );
  await terminal.shown('ask about this workspace');
}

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
  terminal.close();
  await session.close();
});

describe('the terminal, once its session is there', () => {
  it('opens a resumed run on its conversation, never on the welcome', async () => {
    await open({ firstRun: true, resumed: true });

    expect(terminal.screen()).not.toContain(WELCOME);
    await terminal.shown('what did we say yesterday');
  });

  it('opens a first run on the welcome', async () => {
    await open({ firstRun: true });

    expect(terminal.screen()).toContain(WELCOME);
  });

  it('opens a later run without the welcome', async () => {
    await open({ firstRun: false });

    expect(terminal.screen()).not.toContain(WELCOME);
  });
});
