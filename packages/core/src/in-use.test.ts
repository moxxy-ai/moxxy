import { afterEach, describe, expect, it } from 'vitest';
import {
  asSessionId,
  asTurnId,
  defineMode,
  definePlugin,
  defineProvider,
  type AgentActivity,
  type AgentTurnStart,
  type LifecycleHooks,
  type SurfaceInstance,
} from '@moxxy/sdk';
import { collectTurn } from './run-turn.js';
import { Session } from './session.js';
import {
  clearRetainedChildren,
  registerRetainedChild,
  releaseRetainedChild,
  type RetainedChildSession,
} from './subagents/registry.js';

/** A conversation whose turns run until the test lets them end, on an agent the test speaks for. */
function build() {
  let end = (): void => undefined;
  const ended = new Promise<void>((resolve) => {
    end = resolve;
  });
  let startsByItself: (start: AgentTurnStart) => void = () => undefined;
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
            onAgentTurn: (listener) => {
              startsByItself = listener;
              return () => undefined;
            },
            onAgentActivity: (listener) => {
              reports = listener;
              return () => undefined;
            },
          }),
        }),
      ],
      modes: [
        defineMode({
          name: 'until-told',
          run: async function* () {
            await ended;
          },
        }),
      ],
    }),
  );
  session.providers.setActive('agent');
  session.modes.setActive('until-told');
  return {
    session,
    end: () => end(),
    startsByItself: (name: string) => startsByItself({ sessionId: String(session.id), name }),
    reports: (events: AgentActivity['events']) => reports({ sessionId: String(session.id), events }),
  };
}

const settled = () => new Promise((resolve) => setImmediate(resolve));

function plugin(name: string, hooks: LifecycleHooks) {
  return definePlugin({ name, hooks });
}

afterEach(() => clearRetainedChildren());

describe('what still needs the process of a conversation', () => {
  it('is nothing when nothing goes on', () => {
    expect(build().session.inUse()).toEqual([]);
  });

  it('is a turn, from its first step to its last', async () => {
    const { session, end } = build();
    const turn = collectTurn(session, 'go');
    expect(session.inUse()).toEqual(['a turn runs']);

    await settled();
    expect(session.inUse()).toEqual(['a turn runs']);

    end();
    await turn;
    expect(session.inUse()).toEqual([]);
  });

  it('is a turn somebody drives through a view of the conversation, as a webhook does', async () => {
    const { session, end } = build();
    const turn = collectTurn(Object.create(session) as Session, 'a delivery arrived', { origin: { kind: 'webhook', name: 'mail' } });
    await settled();

    expect(session.inUse()).toEqual(['a turn runs']);
    end();
    await turn;
    expect(session.inUse()).toEqual([]);
  });

  it('is a turn that failed no longer', async () => {
    const { session } = build();
    session.modes.register(defineMode({ name: 'fails', run: async function* () { throw new Error('no'); } }));
    session.modes.setActive('fails');

    await expect(collectTurn(session, 'go')).rejects.toThrow('no');

    expect(session.inUse()).toEqual([]);
  });

  it('is a turn the agent starts by itself, from the moment it says so', async () => {
    const { session, end, startsByItself } = build();
    startsByItself('List files finished in the background');
    expect(session.inUse()).toEqual(['a turn runs']);

    await settled();
    expect(session.inUse()).toEqual(['a turn runs']);

    end();
    await settled();
    await settled();
    expect(session.inUse()).toEqual([]);
  });

  it('is work the agent runs in the background, until the agent says it ended', async () => {
    const { session, reports } = build();
    reports([{ type: 'background_work', work: [{ id: 'b1', kind: 'command', label: 'npm run dev' }] }]);
    await settled();
    expect(session.inUse()).toEqual(['the agent works in the background']);

    reports([{ type: 'background_work', work: [] }]);
    await settled();
    expect(session.inUse()).toEqual([]);
  });

  it('is an agent that set itself to come back', async () => {
    const { session, reports } = build();
    reports([{ type: 'scheduled_wakeups', wakeups: [{ id: 'w1', prompt: 'look again', dueAtMs: Date.now() + 60_000, recurring: false }] }]);
    await settled();

    expect(session.inUse()).toEqual(['the agent set itself to come back']);
  });

  it('is a question the person has not answered yet', async () => {
    const { session } = build();
    session.questions.attachSurface();
    const asking = session.questions.ask({
      turnId: asTurnId('t1'),
      questions: [{ id: 'q', question: 'Which?', options: [{ id: 'a', label: 'A' }], multiSelect: false, allowOther: false }],
      signal: new AbortController().signal,
    });
    expect(session.inUse()).toEqual(['a question waits for the person']);

    await settled();
    await session.questions.closeOnNewMessage(asTurnId('t2'));
    await asking;
    expect(session.inUse()).toEqual([]);
  });

  it('is a pane, from when it begins to open until its last viewer leaves', async () => {
    const { session } = build();
    const shell: SurfaceInstance = { id: 's1', kind: 'terminal', onData: () => () => undefined, input: () => undefined, close: () => undefined };
    session.surfaceRegistry.register({ kind: 'terminal', open: async () => shell });

    const opening = session.surfaces.open('terminal');
    expect(session.inUse()).toEqual(['a pane is open']);
    await opening;
    expect(session.inUse()).toEqual(['a pane is open']);

    await session.surfaces.close('s1');
    expect(session.inUse()).toEqual([]);
  });

  it('is a sub-agent of this conversation that waits to go on, not one of another', () => {
    const { session } = build();
    const paused = (id: string, parent: Pick<Session, 'id'>) =>
      registerRetainedChild({ childSessionId: asSessionId(id), parentSession: parent } as unknown as RetainedChildSession);
    paused('other-child', { id: asSessionId('another conversation') });
    expect(session.inUse()).toEqual([]);

    paused('own-child', session);
    expect(session.inUse()).toEqual(['a sub-agent waits to go on']);

    releaseRetainedChild(asSessionId('own-child'));
    expect(session.inUse()).toEqual([]);
  });
});

describe('what the plugins still need the process for', () => {
  it('is what each one answers, by its name', () => {
    const { session } = build();
    session.pluginHost.registerStatic(plugin('jobs', { onIdleCheck: () => 'a command runs', onShutdown: () => undefined }));
    session.pluginHost.registerStatic(plugin('idle', { onIdleCheck: () => undefined, onShutdown: () => undefined }));

    expect(session.inUse()).toEqual(['jobs: a command runs']);
  });

  it('is unknown, so the process stays, for one that has something to shut down and does not say', () => {
    const { session } = build();
    session.pluginHost.registerStatic(plugin('older', { onShutdown: () => undefined }));

    expect(session.inUse()).toEqual(['older: does not say whether it is in use']);
  });

  it('is nothing for one that has nothing to shut down', () => {
    const { session } = build();
    session.pluginHost.registerStatic(plugin('watches', { onInit: () => undefined, onEvent: () => undefined }));

    expect(session.inUse()).toEqual([]);
  });

  it('is unknown for one whose answer fails or comes late', () => {
    const { session } = build();
    session.pluginHost.registerStatic(
      plugin('fails', {
        onIdleCheck: () => {
          throw new Error('no state yet');
        },
      }),
    );
    session.pluginHost.registerStatic(plugin('late', { onIdleCheck: (async () => undefined) as unknown as () => undefined }));

    expect(session.inUse()).toEqual(['fails: does not say whether it is in use', 'late: does not say whether it is in use']);
  });
});
