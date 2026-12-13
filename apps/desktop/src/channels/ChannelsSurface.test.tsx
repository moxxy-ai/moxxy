import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChatStoreBridge, ConnectionBridge, connectionStore, __setApiOverride } from '@moxxy/client-core';
import type { ChannelEntry, ChannelRunMode, ChannelRuntimeStatus } from '@moxxy/desktop-ipc-contract';
import type { MoxxyEvent } from '@moxxy/sdk';
import { WindowWorkbench } from '../shell/WindowWorkbench';
import { useWorkbench } from '../shell/useWorkbench';
import { ChannelsIndex, ChannelsSurface } from './ChannelsSurface';

import { withTranscriptLayout } from '../chat/transcript-test-layout';

withTranscriptLayout();

afterEach(() => {
  cleanup();
  connectionStore.setActive(null);
  __setApiOverride(null);
});

const CHAT_ID = 'moxxy-channel-discord';

const discord = (status: Partial<ChannelRuntimeStatus> = {}): ChannelEntry => ({
  descriptor: {
    id: 'discord',
    name: 'Discord',
    description: '',
    configFields: [],
    hasWebhookUrl: false,
    supportsModel: true,
    supportsBackground: true,
  },
  status: { id: 'discord', configured: true, running: true, runMode: 'manual', ...status },
});

const said = (seq: number, type: 'user_prompt' | 'assistant_message', text: string): MoxxyEvent =>
  ({
    id: `e${seq}`,
    seq,
    ts: seq,
    sessionId: CHAT_ID,
    turnId: 't1',
    source: type === 'user_prompt' ? 'user' : 'assistant',
    type,
    ...(type === 'user_prompt' ? { text } : { content: text, stopReason: 'end_turn' }),
  }) as MoxxyEvent;

// Fake IPC transport — the renderer ↔ main boundary — over a host whose
// Discord bot runner is attached and holds a short conversation.
function installHost(entry: ChannelEntry = discord(), connected = true) {
  let runMode: ChannelRunMode = entry.status.runMode ?? 'manual';
  const invoke = vi.fn(async (cmd: string, args?: unknown) => {
    if (cmd === 'channels.list') return [{ ...entry, status: { ...entry.status, runMode } }];
    if (cmd === 'channels.setRunMode') {
      runMode = (args as { mode: ChannelRunMode }).mode;
      return { ...entry.status, runMode };
    }
    if (cmd === 'channels.openChat') return { workspaceId: CHAT_ID };
    if (cmd === 'channels.setModel') return { ...entry.status, runMode, model: (args as { model: string }).model };
    if (cmd === 'connection.activeWorkspace') return 'app';
    if (cmd === 'connection.snapshotAll') {
      if (!connected) return [{ workspaceId: CHAT_ID, phase: { phase: 'idle' }, cliPath: null, attempts: 0, log: [] }];
      return [{ workspaceId: CHAT_ID, phase: { phase: 'connected', socket: 's', sessionId: CHAT_ID, activeProvider: 'p', activeMode: null }, cliPath: null, attempts: 0, log: [] }];
    }
    if (cmd === 'chat.loadHistory') {
      return { events: [said(0, 'user_prompt', 'Cześć'), said(1, 'assistant_message', 'W czym mogę pomóc?')], prevCursor: null };
    }
    if (cmd === 'session.activeTurn') return { turnId: null };
    const app = (args as { workspaceId?: string } | undefined)?.workspaceId === 'app';
    if (cmd === 'settings.providers') {
      return [
        { name: 'p', enabled: true, ready: true },
        { name: 'openai', enabled: true, ready: true },
        { name: 'codex-agent', enabled: true, agentName: 'Codex',
          ...(app ? { agentCli: { state: 'current', signedIn: true } } : {}) },
      ];
    }
    if (cmd === 'session.info') {
      return {
        activeProvider: 'p',
        activeMode: 'default',
        providers: [
          { name: 'p', models: [{ id: 'm', contextWindow: 200_000 }] },
          { name: 'codex-agent', agentName: 'Codex', models: [{ id: app ? 'gpt-live' : 'fallback' }] },
          { name: 'openai', models: [{ id: 'gpt-api' }] },
        ],
        modes: ['default'],
        skills: [],
        tools: [],
      };
    }
    if (cmd === 'session.enqueueTurn') return { turnId: 't2' };
    if (cmd === 'browser.listTabs') return { tabs: [], activeTabId: null };
    // What the diff pane asks for when the work panel opens on it.
    if (cmd === 'git.isRepo') return false;
    if (cmd === 'workspace.listDir') return { cwd: '/tmp/bot', relPath: '.', entries: [] };
    return undefined;
  });
  const listeners = new Map<string, Set<(payload: unknown) => void>>();
  const subscribe = (channel: string, fn: (payload: unknown) => void) => {
    const set = listeners.get(channel) ?? new Set();
    set.add(fn);
    listeners.set(channel, set);
    return () => set.delete(fn);
  };
  __setApiOverride({ invoke, subscribe } as never);
  return Object.assign(invoke, {
    emit: (channel: string, payload: unknown) => {
      for (const fn of listeners.get(channel) ?? []) fn(payload);
    },
  });
}

function ChannelWindow() {
  const workspace = useWorkbench('workspace');
  return (
    <WindowWorkbench workspace={{ ...workspace, workspaceId: 'workspace', tab: null }}>
      <ChannelsSurface selected="discord" />
    </WindowWorkbench>
  );
}

function renderSurface() {
  return render(
    <>
      <ConnectionBridge />
      <ChatStoreBridge />
      <ChannelWindow />
    </>,
  );
}

describe('ChannelsSurface', () => {
  it('waits for the Telegram connection before announcing Live', async () => {
    const status = { id: 'telegram', configured: true, running: true };
    const host = installHost({
      descriptor: {
        ...discord().descriptor, id: 'telegram', name: 'Telegram',
        connect: { kind: 'qr', title: 'Connect Telegram', hint: 'Scan' },
      },
      status,
    });
    render(<ChannelsIndex selected="telegram" onSelect={() => {}} />);
    const row = await screen.findByTestId('channel-row-telegram');
    expect(row).toHaveTextContent('Connecting');
    expect(row.querySelector('[data-state="running"]')).toBeNull();
    act(() => host.emit('channels.status', { ...status, connected: false }));
    expect(row).toHaveTextContent('Pairing');
    act(() => host.emit('channels.status', { ...status, connected: true }));
    expect(row).toHaveTextContent('Live');
    act(() => host.emit('channels.status', { ...status, running: false }));
    expect(row).toHaveTextContent('Ready');
  });

  it('does not ask to start the bot while its chat is connecting', async () => {
    installHost(discord(), false);
    renderSurface();
    await screen.findByTestId('channel-toggle-discord');
    expect(await screen.findByText(/Connecting to Discord/)).toBeTruthy();
    expect(screen.queryByText(/bot is not running/)).toBeNull();
  });

  it('opens a configured channel as a live chat you can write in', async () => {
    const invoke = installHost();
    renderSurface();

    expect(await screen.findByText('Cześć')).toBeTruthy();
    expect(await screen.findByText('W czym mogę pomóc?')).toBeTruthy();
    expect(invoke).toHaveBeenCalledWith('channels.openChat', { channelId: 'discord' });

    const composer = await screen.findByTestId('composer-input');
    await waitFor(() => expect((composer as HTMLTextAreaElement).disabled).toBe(false));
    fireEvent.change(composer, { target: { value: 'hej z aplikacji' } });
    fireEvent.keyDown(composer, { key: 'Enter' });

    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('session.enqueueTurn', expect.objectContaining({ workspaceId: CHAT_ID, prompt: 'hej z aplikacji' })),
    );
  });

  it("shows the bot's model in the chat and saves a model picked there as the bot's model", async () => {
    const invoke = installHost();
    renderSurface();
    await screen.findByText('Cześć');

    // The host follows the bot's own model (its /model, or Setup) into this chat.
    act(() => invoke.emit('session.model.changed', { workspaceId: CHAT_ID, model: 'm' }));
    const agent = await screen.findByRole('button', { name: /model m/i });

    fireEvent.click(agent);
    // "Default" of a provider is the model a new conversation starts on (here its
    // only one) for a bot, which always names one.
    fireEvent.click(await screen.findByRole('option', { name: /Default/ }));

    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('channels.setModel', { channelId: 'discord', model: 'p::m' }),
    );
    expect(invoke).not.toHaveBeenCalledWith('session.setModel', expect.anything());
  });

  it('offers the same signed-in agents and API models in the chat and Setup, saving only the bot pick', async () => {
    const host = installHost();
    renderSurface();
    await screen.findByText('Cześć');
    const checkCatalog = async () => {
      fireEvent.click(await screen.findByRole('option', { name: 'openai' }));
      expect(await screen.findByRole('option', { name: 'gpt-api' })).toBeTruthy();
      fireEvent.click(await screen.findByRole('option', { name: 'codex-agent' }));
      return screen.findByRole('option', { name: 'gpt-live' });
    };

    fireEvent.click(await screen.findByTestId('instrument-telemetry'));
    fireEvent.click(await checkCatalog());
    await waitFor(() => expect(host).toHaveBeenCalledWith('channels.setModel', {
      channelId: 'discord', model: 'codex-agent::gpt-live',
    }));
    expect(host).not.toHaveBeenCalledWith('session.setProvider', expect.anything());
    fireEvent.click(screen.getByTestId('channel-setup-discord'));
    fireEvent.click(await screen.findByRole('button', { name: 'Change' }));
    expect(await checkCatalog()).toBeTruthy();
  });

  it('opens a channel that is not set up yet on its setup page', async () => {
    const invoke = installHost(discord({ configured: false, running: false }));
    renderSurface();

    expect(await screen.findByRole('radio', { name: /Manual/u })).toBeTruthy();
    expect(invoke).not.toHaveBeenCalledWith('channels.openChat', expect.anything());
  });

  it('keeps the run mode you pick selected', async () => {
    const invoke = installHost();
    renderSurface();

    await screen.findByTestId('composer-input');
    fireEvent.click(screen.getByRole('button', { name: /Setup/u }));
    fireEvent.click(await screen.findByRole('radio', { name: /With the app/u }));

    await waitFor(() => expect(invoke).toHaveBeenCalledWith('channels.setRunMode', { channelId: 'discord', mode: 'app' }));
    await waitFor(() => expect((screen.getByRole('radio', { name: /With the app/u }) as HTMLInputElement).checked).toBe(true));
    expect((screen.getByRole('radio', { name: /Manual/u }) as HTMLInputElement).checked).toBe(false);
  });

  it('shows the bot’s browser, terminal and files beside its chat', async () => {
    installHost();
    renderSurface();

    await screen.findByTestId('composer-input');

    // Closed until asked for: the chat's header holds the way in.
    expect(screen.queryByTestId('bench-tab-browser')).toBeNull();
    fireEvent.click(screen.getByTestId('work-panel-toggle'));

    expect(screen.getByTestId('bench-tab-browser')).toBeTruthy();
    expect(screen.getByTestId('bench-tab-terminal')).toBeTruthy();
  });

  it('opens the browser when the bot’s agent starts using it', async () => {
    const host = installHost();
    renderSurface();
    await screen.findByTestId('composer-input');

    act(() =>
      host.emit('runner.event', {
        workspaceId: CHAT_ID,
        event: {
          id: 'e9',
          seq: 9,
          ts: 9,
          sessionId: CHAT_ID,
          turnId: 't3',
          source: 'assistant',
          type: 'tool_call_requested',
          callId: 'c1',
          name: 'browser_session',
          input: { action: 'navigate', url: 'https://youtube.com' },
        },
      }),
    );

    expect((await screen.findByTestId('bench-tab-browser')).getAttribute('aria-selected')).toBe('true');
  });

  it('lets you stop the bot’s agent while it works on a Discord request', async () => {
    const host = installHost();
    renderSurface();
    await screen.findByTestId('composer-input');

    act(() => host.emit('runner.turn.started', { workspaceId: CHAT_ID, turnId: 'bot-turn', visibility: 'foreground' }));
    fireEvent.click(await screen.findByTestId('composer-abort'));

    await waitFor(() =>
      expect(host).toHaveBeenCalledWith('session.abortTurn', { workspaceId: CHAT_ID, turnId: 'bot-turn' }),
    );
    act(() => host.emit('runner.turn.complete', { workspaceId: CHAT_ID, turnId: 'bot-turn', error: null }));
    expect(await screen.findByTestId('composer-send')).toBeTruthy();
  });
});

