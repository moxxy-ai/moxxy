/**
 * Editing a message that waits, in the whole terminal view: a real session with
 * a mode that works until it is let go, keys written to the terminal's input and
 * the lines ink draws.
 */
import React from 'react';
import { EventEmitter } from 'node:events';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { render, type Instance } from 'ink';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { Session, autoAllowResolver, silentLogger } from '@moxxy/core';
import { removeDirSync } from '@moxxy/vitest-preset/fs';
import { defineMode, defineProvider, type LLMProvider, type PermissionDecision } from '@moxxy/sdk';
import type { InteractiveSessionProps } from './props.js';
import { SessionView } from './SessionView.js';

const UP = '\x1b[A';
const ESC = '\x1b';
const ENTER = '\r';
type Ask = Parameters<InteractiveSessionProps['registerInteractiveResolver']>[0];

const paste = (text: string) => `\x1b[200~${text}\x1b[201~`;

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

const open: Array<{ app: Instance; session: Session }> = [];

async function terminal({ supportsImages = false } = {}) {
  const { session, agent } = workingSession(standIn(supportsImages));
  const keys = new PassThrough();
  const stdin = Object.assign(keys, { isTTY: true, setRawMode: () => keys, ref: () => keys, unref: () => keys });
  const stdout = Object.assign(new EventEmitter(), {
    columns: 100,
    rows: 40,
    isTTY: true,
    drawn: '',
    write(chunk: string) {
      stdout.drawn = chunk;
      return true;
    },
  });
  let ask: Ask | undefined;
  const app = render(
    React.createElement(SessionView, { session, registerInteractiveResolver: (prompt) => (ask = prompt) }),
    { stdin: stdin as never, stdout: stdout as never, debug: true, patchConsole: false, exitOnCtrlC: false },
  );
  open.push({ app, session });
  /** After Esc longer than the wait that tells it from the start of an arrow key. */
  const settle = (key?: string) => new Promise((resolve) => setTimeout(resolve, key === ESC ? 90 : 30));
  await settle();
  return {
    agent,
    async press(...what: string[]) {
      for (const key of what) {
        keys.write(key);
        await settle(key);
      }
    },
    async finish() {
      agent.finish();
      await settle();
    },
    /** The agent asks, and the person says no. */
    async refusePermission(): Promise<PermissionDecision> {
      const decided = ask!({ callId: 'c1', name: 'Bash', input: { command: 'ls' } }, { sessionId: session.id, toolDescription: 'Runs a command' } as never);
      await settle();
      expect(stdout.drawn).toContain('Esc deny');
      keys.write(ESC);
      await settle(ESC);
      return decided;
    },
    /** The field's own line. */
    field: () => stdout.drawn.split('\n').findLast((line) => line.includes('›'))?.replace('›', '').trim() ?? '',
    screen: () => stdout.drawn,
    /** The names of the images the last message took along. */
    imagesSent: () => {
      const prompt = session.log.slice().findLast((event) => event.type === 'user_prompt');
      return prompt?.type === 'user_prompt' ? (prompt.attachments ?? []).map((image) => image.name) : [];
    },
  };
}

afterEach(async () => {
  for (const { app, session } of open.splice(0)) {
    app.unmount();
    await session.close();
  }
});

describe('editing a message that waits', () => {
  it('opens in the field with ↑, and Enter puts the new words in its place', async () => {
    const t = await terminal();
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
    const t = await terminal();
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
    const t = await terminal();
    await t.press('first', ENTER, 'second', ENTER, 'third', ENTER, UP);
    await t.finish();
    expect(t.agent.given).toEqual(['first']);

    await t.press(' try', ENTER);
    expect(t.agent.given).toEqual(['first', 'second try\n\nthird']);
  });

  it('goes out as soon as the edit is cancelled, when its turn has come', async () => {
    const t = await terminal();
    await t.press('first', ENTER, 'second', ENTER, UP);
    await t.finish();
    await t.press(ESC);
    expect(t.agent.given).toEqual(['first', 'second']);
  });

  it('hands over to the next message with ↑, which keeps the words written so far', async () => {
    const t = await terminal();
    await t.press('first', ENTER, 'second', ENTER, 'third', ENTER, UP, ' try', UP);
    expect(t.field()).toBe('third');
    expect(t.screen()).toContain('editing 2 of 2');

    await t.press('!', ENTER);
    await t.finish();
    expect(t.agent.given).toEqual(['first', 'second try\n\nthird!']);
  });

  it('keeps the words while the agent asks for a permission', async () => {
    const t = await terminal();
    await t.press('first', ENTER, 'second', ENTER, 'a draft', UP, ' try');
    await expect(t.refusePermission()).resolves.toMatchObject({ mode: 'deny' });
    expect(t.field()).toBe('second try');

    await t.press(ENTER);
    expect(t.field()).toBe('a draft');
    await t.finish();
    expect(t.agent.given).toEqual(['first', 'second try']);
  });

  it('stays a message when its new words look like a command', async () => {
    const t = await terminal();
    await t.press('first', ENTER, 'x', ENTER, UP, '\x7f', '/help', ENTER);
    await t.finish();
    expect(t.agent.given).toEqual(['first', '/help']);
  });

  it('leaves the keys that send and drop a message to the time after it', async () => {
    const t = await terminal();
    await t.press('first', ENTER, 'second', ENTER, 'third', ENTER, UP, '\x14', '\x02', ESC);
    await t.finish();
    expect(t.agent.given).toEqual(['first', 'second\n\nthird']);
  });

  it('edits the message that was sent ahead too', async () => {
    const t = await terminal();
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
    const t = await terminal({ supportsImages: true });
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
    const t = await terminal();
    await t.press('first', ENTER, 'second', ENTER, UP, ' ', image('one.png'), ENTER);
    expect(t.screen()).toContain("doesn't accept images");
    expect(t.field()).toBe('second [Image #1]');
    await t.press(ESC);
    await t.finish();
    expect(t.agent.given).toEqual(['first', 'second']);
  });
});

describe('the words in the field', () => {
  it('stay when the agent asks for a permission', async () => {
    const t = await terminal();
    await t.press('first', ENTER, 'half a sentence');
    await t.refusePermission();
    expect(t.field()).toBe('half a sentence');
  });

  it('can be typed after a dialog came up in the middle of a paste', async () => {
    const t = await terminal();
    await t.press('\x1b[200~half a pas');
    await t.refusePermission();
    await t.press('typed');
    expect(t.field()).toBe('typed');
  });

  it('do not open anything with ↑ when nothing waits', async () => {
    const t = await terminal();
    await t.press('a draft', UP);
    expect(t.field()).toBe('a draft');
    expect(t.screen()).not.toContain('editing');
  });
});
