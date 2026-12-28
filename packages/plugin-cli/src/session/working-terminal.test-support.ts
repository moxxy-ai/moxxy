/**
 * A conversation in the test terminal whose agent works until the test lets it
 * go: a real session with a mode that waits, and keys written one after another.
 */
import React from 'react';
import { afterEach } from 'vitest';
import { Session, autoAllowResolver, silentLogger } from '@moxxy/core';
import { asToolCallId, defineMode, defineProvider, type LLMProvider, type PermissionDecision } from '@moxxy/sdk';
import type { InteractiveSessionProps } from './props.js';
import { SessionView } from './SessionView.js';
import { openTerminal, type TestTerminal } from './terminal.test-support.js';

export const UP = '\x1b[A';
export const ESC = '\x1b';
export const ENTER = '\r';
type Ask = Parameters<InteractiveSessionProps['registerInteractiveResolver']>[0];

export const paste = (text: string) => `\x1b[200~${text}\x1b[201~`;

const standIn = (supportsImages: boolean): LLMProvider => ({
  name: 'stand-in',
  models: [{ id: 'one', contextWindow: 1000, maxOutputTokens: 100, supportsTools: true, supportsStreaming: true, supportsImages }],
  async *stream() {
    throw new Error('the mode below answers by itself');
  },
  countTokens: async () => 1,
});

/** What the agent was given, turn by turn, and the way to let its turn end. */
function workingSession(provider: LLMProvider) {
  const session = new Session({ cwd: '/tmp', logger: silentLogger, permissionResolver: autoAllowResolver });
  const given: string[] = [];
  const agent = { given, stopped: 0, finish: (): void => {} };
  session.providers.register(defineProvider({ name: provider.name, models: [...provider.models], createClient: () => provider }), provider);
  session.providers.setActive(provider.name);
  session.modes.register(
    defineMode({
      name: 'works-until-let-go',
      run: async function* (ctx) {
        const asked = ctx.log.slice().filter((event) => event.type === 'user_prompt').at(-1);
        given.push(asked?.type === 'user_prompt' ? asked.text : '');
        await new Promise<void>((done) => {
          agent.finish = done;
          ctx.signal.addEventListener('abort', () => {
            agent.stopped += 1;
            done();
          });
        });
      },
    }),
  );
  session.modes.setActive('works-until-let-go');
  return { session, agent };
}

const open: Array<{ terminal: TestTerminal; session: Session }> = [];

/** The terminal with nothing asked yet. It closes when the test ends. */
export async function workingTerminal({ supportsImages = false } = {}) {
  const { session, agent } = workingSession(standIn(supportsImages));
  let ask: Ask | undefined;
  const terminal = openTerminal(
    React.createElement(SessionView, { session, registerInteractiveResolver: (prompt) => (ask = prompt) }),
  );
  open.push({ terminal, session });
  /** After Esc longer than the wait that tells it from the start of an arrow key. */
  const settle = (key?: string) => new Promise((resolve) => setTimeout(resolve, key === ESC ? 90 : 30));
  await settle();
  return {
    session,
    agent,
    settle,
    /** Keys that come without a pause before the next ones. */
    type: terminal.press,
    async press(...what: string[]) {
      for (const key of what) {
        terminal.press(key);
        await settle(key);
      }
    },
    async finish() {
      agent.finish();
      await settle();
    },
    /** The agent asks, and the person says no. */
    async refusePermission(): Promise<PermissionDecision> {
      const decided = ask!({ callId: asToolCallId('c1'), name: 'Bash', input: { command: 'ls' } }, { sessionId: session.id, toolDescription: 'Runs a command' } as never);
      await terminal.shown('Esc deny');
      await settle();
      terminal.press(ESC);
      await settle(ESC);
      return decided;
    },
    /** The field's own line. */
    field: () => terminal.screen().split('\n').findLast((line) => line.includes('›'))?.replace('›', '').trim() ?? '',
    screen: terminal.screen,
    close: terminal.close,
    closed: terminal.closed,
    /** The names of the images the last message took along. */
    imagesSent: () => {
      const prompt = session.log.slice().findLast((event) => event.type === 'user_prompt');
      return prompt?.type === 'user_prompt' ? (prompt.attachments ?? []).map((image) => image.name) : [];
    },
  };
}

afterEach(async () => {
  for (const { terminal, session } of open.splice(0)) {
    terminal.close();
    await session.close();
  }
});
