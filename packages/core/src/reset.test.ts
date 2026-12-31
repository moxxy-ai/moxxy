/** Clearing a conversation (`/new`): what belongs to the old one ends first, and the next message opens an empty one. */
import { describe, expect, it } from 'vitest';
import { definePlugin, defineMode, defineProvider, type AgentActivity, type AgentTurnStart, type LifecycleHooks } from '@moxxy/sdk';
import { collectTurn } from './run-turn.js';
import { Session } from './session.js';

/** A conversation on an agent the test speaks for, with a plugin that hears it being cleared. */
function build(hooks: LifecycleHooks) {
  let reports: (activity: AgentActivity) => void = () => undefined;
  let starts: (start: AgentTurnStart) => void = () => undefined;
  const models = [{ id: 'm1', contextWindow: 1_000, supportsTools: false, supportsStreaming: true }];
  const session = new Session({ cwd: '/tmp', silent: true });
  session.pluginHost.registerStatic(
    definePlugin({
      name: 'agent-and-mode',
      providers: [
        defineProvider({
          name: 'agent',
          models,
          createClient: () => ({
            name: 'agent',
            models,
            stream: async function* () {},
            countTokens: async () => 0,
            onAgentActivity: (listener) => {
              reports = listener;
              return () => undefined;
            },
            onAgentTurn: (listener) => {
              starts = listener;
              return () => undefined;
            },
          }),
        }),
      ],
      modes: [defineMode({ name: 'quiet', run: async function* () {} })],
      hooks,
    }),
  );
  session.providers.setActive('agent');
  session.modes.setActive('quiet');
  return {
    session,
    reports: (events: AgentActivity['events']) => reports({ sessionId: String(session.id), events }),
    takesUpATurn: () => starts({ sessionId: String(session.id), name: 'pnpm test ended' }),
  };
}

/** The skill folders, read before each turn, take until the test says so. */
function slowSkills(session: Session): () => void {
  let read: () => void = () => undefined;
  const reading = new Promise<void>((resolve) => (read = resolve));
  session.refreshSkills = () => reading;
  return read;
}

const settled = () => new Promise((resolve) => setImmediate(resolve));

const said = (session: Session) => session.log.ofType('user_prompt').map((event) => event.text);

describe('clearing a conversation', () => {
  it('lets every plugin end what belongs to it before it is emptied', async () => {
    const seen: string[][] = [];
    const { session } = build({
      onReset: async (ctx) => {
        await Promise.resolve();
        seen.push([String(ctx.sessionId), ...said(session)]);
      },
    });
    await collectTurn(session, 'use port 5433');

    await session.reset();

    expect(seen).toEqual([[String(session.id), 'use port 5433']]);
    expect(session.log.length).toBe(0);
  });

  it('leaves nothing in the new one of what an agent reports as it ends', async () => {
    const { session, reports } = build({
      onReset: () => reports([{ type: 'background_work', work: [] }]),
    });
    reports([{ type: 'background_work', work: [{ id: 'w1', kind: 'command', label: 'pnpm dev' }] }]);
    reports([{ type: 'scheduled_wakeups', wakeups: [{ id: 'c1', prompt: 'look again', dueAtMs: null, recurring: false }] }]);
    await expect.poll(() => session.getInfo().scheduledWakeups?.length).toBe(1);

    await session.reset();
    await settled();

    expect(session.log.length).toBe(0);
    expect(session.getInfo().scheduledWakeups).toEqual([]);
  });

  it('keeps a message sent meanwhile: it is the first of the new conversation', async () => {
    let ended: () => void = () => undefined;
    const { session } = build({ onReset: () => new Promise<void>((resolve) => (ended = resolve)) });
    await collectTurn(session, 'use port 5433');

    const reset = session.reset();
    const next = collectTurn(session, 'which port?');
    await settled();
    ended();
    await Promise.all([reset, next]);

    expect(said(session)).toEqual(['which port?']);
  });

  it('does not open the new one with a message that was stopped to clear it', async () => {
    let ended: () => void = () => undefined;
    const { session } = build({ onReset: () => new Promise<void>((resolve) => (ended = resolve)) });
    const stop = new AbortController();

    const old = collectTurn(session, 'use port 5433', { signal: stop.signal });
    stop.abort();
    const reset = session.reset();
    const later = new AbortController();
    const next = collectTurn(session, 'which port?', { signal: later.signal });
    await settled();
    later.abort();
    ended();

    expect(await old).toEqual([]);
    await Promise.all([reset, next]);
    // One stopped only once the conversation was being cleared is the new one's, as after any Stop.
    expect(said(session)).toEqual(['which port?']);
  });

  it('does not open the new one with a stopped message that was still on its way when the old one was gone', async () => {
    const { session } = build({});
    const skillsRead = slowSkills(session);
    const stop = new AbortController();

    const old = collectTurn(session, 'use port 5433', { signal: stop.signal });
    stop.abort();
    await session.reset();
    skillsRead();

    expect(await old).toEqual([]);
    expect(session.log.length).toBe(0);
  });

  it('does not open the new one with a message stopped to clear it again', async () => {
    let ended: () => void = () => undefined;
    const { session } = build({ onReset: () => new Promise<void>((resolve) => (ended = resolve)) });
    const first = session.reset();
    const stop = new AbortController();
    const old = collectTurn(session, 'use port 5433', { signal: stop.signal });
    await settled();

    stop.abort();
    const second = session.reset();
    ended();
    await Promise.all([first, second, old]);

    expect(session.log.length).toBe(0);
  });

  it.each([
    ['before it is cleared', 'before'],
    ['just before, while its report is still being written', 'just before'],
    ['while it is cleared', 'meanwhile'],
  ] as const)('does not open the new one with a turn the agent took up by itself %s', async (_when, when) => {
    const { session, takesUpATurn } = build({
      onReset: () => {
        if (when === 'meanwhile') takesUpATurn();
      },
    });
    const skillsRead = slowSkills(session);

    if (when !== 'meanwhile') takesUpATurn();
    if (when !== 'just before') await settled();
    await session.reset();
    skillsRead();
    await settled();

    expect(session.log.length).toBe(0);
    expect(session.inUse()).toEqual([]);
  });

  it('empties it also when a plugin fails to end its part', async () => {
    const { session } = build({
      onReset: () => {
        throw new Error('no');
      },
    });
    await collectTurn(session, 'use port 5433');

    await session.reset();

    expect(session.log.length).toBe(0);
  });
});
