import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { __setApiOverride, chatStore, connectionStore } from '@moxxy/client-core';
import type { MoxxyApi } from '@moxxy/desktop-ipc-contract';
import { useAgentSession, type ModelOwner } from './useAgentSession';
import { setModelPreference } from './modelPreferences';
import { __resetToastsForTests, getToasts } from '../../notices/toast-store';
import type { AgentCliReport } from '@moxxy/sdk';
import { SESSION_INFO_REFRESH_EVENT, type SessionInfo } from './types';

const info: SessionInfo = {
  providers: [{ name: 'codex-agent', models: [{ id: 'gpt-5' }] }],
  modes: ['default'],
  activeProvider: 'codex-agent',
  activeMode: 'default',
  activeModeBadge: null,
};

/** Tiny host that surfaces the hook's state so tests can assert on the DOM. */
function Probe({
  workspaceId,
  disabled,
  modelOwner,
}: {
  readonly workspaceId: string;
  readonly disabled: boolean;
  readonly modelOwner?: ModelOwner;
}): JSX.Element {
  const agent = useAgentSession(workspaceId, disabled, modelOwner);
  if (!agent.info) return <div>no-info</div>;
  return (
    <div>
      <span>{agent.info.activeProvider}</span>
      <span data-testid="mode">{agent.info.activeMode}</span>
      <span data-testid="selected-model">{agent.selectedModel ?? 'default'}</span>
      <span data-testid="waiting-for">{agent.awaitedProvider ?? 'nobody'}</span>
      <span data-testid="own-agent">{agent.ownAgentAnswer ?? 'ready'}</span>
      <button type="button" onClick={() => void agent.onPickProviderModel('openai', 'gpt-6-luna')}>
        pick openai
      </button>
      <button type="button" onClick={() => void agent.onPickProviderModel('codex-agent', 'gpt-5')}>
        pick
      </button>
      <button type="button" onClick={() => void agent.onPickProviderModel('codex-agent', null)}>
        pick provider
      </button>
      <button
        type="button"
        onClick={() => void agent.onPickProviderModel('codex-agent', 'vendor/model-v2', 200_000)}
      >
        pick custom
      </button>
    </div>
  );
}

function installInfoSequence(values: ReadonlyArray<SessionInfo | null>) {
  let index = 0;
  const invoke = vi.fn(async (cmd: string) => {
    if (cmd !== 'session.info') throw new Error(`unexpected ${cmd}`);
    const value = values[Math.min(index, values.length - 1)] ?? null;
    index += 1;
    return value;
  });
  __setApiOverride({ invoke, subscribe: () => () => {} } as unknown as MoxxyApi);
  return invoke;
}

afterEach(() => {
  vi.useRealTimers();
  __setApiOverride(null);
  connectionStore.setActive(null);
  localStorage.clear();
  __resetToastsForTests();
});

describe('useAgentSession', () => {
  it('refetches session.info when a starting session becomes ready', async () => {
    const invoke = installInfoSequence([null, info]);
    const { rerender } = render(<Probe workspaceId="session-a" disabled />);

    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
    expect(screen.queryByText('codex-agent')).toBeNull();

    rerender(<Probe workspaceId="session-a" disabled={false} />);

    expect(await screen.findByText('codex-agent')).toBeInTheDocument();
    expect(screen.getByTestId('mode')).toHaveTextContent('default');
  });

  it('refetches session.info when the target session connection reaches connected', async () => {
    const invoke = installInfoSequence([null, info]);
    render(<Probe workspaceId="fresh-session" disabled={false} />);

    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
    expect(screen.queryByText('codex-agent')).toBeNull();

    act(() => {
      connectionStore.setSnapshot('fresh-session', {
        phase: {
          phase: 'connected',
          socket: '/tmp/fresh-session.sock',
          sessionId: 'fresh-session',
          activeProvider: 'codex-agent',
          activeMode: 'default',
        },
        cliPath: null,
        attempts: 0,
        log: [],
      });
    });

    expect(await screen.findByText('codex-agent')).toBeInTheDocument();
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it('keeps retrying session.info after connected until a fresh runner exposes providers', async () => {
    vi.useFakeTimers();
    connectionStore.setSnapshot('fresh-session', {
      phase: {
        phase: 'connected',
        socket: '/tmp/fresh-session.sock',
        sessionId: 'fresh-session',
        activeProvider: 'codex-agent',
        activeMode: 'default',
      },
      cliPath: null,
      attempts: 0,
      log: [],
    });
    const invoke = installInfoSequence([null, info]);
    render(<Probe workspaceId="fresh-session" disabled={false} />);

    await vi.waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
    expect(screen.queryByText('codex-agent')).toBeNull();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(750);
    });

    expect(screen.getByText('codex-agent')).toBeInTheDocument();
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it('keeps retrying session.info even when the connected snapshot is missed', async () => {
    vi.useFakeTimers();
    const invoke = installInfoSequence([null, info]);
    render(<Probe workspaceId="missed-snapshot-session" disabled={false} />);

    await vi.waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
    expect(screen.queryByText('codex-agent')).toBeNull();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(750);
    });

    expect(screen.getByText('codex-agent')).toBeInTheDocument();
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it('persists a picked model through the shared session.setModel command', async () => {
    const invoke = vi.fn(async (cmd: string) => {
      if (cmd === 'session.info') return info;
      if (cmd === 'session.setModel') return undefined;
      throw new Error(`unexpected ${cmd}`);
    });
    __setApiOverride({ invoke, subscribe: () => () => {} } as unknown as MoxxyApi);

    render(<Probe workspaceId="session-model" disabled={false} />);

    fireEvent.click(await screen.findByRole('button', { name: 'pick' }));

    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('session.setModel', {
        workspaceId: 'session-model',
        model: 'gpt-5',
        contextWindow: null,
      }),
    );
  });

  it('persists custom model context metadata through session.setModel', async () => {
    const invoke = vi.fn(async (cmd: string) => {
      if (cmd === 'session.info') return info;
      if (cmd === 'session.setModel') return undefined;
      throw new Error(`unexpected ${cmd}`);
    });
    __setApiOverride({ invoke, subscribe: () => () => {} } as unknown as MoxxyApi);

    render(<Probe workspaceId="custom-model-context" disabled={false} />);
    fireEvent.click(await screen.findByRole('button', { name: 'pick custom' }));

    await waitFor(() => expect(invoke).toHaveBeenCalledWith('session.setModel', {
      workspaceId: 'custom-model-context',
      model: 'vendor/model-v2',
      contextWindow: 200_000,
    }));
    expect(chatStore.getModelContextWindow('custom-model-context')).toBe(200_000);
  });

  it('says why when a switch to another provider is refused, and keeps the model the chat is on', async () => {
    const refusal = 'Codex has not said yet whether it is signed in. Try again in a moment.';
    const invoke = vi.fn(async (cmd: string) => {
      if (cmd === 'session.info') return { ...info, activeProvider: 'openai' };
      if (cmd === 'session.setProvider') throw new Error(refusal);
      if (cmd === 'session.setModel') return undefined;
      throw new Error(`unexpected ${cmd}`);
    });
    __setApiOverride({ invoke, subscribe: () => () => {} } as unknown as MoxxyApi);

    render(<Probe workspaceId="refused-switch" disabled={false} />);
    fireEvent.click(await screen.findByRole('button', { name: 'pick' }));

    await waitFor(() =>
      expect(getToasts()).toMatchObject([{ tone: 'error', title: 'The model was not changed', body: refusal }]),
    );
    expect(invoke.mock.calls.map(([cmd]) => cmd)).not.toContain('session.setModel');
    expect(chatStore.getModel('refused-switch')).toBeNull();
  });

  /** The chat runs on openai; a switch to the agent waits until the test answers it. */
  function holdAgentSwitch() {
    let answer: { readonly signedIn: () => void; readonly refused: (why: string) => void } | null = null;
    const invoke = vi.fn(async (cmd: string, args?: unknown) => {
      if (cmd === 'session.info') return { ...info, activeProvider: 'openai' };
      if (cmd === 'session.setModel') return undefined;
      if (cmd !== 'session.setProvider') throw new Error(`unexpected ${cmd}`);
      if ((args as { provider: string }).provider === 'openai') return undefined;
      return new Promise<void>((resolve, reject) => {
        answer = { signedIn: resolve, refused: (why) => reject(new Error(why)) };
      });
    });
    __setApiOverride({ invoke, subscribe: () => () => {} } as unknown as MoxxyApi);
    return { invoke, answer: () => answer! };
  }

  it('names the provider a switch waits for, only when it takes a moment, and until it answers', async () => {
    const held = holdAgentSwitch();
    render(<Probe workspaceId="waiting-switch" disabled={false} />);
    fireEvent.click(await screen.findByRole('button', { name: 'pick' }));
    // An answer that comes at once must not flash anything.
    expect(screen.getByTestId('waiting-for')).toHaveTextContent('nobody');
    await waitFor(() => expect(screen.getByTestId('waiting-for')).toHaveTextContent('codex-agent'));

    await act(async () => held.answer().signedIn());

    expect(screen.getByTestId('waiting-for')).toHaveTextContent('nobody');
    await waitFor(() => expect(chatStore.getModel('waiting-switch')).toBe('gpt-5'));
  });

  it('stops naming it when the switch is refused', async () => {
    const held = holdAgentSwitch();
    render(<Probe workspaceId="waiting-refused" disabled={false} />);
    fireEvent.click(await screen.findByRole('button', { name: 'pick' }));
    await waitFor(() => expect(screen.getByTestId('waiting-for')).toHaveTextContent('codex-agent'));

    await act(async () => held.answer().refused('Codex has not said yet whether it is signed in.'));

    expect(screen.getByTestId('waiting-for')).toHaveTextContent('nobody');
    expect(getToasts()).toHaveLength(1);
  });

  it('shows the wait only in the chat that waits, also after leaving it and coming back', async () => {
    const held = holdAgentSwitch();
    const { rerender } = render(<Probe workspaceId="waiting-here" disabled={false} />);
    fireEvent.click(await screen.findByRole('button', { name: 'pick' }));
    await waitFor(() => expect(screen.getByTestId('waiting-for')).toHaveTextContent('codex-agent'));

    rerender(<Probe workspaceId="another-chat" disabled={false} />);
    expect(await screen.findByTestId('waiting-for')).toHaveTextContent('nobody');

    rerender(<Probe workspaceId="waiting-here" disabled={false} />);
    expect(await screen.findByTestId('waiting-for')).toHaveTextContent('codex-agent');
    await act(async () => held.answer().signedIn());
  });

  it('keeps the model picked last when an earlier switch is answered after it, without a word about that one', async () => {
    const held = holdAgentSwitch();
    render(<Probe workspaceId="two-picks" disabled={false} />);
    fireEvent.click(await screen.findByRole('button', { name: 'pick' }));
    await waitFor(() => expect(screen.getByTestId('waiting-for')).toHaveTextContent('codex-agent'));

    // Back to the provider the chat still runs on: the runner has to hear it, or the first switch would still count.
    fireEvent.click(screen.getByRole('button', { name: 'pick openai' }));
    await waitFor(() => expect(chatStore.getModel('two-picks')).toBe('gpt-6-luna'));
    expect(held.invoke).toHaveBeenCalledWith('session.setProvider', { workspaceId: 'two-picks', provider: 'openai' });
    expect(screen.getByTestId('waiting-for')).toHaveTextContent('nobody');

    await act(async () => held.answer().refused('Another provider was picked meanwhile.'));

    expect(chatStore.getModel('two-picks')).toBe('gpt-6-luna');
    expect(getToasts()).toEqual([]);
  });

  describe('whether the agent the chat runs on has said that it is signed in', () => {
    const claude = { name: 'claude-code', agentName: 'Claude', models: [{ id: 'claude-haiku-5-5' }] };
    const onClaude: SessionInfo = { ...info, providers: [claude], activeProvider: 'claude-code', readyProviders: [] };

    it('is being checked until it answers, and after 30 seconds without an answer it is silent', async () => {
      vi.useFakeTimers();
      installInfoSequence([onClaude]);
      render(<Probe workspaceId="own-silent" disabled={false} />);
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(screen.getByTestId('own-agent')).toHaveTextContent('checking');

      await act(() => vi.advanceTimersByTimeAsync(30_000));

      expect(screen.getByTestId('own-agent')).toHaveTextContent('silent');
    });

    it('counts the 30 seconds once, also when the chat is read again after a message or was left meanwhile', async () => {
      vi.useFakeTimers();
      const invoke = vi.fn(async (_cmd: string, args: { workspaceId: string }) =>
        args.workspaceId === 'own-counted' ? { ...onClaude, sessionId: 'run-1' } : info,
      );
      __setApiOverride({ invoke, subscribe: () => () => {} } as unknown as MoxxyApi);
      const { rerender } = render(<Probe workspaceId="own-counted" disabled={false} />);
      await act(() => vi.advanceTimersByTimeAsync(0));
      await act(() => vi.advanceTimersByTimeAsync(20_000));

      rerender(<Probe workspaceId="own-counted" disabled />);
      await act(() => vi.advanceTimersByTimeAsync(5_000));
      expect(screen.getByTestId('own-agent')).toHaveTextContent('checking');
      rerender(<Probe workspaceId="another-chat" disabled={false} />);
      await act(() => vi.advanceTimersByTimeAsync(6_000));
      expect(screen.getByTestId('own-agent')).toHaveTextContent('ready');

      rerender(<Probe workspaceId="own-counted" disabled={false} />);
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(screen.getByTestId('own-agent')).toHaveTextContent('silent');
    });

    it('is ready as soon as the runner says so', async () => {
      installInfoSequence([onClaude, { ...onClaude, readyProviders: ['claude-code'] }]);
      render(<Probe workspaceId="own-late" disabled={false} />);
      await waitFor(() => expect(screen.getByTestId('own-agent')).toHaveTextContent('checking'));

      act(() => void window.dispatchEvent(new CustomEvent(SESSION_INFO_REFRESH_EVENT)));

      await waitFor(() => expect(screen.getByTestId('own-agent')).toHaveTextContent('ready'));
    });

    const report = { agent: 'claude', name: 'Claude', update: { kind: 'none' } } as unknown as AgentCliReport;
    it.each<[string, SessionInfo]>([
      ['it is signed out, which the chat says elsewhere', { ...onClaude, providers: [{ ...claude, agentCli: { ...report, signedIn: false } }] }],
      ['the chat runs on a provider that needs only a key', { ...info, readyProviders: [] }],
      ['the runner is too old to say', { ...onClaude, readyProviders: undefined }],
    ])('is not waited for when %s', async (_why, answer) => {
      installInfoSequence([answer]);
      render(<Probe workspaceId="own-none" disabled={false} />);
      expect(await screen.findByTestId('own-agent')).toHaveTextContent('ready');
    });
  });

  it('restores the exact provider model after the desktop restarts', async () => {
    const workspaceId = 'restart-model';
    const invoke = vi.fn(async (cmd: string) => {
      if (cmd === 'session.info') return info;
      if (cmd === 'session.setModel') return undefined;
      throw new Error(`unexpected ${cmd}`);
    });
    __setApiOverride({ invoke, subscribe: () => () => {} } as unknown as MoxxyApi);

    const first = render(<Probe workspaceId={workspaceId} disabled={false} />);
    fireEvent.click(await screen.findByRole('button', { name: 'pick' }));
    await waitFor(() => expect(screen.getByTestId('selected-model')).toHaveTextContent('gpt-5'));
    first.unmount();

    chatStore.setModel(workspaceId, null);
    invoke.mockClear();
    render(<Probe workspaceId={workspaceId} disabled={false} />);

    await waitFor(() => expect(screen.getByTestId('selected-model')).toHaveTextContent('gpt-5'));
    expect(invoke).toHaveBeenCalledWith('session.setModel', {
      workspaceId,
      model: 'gpt-5',
      contextWindow: null,
    });
  });

  it('restores the custom model context window after the desktop restarts', async () => {
    const workspaceId = 'restart-custom-model';
    const invoke = vi.fn(async (cmd: string) => {
      if (cmd === 'session.info') return info;
      if (cmd === 'session.setModel') return undefined;
      throw new Error(`unexpected ${cmd}`);
    });
    __setApiOverride({ invoke, subscribe: () => () => {} } as unknown as MoxxyApi);

    const first = render(<Probe workspaceId={workspaceId} disabled={false} />);
    fireEvent.click(await screen.findByRole('button', { name: 'pick custom' }));
    await waitFor(() => expect(chatStore.getModelContextWindow(workspaceId)).toBe(200_000));
    first.unmount();

    chatStore.setModel(workspaceId, null);
    invoke.mockClear();
    render(<Probe workspaceId={workspaceId} disabled={false} />);

    await waitFor(() => expect(chatStore.getModelContextWindow(workspaceId)).toBe(200_000));
    expect(invoke).toHaveBeenCalledWith('session.setModel', {
      workspaceId,
      model: 'vendor/model-v2',
      contextWindow: 200_000,
    });
  });
});

describe("useAgentSession in a bot's chat (the bot owns the model)", () => {
  it("keeps the bot's model instead of restoring the app's own pick over it", async () => {
    const invoke = installInfoSequence([info]);
    setModelPreference('moxxy-channel-telegram', 'codex-agent', 'gpt-4', null);
    chatStore.setModel('moxxy-channel-telegram', 'gpt-5.6-luna', null);

    render(
      <Probe workspaceId="moxxy-channel-telegram" disabled={false} modelOwner={{ pick: async () => undefined }} />,
    );

    expect(await screen.findByText('codex-agent')).toBeInTheDocument();
    expect(screen.getByTestId('selected-model')).toHaveTextContent('gpt-5.6-luna');
    expect(invoke.mock.calls.map(([cmd]) => cmd)).not.toContain('session.setModel');
  });

  it("saves a model picked in the header as the bot's model", async () => {
    const invoke = installInfoSequence([
      { ...info, providers: [{ name: 'codex-agent', models: [{ id: 'gpt-5' }, { id: 'gpt-5-mini' }], starterModel: 'gpt-5-mini' }] },
    ]);
    const pick = vi.fn(async () => undefined);
    render(<Probe workspaceId="moxxy-channel-telegram" disabled={false} modelOwner={{ pick }} />);

    fireEvent.click(await screen.findByText('pick'));
    fireEvent.click(screen.getByText('pick provider'));

    await waitFor(() => expect(pick).toHaveBeenCalledTimes(2));
    expect(pick).toHaveBeenNthCalledWith(1, 'codex-agent', 'gpt-5');
    // A provider alone means the model a new conversation starts on — a bot's model always names one.
    expect(pick).toHaveBeenNthCalledWith(2, 'codex-agent', 'gpt-5-mini');
    expect(invoke.mock.calls.map(([cmd]) => cmd)).not.toContain('session.setProvider');
  });
});
