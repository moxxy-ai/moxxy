/** Clearing a conversation (`/new`): what belongs to the old one ends first, and the next message opens an empty one. */
import { describe, expect, it } from 'vitest';
import { definePlugin, defineMode, defineProvider, type AgentActivity, type LifecycleHooks } from '@moxxy/sdk';
import { collectTurn } from './run-turn.js';
import { Session } from './session.js';

/** A conversation on an agent the test speaks for, with a plugin that hears it being cleared. */
function build(hooks: LifecycleHooks) {
  let reports: (activity: AgentActivity) => void = () => undefined;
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
          }),
        }),
      ],
      modes: [defineMode({ name: 'quiet', run: async function* () {} })],
      hooks,
    }),
  );
  session.providers.setActive('agent');
  session.modes.setActive('quiet');
  return { session, reports: (events: AgentActivity['events']) => reports({ sessionId: String(session.id), events }) };
}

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
    await new Promise((resolve) => setImmediate(resolve));

    expect(session.log.length).toBe(0);
    expect(session.getInfo().scheduledWakeups).toEqual([]);
  });

  it('keeps a message sent meanwhile: it is the first of the new conversation', async () => {
    let ended: () => void = () => undefined;
    const { session } = build({ onReset: () => new Promise<void>((resolve) => (ended = resolve)) });
    await collectTurn(session, 'use port 5433');

    const reset = session.reset();
    const next = collectTurn(session, 'which port?');
    await new Promise((resolve) => setImmediate(resolve));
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
    await new Promise((resolve) => setImmediate(resolve));
    later.abort();
    ended();

    expect(await old).toEqual([]);
    await Promise.all([reset, next]);
    // One stopped only once the conversation was being cleared is the new one's, as after any Stop.
    expect(said(session)).toEqual(['which port?']);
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
