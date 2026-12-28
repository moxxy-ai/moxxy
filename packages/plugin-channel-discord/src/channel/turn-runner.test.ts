import { describe, expect, it } from 'vitest';
import { assertDefined, asTurnId, type MoxxyEvent } from '@moxxy/sdk';
import type { ClientSession as Session } from '@moxxy/sdk';
import type { SendableChannelLike, SentMessageLike } from './discord-like.js';
import { TypingIndicator } from './typing-indicator.js';
import {
  clampEditFrameMs,
  DEFAULT_EDIT_FRAME_MS,
  MIN_EDIT_FRAME_MS,
  runDiscordTurn,
} from './turn-runner.js';

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

describe('clampEditFrameMs (Discord edit rate limit ~5 edits/5s)', () => {
  it('defaults when unset and floors configured values at 1200ms', () => {
    expect(clampEditFrameMs(undefined)).toBe(DEFAULT_EDIT_FRAME_MS);
    expect(DEFAULT_EDIT_FRAME_MS).toBeGreaterThanOrEqual(1_200);
    expect(clampEditFrameMs(50)).toBe(MIN_EDIT_FRAME_MS);
    expect(MIN_EDIT_FRAME_MS).toBeGreaterThanOrEqual(1_200);
    expect(clampEditFrameMs(5_000)).toBe(5_000);
    expect(clampEditFrameMs(Number.NaN)).toBe(DEFAULT_EDIT_FRAME_MS);
  });
});

interface Recorded {
  sends: string[];
  edits: string[];
  /** Every payload sent with attachments: its file names. */
  attachments: string[][];
  channel: SendableChannelLike;
}

function recordedChannel(): Recorded {
  const sends: string[] = [];
  const edits: string[] = [];
  const attachments: string[][] = [];
  const channel: SendableChannelLike = {
    send: async (payload) => {
      if (typeof payload !== 'string' && payload.files) {
        attachments.push(payload.files.map((file) => (file as { name: string }).name));
      }
      sends.push(typeof payload === 'string' ? payload : (payload.content ?? ''));
      const message: SentMessageLike = {
        edit: async (content: string) => {
          edits.push(content);
        },
      };
      return message;
    },
  };
  return { sends, edits, attachments, channel };
}

/**
 * Fake session: `runTurn` pushes scripted events (stamped with the given
 * turnId) through the log subscribers, mirroring how the real Session fans
 * out; the async iterable then completes.
 */
function fakeSession(
  script: (emit: (e: Record<string, unknown>) => Promise<void>) => Promise<void>,
  info: { activeProvider: string; providers: ReadonlyArray<{ name: string; agentName?: string }> } = {
    activeProvider: 'anthropic',
    providers: [],
  },
): Session {
  const listeners = new Set<(e: MoxxyEvent) => void>();
  return {
    getInfo: () => info,
    log: {
      subscribe(fn: (e: MoxxyEvent) => void) {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
    },
    runTurn: (_prompt: string, opts: { turnId: string }) =>
      (async function* () {
        const emit = async (e: Record<string, unknown>): Promise<void> => {
          const event = { ...e, turnId: opts.turnId } as unknown as MoxxyEvent;
          for (const fn of listeners) fn(event);
        };
        await script(emit);
        // The iterator yields nothing extra — rendering happens via the log.
        yield undefined as never;
      })(),
  } as unknown as Session;
}

describe('runDiscordTurn — send-once-then-edit streaming', () => {
  it('sends the first frame, edits it as chunks stream, edits the final in place', async () => {
    const { sends, edits, channel } = recordedChannel();
    const session = fakeSession(async (emit) => {
      await emit({ type: 'assistant_chunk', delta: 'Hello' });
      await sleep(30);
      await emit({ type: 'assistant_chunk', delta: ', world' });
      await sleep(30);
      await emit({ type: 'assistant_message', content: 'Hello, world. Done.' });
    });
    await runDiscordTurn(
      { session, channel, typing: new TypingIndicator(), editFrameMs: 10 },
      { text: 'hi', controller: new AbortController(), turnId: asTurnId('turn-1') },
    );
    // Exactly one streamed message; later frames are edits of it.
    expect(sends).toHaveLength(1);
    const firstSend = sends[0];
    assertDefined(firstSend, 'a streamed frame was sent');
    expect(firstSend.startsWith('Hello')).toBe(true);
    expect(edits.length).toBeGreaterThanOrEqual(1);
    expect(edits[edits.length - 1]).toBe('Hello, world. Done.');
  });

  it('splits a long FINAL frame: edits the head, sends the tails as follow-ups', async () => {
    const { sends, edits, channel } = recordedChannel();
    const line = 'y'.repeat(100);
    const long = Array.from({ length: 45 }, () => line).join('\n'); // ~4545 chars > 1900*2
    const session = fakeSession(async (emit) => {
      await emit({ type: 'assistant_chunk', delta: 'start' });
      await sleep(30);
      await emit({ type: 'assistant_message', content: long });
    });
    await runDiscordTurn(
      { session, channel, typing: new TypingIndicator(), editFrameMs: 10 },
      { text: 'hi', controller: new AbortController(), turnId: asTurnId('turn-2') },
    );
    // First send is the streamed head; final tails arrive as extra sends.
    expect(sends.length).toBeGreaterThanOrEqual(3); // head + >=2 tails
    const finalHead = edits[edits.length - 1];
    assertDefined(finalHead, 'the final frame was edited in place');
    expect(finalHead.length).toBeLessThanOrEqual(1_900);
    // Reassembling head + tails recovers the whole final text.
    const reassembled = [finalHead, ...sends.slice(1)].join('\n');
    expect(reassembled).toBe(long);
  });

  it('sends the images tools returned as attachments after the reply', async () => {
    const { sends, attachments, channel } = recordedChannel();
    const png = Buffer.from('png-bytes').toString('base64');
    const session = fakeSession(async (emit) => {
      await emit({ type: 'tool_call_requested', callId: 'i1', name: 'screenshot', input: {} });
      await emit({
        type: 'tool_result',
        callId: 'i1',
        ok: true,
        output: { forModel: 'the screen', mediaType: 'image/png', base64: png, moreImages: [{ mediaType: 'image/jpeg', base64: 'AAAA' }] },
      });
      await emit({ type: 'assistant_message', content: 'Here is the screen.' });
    });
    await runDiscordTurn(
      { session, channel, typing: new TypingIndicator(), editFrameMs: 10 },
      { text: 'hi', controller: new AbortController(), turnId: asTurnId('turn-img') },
    );
    expect(attachments).toEqual([['image-1.png', 'image-2.jpg']]);
    // The reply went out first, the images after it.
    expect(sends[0]).toContain('Here is the screen.');
    expect(sends[sends.length - 1]).toBe('');
  });

  it('names the agent of the session while it uses the computer, and stops saying so once the turn ends', async () => {
    const { sends, edits, channel } = recordedChannel();
    const session = fakeSession(
      async (emit) => {
        await emit({
          type: 'tool_call_requested',
          callId: 'u1',
          name: 'mcp__computer-use__click',
          input: { app: 'Arc' },
          executedBy: 'provider',
        });
        await sleep(40);
        await emit({ type: 'assistant_message', content: 'Clicked.' });
      },
      { activeProvider: 'codex-agent', providers: [{ name: 'codex-agent', agentName: 'Codex' }] },
    );
    await runDiscordTurn(
      { session, channel, typing: new TypingIndicator(), editFrameMs: 10 },
      { text: 'hi', controller: new AbortController(), turnId: asTurnId('turn-cu') },
    );
    expect(sends[0]).toContain('Codex is using your computer · Arc');
    expect(edits[edits.length - 1]).not.toContain('using your computer');
  });

  it('posts a placeholder when the turn rendered nothing', async () => {
    const { sends, channel } = recordedChannel();
    const session = fakeSession(async () => undefined);
    await runDiscordTurn(
      { session, channel, typing: new TypingIndicator(), editFrameMs: 10 },
      { text: 'hi', controller: new AbortController(), turnId: asTurnId('turn-3') },
    );
    expect(sends).toEqual(['*(no output)*']);
  });

  it('ignores events from OTHER turns (invariant #8: filter by turnId)', async () => {
    const { sends, edits, channel } = recordedChannel();
    const listeners = new Set<(e: MoxxyEvent) => void>();
    const session = {
      log: {
        subscribe(fn: (e: MoxxyEvent) => void) {
          listeners.add(fn);
          return () => listeners.delete(fn);
        },
      },
      runTurn: (_prompt: string, opts: { turnId: string }) =>
        (async function* () {
          const fan = (e: Record<string, unknown>): void => {
            for (const fn of listeners) fn(e as unknown as MoxxyEvent);
          };
          // A concurrent foreign turn's chunk must NOT render here.
          fan({ type: 'assistant_chunk', delta: 'FOREIGN', turnId: 'other-turn' });
          fan({ type: 'assistant_message', content: 'mine', turnId: opts.turnId });
          yield undefined as never;
        })(),
    } as unknown as Session;
    await runDiscordTurn(
      { session, channel, typing: new TypingIndicator(), editFrameMs: 10 },
      { text: 'hi', controller: new AbortController(), turnId: asTurnId('turn-4') },
    );
    const all = [...sends, ...edits].join(' ');
    expect(all).toContain('mine');
    expect(all).not.toContain('FOREIGN');
  });

  it('surfaces a failed turn into the channel instead of dangling', async () => {
    const { sends, channel } = recordedChannel();
    const session = {
      log: { subscribe: () => () => undefined },
      runTurn: () =>
        (async function* () {
          yield undefined as never;
          throw new Error('provider exploded');
        })(),
    } as unknown as Session;
    await runDiscordTurn(
      { session, channel, typing: new TypingIndicator(), editFrameMs: 10 },
      { text: 'hi', controller: new AbortController(), turnId: asTurnId('turn-5') },
    );
    expect(sends.join(' ')).toMatch(/Turn failed: provider exploded/);
  });
});

describe('runDiscordTurn — what the model is told about Discord', () => {
  it('tells the model local file links cannot be opened here and to attach files with discord_send_message', async () => {
    const { channel } = recordedChannel();
    let systemPrompt: string | undefined;
    const session = {
      log: { subscribe: () => () => undefined },
      runTurn: (_prompt: string, opts: { systemPrompt?: string }) => {
        systemPrompt = opts.systemPrompt;
        return (async function* () {})();
      },
    } as unknown as Session;

    await runDiscordTurn(
      { session, channel, typing: new TypingIndicator(), editFrameMs: 1_200 },
      { text: 'send me the photo', controller: new AbortController(), turnId: asTurnId('t-files') },
    );

    expect(systemPrompt).toMatch(/Discord/);
    expect(systemPrompt).toMatch(/file:\/\//);
    expect(systemPrompt).toMatch(/discord_send_message/);
    expect(systemPrompt).toMatch(/files/);
  });
});

describe('runDiscordTurn — a turn answered out loud in a call', () => {
  it('asks the model for a short, speakable reply', async () => {
    const { channel } = recordedChannel();
    const prompts: Array<string | undefined> = [];
    const session = {
      log: { subscribe: () => () => undefined },
      runTurn: (_prompt: string, opts: { systemPrompt?: string }) => {
        prompts.push(opts.systemPrompt);
        return (async function* () {})();
      },
    } as unknown as Session;
    const deps = { session, channel, typing: new TypingIndicator(), editFrameMs: 1_200 };

    await runDiscordTurn(deps, { text: 'hej', spoken: true, controller: new AbortController(), turnId: asTurnId('t-call') });
    await runDiscordTurn(deps, { text: 'hej', controller: new AbortController(), turnId: asTurnId('t-text') });

    expect(prompts[0]).toMatch(/voice call/i);
    expect(prompts[0]).toMatch(/discord_send_message/);
    expect(prompts[0]).toMatch(/before .*tools?.* say .*what you are about to do/i);
    expect(prompts[1]).not.toMatch(/voice call/i);
    // Discord shows neither the browser nor the terminal: a choice a page asks
    // of the user is asked in the chat, not left waiting in a pane.
    for (const prompt of prompts) {
      expect(prompt).toMatch(/cannot see your browser or terminal/i);
      expect(prompt).toMatch(/cookie/i);
      expect(prompt).toMatch(/Channels → Discord/);
    }
  });
});

/** What a call hears of the turn: the reply text and the steps it takes. */
function heardTurn() {
  const heard: unknown[] = [];
  const spoken: string[] = [];
  return {
    heard,
    spoken,
    listener: {
      text: (delta: string) => spoken.push(delta),
      messageEnded: () => spoken.push('<end of message>'),
      messageRestarted: () => spoken.push('<starts again>'),
      toolStarted: (callId: string, name: string, input: unknown) => heard.push(['started', callId, name, input]),
      toolFinished: (callId: string, ok: boolean) => heard.push(['finished', callId, ok]),
    },
  };
}

describe('runDiscordTurn — the reply as it is written, for a call to speak', () => {
  it('passes each streamed piece on, and marks where one message ends', async () => {
    const { channel } = recordedChannel();
    const { spoken, listener } = heardTurn();
    const session = fakeSession(async (emit) => {
      await emit({ type: 'assistant_chunk', delta: 'Już ' });
      await emit({ type: 'assistant_chunk', delta: 'sprawdzam.' });
      await emit({ type: 'assistant_message', content: 'Już sprawdzam.' });
      await emit({ type: 'assistant_chunk', delta: 'Gotowe' });
      await emit({ type: 'assistant_message', content: 'Gotowe' });
    });

    await runDiscordTurn(
      { session, channel, typing: new TypingIndicator(), editFrameMs: 1_200, spokenTurn: listener },
      { text: 'hej', controller: new AbortController(), turnId: asTurnId('t-stream') },
    );

    expect(spoken).toEqual(['Już ', 'sprawdzam.', '<end of message>', 'Gotowe', '<end of message>']);
  });

  it('says when a reply that broke off is written again from the start', async () => {
    const { channel } = recordedChannel();
    const { spoken, listener } = heardTurn();
    const session = fakeSession(async (emit) => {
      await emit({ type: 'provider_request' });
      await emit({ type: 'assistant_chunk', delta: 'The build' });
      await emit({ type: 'provider_request' });
      await emit({ type: 'assistant_chunk', delta: 'The build passed.' });
      await emit({ type: 'assistant_message', content: 'The build passed.' });
    });

    await runDiscordTurn(
      { session, channel, typing: new TypingIndicator(), editFrameMs: 1_200, spokenTurn: listener },
      { text: 'hej', controller: new AbortController(), turnId: asTurnId('t-again') },
    );

    expect(spoken).toEqual(['The build', '<starts again>', 'The build passed.', '<end of message>']);
  });

  it('passes a whole message on when the model did not stream it', async () => {
    const { channel } = recordedChannel();
    const { spoken, listener } = heardTurn();
    const session = fakeSession(async (emit) => {
      await emit({ type: 'assistant_message', content: 'Cała odpowiedź.' });
    });

    await runDiscordTurn(
      { session, channel, typing: new TypingIndicator(), editFrameMs: 1_200, spokenTurn: listener },
      { text: 'hej', controller: new AbortController(), turnId: asTurnId('t-whole') },
    );

    expect(spoken).toEqual(['Cała odpowiedź.', '<end of message>']);
  });

  it('tells the call when an approved step starts and when it ends', async () => {
    const { channel } = recordedChannel();
    const { heard, listener } = heardTurn();
    const session = fakeSession(async (emit) => {
      await emit({ type: 'tool_call_requested', callId: 'c1', name: 'Bash', input: { command: 'pnpm test' } });
      await emit({ type: 'tool_call_approved', callId: 'c1', decidedBy: 'policy', mode: 'allow' });
      await emit({ type: 'tool_result', callId: 'c1', ok: true, output: 'ok' });
      await emit({ type: 'tool_call_requested', callId: 'c2', name: 'Write', input: {} });
      await emit({ type: 'tool_call_denied', callId: 'c2', decidedBy: 'resolver', reason: 'no' });
    });

    await runDiscordTurn(
      { session, channel, typing: new TypingIndicator(), editFrameMs: 1_200, spokenTurn: listener },
      { text: 'hej', controller: new AbortController(), turnId: asTurnId('t-steps') },
    );

    expect(heard).toEqual([
      ['started', 'c1', 'Bash', { command: 'pnpm test' }],
      ['finished', 'c1', true],
    ]);
  });
});
