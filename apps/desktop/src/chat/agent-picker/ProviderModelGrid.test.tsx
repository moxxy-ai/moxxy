import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { __setApiOverride } from '@moxxy/client-core';
import type { MoxxyApi, ProviderEntry } from '@moxxy/desktop-ipc-contract';
import type { AgentCliReport } from '@moxxy/sdk';
import { SESSION_INFO_REFRESH_EVENT } from './types';
import { ProviderModelGrid } from './ProviderModelGrid';

afterEach(() => {
  vi.useRealTimers();
  __setApiOverride(null);
});

describe('ProviderModelGrid layout', () => {
  it('bounds long model lists by the viewport and scrolls inside the grid', () => {
    __setApiOverride({
      invoke: async () => [],
      subscribe: () => () => {},
    } as unknown as MoxxyApi);
    render(
      <ProviderModelGrid
        providers={[
          {
            name: 'openai',
            models: Array.from({ length: 20 }, (_, index) => ({
              id: `gpt-${index}`,
            })),
          },
        ]}
        activeProvider="openai"
        activeModel={null}
        onPick={() => {}}
      />,
    );

    const providers = screen.getByRole('listbox', { name: 'Providers' });
    const models = screen.getByRole('listbox', { name: 'Models' });
    const grid = providers.parentElement;

    expect(grid?.style.height).toBe('clamp(180px, 38dvh, 320px)');
    expect(models.style.minHeight).toBe('0px');
    expect(models.style.overflowY).toBe('auto');
    expect(models.style.maxHeight).toBe('');
  });

  it('automatically replaces the local seed catalog with exact live Ollama models', async () => {
    const invoke = vi.fn(async (command: string) => {
      if (command === 'settings.fetchProviderModels') {
        return [
          'gpt-oss:20b',
          'SpeakLeash/bielik-11b-v3.0-instruct:Q8_0',
          'glm-5:cloud',
        ];
      }
      throw new Error(`unexpected ${command}`);
    });
    __setApiOverride({ invoke, subscribe: () => () => {} } as unknown as MoxxyApi);
    const onPick = vi.fn();
    render(
      <ProviderModelGrid
        providers={[{
          name: 'local',
          supportsLiveModelDiscovery: true,
          models: [{ id: 'llama3.3' }, { id: 'qwen3' }],
        }]}
        activeProvider="local"
        activeModel={null}
        onPick={onPick}
      />,
    );

    expect(await screen.findByText('SpeakLeash/bielik-11b-v3.0-instruct:Q8_0')).toBeTruthy();
    expect(screen.getByText('gpt-oss:20b')).toBeTruthy();
    expect(screen.queryByText('llama3.3')).toBeNull();
    expect(screen.queryByText('qwen3')).toBeNull();
    expect(screen.queryByText('Default')).toBeNull();
    expect(screen.getByText('Cloud via Ollama')).toBeTruthy();
    expect(invoke).toHaveBeenCalledWith('settings.fetchProviderModels', { provider: 'local' });
    fireEvent.click(screen.getByText('SpeakLeash/bielik-11b-v3.0-instruct:Q8_0'));
    expect(onPick).toHaveBeenCalledWith(
      'local',
      'SpeakLeash/bielik-11b-v3.0-instruct:Q8_0',
    );
  });

  it('keeps the last successful model list when refresh temporarily fails', async () => {
    let calls = 0;
    const invoke = vi.fn(async (command: string) => {
      if (command !== 'settings.fetchProviderModels') throw new Error(`unexpected ${command}`);
      calls += 1;
      if (calls === 1) return ['SpeakLeash/bielik-11b-v3.0-instruct:Q8_0'];
      throw new Error('Ollama is not reachable at http://localhost:11434');
    });
    __setApiOverride({ invoke, subscribe: () => () => {} } as unknown as MoxxyApi);
    render(
      <ProviderModelGrid
        providers={[{
          name: 'local',
          supportsLiveModelDiscovery: true,
          models: [{ id: 'llama3.3' }],
        }]}
        activeProvider="local"
        activeModel={null}
        onPick={() => {}}
      />,
    );

    expect(await screen.findByText('SpeakLeash/bielik-11b-v3.0-instruct:Q8_0')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh models' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/not reachable/i);
    expect(screen.getByText('SpeakLeash/bielik-11b-v3.0-instruct:Q8_0')).toBeTruthy();
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(2));
  });

  it('shows loading and an honest empty state', async () => {
    let finish: ((models: string[]) => void) | undefined;
    __setApiOverride({
      invoke: () => new Promise<string[]>((resolve) => {
        finish = resolve;
      }),
      subscribe: () => () => {},
    } as unknown as MoxxyApi);
    render(
      <ProviderModelGrid
        providers={[{ name: 'local', supportsLiveModelDiscovery: true, models: [] }]}
        activeProvider="local"
        activeModel={null}
        onPick={() => {}}
      />,
    );

    expect(await screen.findByText('Loading models…')).toBeTruthy();
    finish?.([]);
    expect(await screen.findByText(/no models are currently available/i)).toBeTruthy();
  });

  it('can retry after the first Ollama request fails', async () => {
    let calls = 0;
    __setApiOverride({
      invoke: async () => {
        calls += 1;
        if (calls === 1) throw new Error('Ollama is not reachable');
        return ['gpt-oss:20b'];
      },
      subscribe: () => () => {},
    } as unknown as MoxxyApi);
    render(
      <ProviderModelGrid
        providers={[{ name: 'local', supportsLiveModelDiscovery: true, models: [] }]}
        activeProvider="local"
        activeModel={null}
        onPick={() => {}}
      />,
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(/not reachable/i);
    fireEvent.click(screen.getByRole('button', { name: 'Refresh models' }));
    expect(await screen.findByText('gpt-oss:20b')).toBeTruthy();
  });

  it('selects a custom model with the 200k context fallback when the user does not know its limit', async () => {
    __setApiOverride({ invoke: async () => [], subscribe: () => () => {} } as unknown as MoxxyApi);
    const onPick = vi.fn();
    render(
      <ProviderModelGrid
        providers={[{ name: 'openai', models: [{ id: 'gpt-6-luna' }] }]}
        activeProvider="openai"
        activeModel={null}
        onPick={onPick}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Custom model…' }));
    fireEvent.change(screen.getByLabelText('Custom model ID'), {
      target: { value: 'vendor/model-v2' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Use custom model' }));

    expect(onPick).toHaveBeenCalledWith('openai', 'vendor/model-v2', 200_000);
  });

  it('uses the context window typed by a user who knows the custom model limit', () => {
    __setApiOverride({ invoke: async () => [], subscribe: () => () => {} } as unknown as MoxxyApi);
    const onPick = vi.fn();
    render(
      <ProviderModelGrid
        providers={[{ name: 'openai', models: [{ id: 'gpt-6-luna' }] }]}
        activeProvider="openai"
        activeModel={null}
        onPick={onPick}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Custom model…' }));
    fireEvent.change(screen.getByLabelText('Custom model ID'), {
      target: { value: 'vendor/model-v2' },
    });
    fireEvent.click(screen.getByLabelText('I know the context window'));
    fireEvent.change(screen.getByLabelText('Context window (tokens)'), {
      target: { value: '64000' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Use custom model' }));

    expect(onPick).toHaveBeenCalledWith('openai', 'vendor/model-v2', 64_000);
  });
});

describe('ProviderModelGrid providers', () => {
  const entry = (over: Partial<ProviderEntry> & { name: string }): ProviderEntry => ({
    ready: true,
    enabled: true,
    active: false,
    authKind: 'api-key',
    kind: 'builtin',
    keyName: `${over.name.toUpperCase()}_API_KEY`,
    ...over,
  });
  const signedIn: AgentCliReport = {
    state: 'current',
    command: 'opencode',
    installed: '1.19.3',
    latest: '1.19.3',
    minimum: '1.0.0',
    checkedAt: 1,
    signedIn: true,
  };
  const catalog = [
    { name: 'opencode', agentName: 'OpenCode', models: [{ id: 'opencode/big-pickle' }] },
    { name: 'claude-code', agentName: 'Claude', models: [{ id: 'claude-opus-5-5' }] },
    { name: 'codex-agent', agentName: 'Codex', models: [{ id: 'gpt-6-sol' }] },
    { name: 'anthropic', models: [{ id: 'claude-opus-5-5' }] },
    { name: 'openai', models: [{ id: 'gpt-6-luna' }] },
    { name: 'local', models: [{ id: 'llama3.3' }] },
    { name: 'xai', models: [{ id: 'grok-5' }] },
  ];
  const settings = [
    entry({ name: 'opencode', agentName: 'OpenCode', authKind: 'oauth', active: true, agentCli: signedIn }),
    entry({ name: 'claude-code', agentName: 'Claude', authKind: 'oauth', agentCli: { ...signedIn, command: 'claude' } }),
    entry({ name: 'codex-agent', agentName: 'Codex', authKind: 'oauth', agentCli: { ...signedIn, command: 'codex', signedIn: false } }),
    entry({ name: 'anthropic', ready: false }),
    entry({ name: 'openai', authKind: 'oauth' }),
    entry({ name: 'local', connected: false }),
    entry({ name: 'xai', ready: false }),
  ];

  function renderGrid(invoke: (command: string, args?: unknown) => Promise<unknown>) {
    __setApiOverride({ invoke, subscribe: () => () => {} } as unknown as MoxxyApi);
    render(
      <ProviderModelGrid
        workspaceId="ws-1"
        providers={catalog}
        activeProvider="opencode"
        activeModel={null}
        onPick={() => {}}
      />,
    );
  }

  it('lists only the providers connected in Settings, coding agents apart from model providers', async () => {
    const invoke = vi.fn(async (command: string) => {
      if (command === 'settings.providers') return settings;
      return [];
    });
    renderGrid(invoke);

    const agents = await screen.findByRole('group', { name: 'SDK · OAuth login' });
    const models = screen.getByRole('group', { name: 'API · API key login' });
    // Each heading is only the kind's name: no line explaining it.
    expect(within(agents).getByRole('presentation').textContent).toBe('SDK · OAuth login');
    expect(within(models).getByRole('presentation').textContent).toBe('API · API key login');
    expect(within(agents).getAllByRole('option').map((o) => o.textContent)).toEqual(['opencode', 'claude-code']);
    expect(within(models).getAllByRole('option').map((o) => o.textContent)).toEqual(['openai']);
    expect(screen.queryByRole('option', { name: 'anthropic' })).toBeNull();
    expect(screen.queryByRole('option', { name: 'local' })).toBeNull();
    expect(invoke).toHaveBeenCalledWith('settings.providers', { workspaceId: 'ws-1' });
  });

  it('adds an agent that finishes signing in while the picker is open', async () => {
    let connected = settings;
    renderGrid(async () => connected);
    await screen.findByRole('option', { name: 'claude-code' });
    expect(screen.queryByRole('option', { name: 'codex-agent' })).toBeNull();

    connected = settings.map((p) => p.name === 'codex-agent' ? { ...p, agentCli: signedIn } : p);
    window.dispatchEvent(new CustomEvent(SESSION_INFO_REFRESH_EVENT));
    expect(await screen.findByRole('option', { name: 'codex-agent' })).toBeTruthy();
  });

  it('shows only the running provider until Settings answers', () => {
    renderGrid(() => new Promise(() => {}));

    expect(screen.getAllByRole('option', { name: /./ }).filter((o) => o.closest('[aria-label="Providers"]')).map((o) => o.textContent)).toEqual(['opencode']);
  });

  it('keeps every provider when Settings cannot answer, rather than none', async () => {
    renderGrid(async (command) => {
      if (command === 'settings.providers') throw new Error('runner not attached');
      return [];
    });

    const models = await screen.findByRole('group', { name: 'API · API key login' });
    expect(within(models).getAllByRole('option')).toHaveLength(4);
  });

  /** Claude has answered nothing yet: no sign-in, no look at its CLI. */
  const claudeSilent = settings.map((p) => (p.name === 'claude-code' ? { ...p, ready: false, agentCli: undefined } : p));

  it('keeps the place of an agent that has not answered yet, with a loader, and does not offer it', async () => {
    renderGrid(async (command) => (command === 'settings.providers' ? claudeSilent : []));

    const agents = await screen.findByRole('group', { name: 'SDK · OAuth login' });
    const claude = await within(agents).findByRole('option', { name: /claude-code/ });
    expect(within(agents).getAllByRole('option').map((o) => o.textContent)).toEqual(['opencode', 'claude-code']);
    expect(claude).toBeDisabled();
    expect(claude).toHaveAttribute('title', 'Checking whether claude-code is signed in…');
    expect(within(claude).getByRole('img', { name: 'Checking' })).toBeInTheDocument();
    // The ones that answered look as always, and no loader stands where nobody waits.
    expect(screen.getAllByRole('img', { name: 'Checking' })).toHaveLength(1);
    expect(screen.getByRole('option', { name: 'openai' })).toBeEnabled();

    fireEvent.click(claude);
    expect(screen.getByText('Models · opencode')).toBeInTheDocument();
  });

  it('turns that row into one to pick when the agent answers, or takes it away when it is signed out', async () => {
    let answer = claudeSilent;
    renderGrid(async (command) => (command === 'settings.providers' ? answer : []));
    await screen.findByRole('img', { name: 'Checking' });

    answer = settings;
    act(() => void window.dispatchEvent(new CustomEvent(SESSION_INFO_REFRESH_EVENT)));
    await waitFor(() => expect(screen.getByRole('option', { name: 'claude-code' })).toBeEnabled());
    expect(screen.queryByRole('img', { name: 'Checking' })).toBeNull();

    answer = settings.map((p) =>
      p.name === 'claude-code' ? { ...p, ready: false, agentCli: { ...signedIn, command: 'claude', signedIn: false } } : p,
    );
    act(() => void window.dispatchEvent(new CustomEvent(SESSION_INFO_REFRESH_EVENT)));
    await waitFor(() => expect(screen.queryByRole('option', { name: /claude-code/ })).toBeNull());
  });

  it('stops the loader after 30 seconds and says there is no answer, on one line', async () => {
    vi.useFakeTimers();
    renderGrid(async (command) => (command === 'settings.providers' ? claudeSilent : []));
    await act(() => vi.advanceTimersByTimeAsync(0));
    await act(() => vi.advanceTimersByTimeAsync(29_000));
    expect(screen.getByRole('img', { name: 'Checking' })).toBeInTheDocument();

    await act(() => vi.advanceTimersByTimeAsync(1_500));

    expect(screen.queryByRole('img', { name: 'Checking' })).toBeNull();
    const claude = screen.getByRole('option', { name: /claude-code/ });
    expect(claude).toHaveTextContent('claude-codeno answer');
    expect(claude).toHaveAttribute('title', expect.stringContaining('has not said yet whether it is signed in'));
    expect(screen.getByText('claude-code').style.whiteSpace).toBe('nowrap');
    expect(claude).toBeDisabled();
  });

  it('says the providers are being checked until Settings answers', async () => {
    let answer: (value: unknown) => void = () => {};
    renderGrid((command) => (command === 'settings.providers' ? new Promise((resolve) => (answer = resolve)) : Promise.resolve([])));
    expect(screen.getByRole('listbox', { name: 'Providers' })).toHaveTextContent('Checking providers…');

    await act(async () => answer(settings));

    expect(screen.getByRole('listbox', { name: 'Providers' })).not.toHaveTextContent('Checking providers…');
    expect(screen.getByRole('option', { name: 'claude-code' })).toBeInTheDocument();
  });
});
