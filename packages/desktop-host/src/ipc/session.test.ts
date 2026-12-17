/**
 * session.* handler tests.
 *
 * Two suites live here:
 *
 *  1. General session.* IPC handlers (session.info / setModel / setAutoApprove /
 *     runTurn inline-attachment forwarding) — drivers / setActiveBus /
 *     registerSessionHandlers wiring.
 *
 *  2. The attachment provenance gate. Regression guard for the chat-image /
 *     browser-screenshot drop bug: a pasted, dropped, or browser-captured image
 *     is persisted to a temp file by `session.saveImageAttachment` (it lives
 *     under os.tmpdir(), NOT the workspace cwd, and the native picker never
 *     handed it out). `session.runTurn` then gates every attachment through
 *     `authorizeAttachments`, so unless saveImageAttachment REMEMBERS the temp
 *     path it just wrote, the image is silently dropped and the prompt reaches
 *     the model as text only — exactly the bug the user hit with a browser
 *     screenshot. These tests pin both halves: the saved path survives the gate,
 *     and an un-vouched path outside the cwd does not.
 */

import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import { EventEmitter, once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// session.ts pulls in electron (ipcMain registration; dialog / BrowserWindow —
// only pickAttachment uses them) and, via shared.ts, the in-process plugin bag
// (STT + vault). None is exercised here, so stub everything so the tests need no
// GUI / keychain. One combined mock that provides every electron member either
// suite touches.
vi.mock('electron', () => ({
  ipcMain: { handle: () => undefined },
  dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
  BrowserWindow: { getFocusedWindow: () => null, getAllWindows: () => [] },
}));
// Control the in-process (Codex) transcriber + vault the voice FALLBACK path
// uses. getInProcessPlugins() caches the bag on first access, so the fake bag's
// methods delegate to stable vi.fns each test configures — no cache reset needed.
const { codexTranscribe, vaultGet } = vi.hoisted(() => ({
  codexTranscribe: vi.fn(),
  vaultGet: vi.fn(),
}));
vi.mock('../in-process-plugins', () => ({
  buildInProcessPlugins: () => ({
    vault: { get: vaultGet },
    transcriber: { name: 'codex-agent', transcribe: codexTranscribe },
  }),
}));

import type { CommandBus } from '@moxxy/desktop-ipc-contract/bus';
import type { IpcCommandName, IpcEvents, SessionInfo } from '@moxxy/desktop-ipc-contract';
import { drivers, publishDriver, setActiveBus, unpublishDriver } from './shared';
import { registerSessionHandlers } from './session';
import { configureAnalytics } from '../telemetry/analytics';
import { updatePrivacy } from '../telemetry/privacy';
import type { RunnerPool } from '../runner-pool';
import type { RunnerSupervisor } from '../runner-supervisor';
import type { SessionDriver } from '../session-driver';
import { desktopEventBus } from '../event-bus';
import { __resetPickedAttachments } from '../attachment-authz';
import { assertDefined } from '@moxxy/sdk';
import { removeDir } from '@moxxy/vitest-preset/fs';
import { GEMINI_TTS_READ_ALOUD_PART_CHARS } from '@moxxy/plugin-tts-gemini';
import { createSpeechCache } from '../speech-cache';

type Handler = (...args: unknown[]) => Promise<unknown>;

function fakeBus(): { bus: CommandBus; handlers: Map<string, Handler> } {
  const handlers = new Map<string, Handler>();
  const bus = {
    handle: (channel: IpcCommandName, fn: Handler) => {
      handlers.set(channel, fn);
    },
  } as unknown as CommandBus;
  return { bus, handlers };
}

function sessionInfo(sessionId: string): SessionInfo {
  return {
    sessionId,
    cwd: '/tmp/moxxy-test',
    activeProvider: 'codex-agent',
    providers: [{ name: 'codex-agent', models: [{ id: 'gpt-5' }] }],
    activeMode: 'default',
    activeModeBadge: null,
    modes: ['default'],
    tools: [],
    skills: [],
    commands: [],
    readyProviders: ['codex-agent'],
    hasTranscriber: false,
    activeTranscriber: null,
    hasSynthesizer: false,
    activeSynthesizer: null,
  };
}

describe('session.info handler', () => {
  it('waits for a cold-started supervisor to expose its remote session', async () => {
    const poolEmitter = new EventEmitter();
    let supervisor: { remote: () => { getInfo: () => SessionInfo } | null } | null = null;
    const pool = Object.assign(poolEmitter, {
      activeWorkspaceId: () => 'fresh-session',
      get: (id: string) => (id === 'fresh-session' ? supervisor : null),
    }) as unknown as RunnerPool;
    const { bus, handlers } = fakeBus();
    setActiveBus(bus);
    registerSessionHandlers(pool);

    const infoHandler = handlers.get('session.info');
    assertDefined(infoHandler, 'session.info handler');
    const result = infoHandler({ workspaceId: 'fresh-session' });
    await Promise.resolve();
    supervisor = { remote: () => ({ getInfo: () => sessionInfo('fresh-session') }) };
    poolEmitter.emit('change', 'fresh-session');

    await expect(result).resolves.toMatchObject({
      sessionId: 'fresh-session',
      activeProvider: 'codex-agent',
      activeMode: 'default',
    });
  });
});

describe('session.setModel handler', () => {
  it('broadcasts the shared per-session model choice to every surface', async () => {
    const events: Array<{ channel: keyof IpcEvents; payload: unknown }> = [];
    const off = desktopEventBus.addSink({
      broadcast: (channel, payload) => events.push({ channel, payload }),
    });
    const pool = {
      activeWorkspaceId: () => 'ws-model',
      get: (id: string) => (id === 'ws-model' ? ({ remote: () => null } as RunnerSupervisor) : null),
    } as unknown as RunnerPool;
    const { bus, handlers } = fakeBus();
    setActiveBus(bus);
    registerSessionHandlers(pool);

    const setModelHandler = handlers.get('session.setModel');
    assertDefined(setModelHandler, 'session.setModel handler');
    await setModelHandler({ workspaceId: 'ws-model', model: 'gpt-5.4', contextWindow: 200_000 });

    expect(events).toContainEqual({
      channel: 'session.model.changed',
      payload: { workspaceId: 'ws-model', model: 'gpt-5.4', contextWindow: 200_000 },
    });
    off();
  });
});

describe('session.setProvider handler', () => {
  it('awaits runner activation and surfaces the exact activation failure', async () => {
    const failure = new Error('Provider not registered: codex-agent');
    const setActiveProvider = vi.fn().mockRejectedValue(failure);
    const supervisor = {
      remote: () => ({ setActiveProvider }),
      refreshConnectedInfo: vi.fn(),
    } as unknown as RunnerSupervisor;
    const pool = {
      activeWorkspaceId: () => 'ws-provider',
      get: (id: string) => (id === 'ws-provider' ? supervisor : null),
    } as unknown as RunnerPool;
    const { bus, handlers } = fakeBus();
    setActiveBus(bus);
    registerSessionHandlers(pool);

    const setProviderHandler = handlers.get('session.setProvider');
    assertDefined(setProviderHandler, 'session.setProvider handler');

    await expect(
      setProviderHandler({ workspaceId: 'ws-provider', provider: 'codex-agent' }),
    ).rejects.toBe(failure);
    expect(setActiveProvider).toHaveBeenCalledWith('codex-agent');
    expect(supervisor.refreshConnectedInfo).not.toHaveBeenCalled();
  });
});

describe('session.answerQuestion handler', () => {
  it('answers through the driver of the named workspace', async () => {
    const answerQuestion = vi.fn(async () => undefined);
    drivers.set('ws-q', { answerQuestion } as unknown as SessionDriver);
    const pool = { activeWorkspaceId: () => 'ws-other', get: () => null } as unknown as RunnerPool;
    const { bus, handlers } = fakeBus();
    setActiveBus(bus);
    registerSessionHandlers(pool);

    try {
      const handler = handlers.get('session.answerQuestion');
      assertDefined(handler, 'session.answerQuestion handler');
      await handler({ workspaceId: 'ws-q', questionId: 'q-1', answers: { q1: { selected: ['o1'] } } });

      expect(answerQuestion).toHaveBeenCalledWith('q-1', { q1: { selected: ['o1'] } });
    } finally {
      drivers.delete('ws-q');
    }
  });
});

describe('session.stopBackgroundWork handler', () => {
  it('stops the work through the driver of the named workspace', async () => {
    const stopBackgroundWork = vi.fn(async () => true);
    drivers.set('ws-w', { stopBackgroundWork } as unknown as SessionDriver);
    const pool = { activeWorkspaceId: () => 'ws-other', get: () => null } as unknown as RunnerPool;
    const { bus, handlers } = fakeBus();
    setActiveBus(bus);
    registerSessionHandlers(pool);

    try {
      const handler = handlers.get('session.stopBackgroundWork');
      assertDefined(handler, 'session.stopBackgroundWork handler');
      await expect(handler({ workspaceId: 'ws-w', workId: 'b1' })).resolves.toBe(true);

      expect(stopBackgroundWork).toHaveBeenCalledWith('b1');
    } finally {
      drivers.delete('ws-w');
    }
  });
});

describe('session.setAutoApprove handler', () => {
  it('updates the driver and broadcasts the shared auto-approve state to every surface', async () => {
    const events: Array<{ channel: keyof IpcEvents; payload: unknown }> = [];
    const off = desktopEventBus.addSink({
      broadcast: (channel, payload) => events.push({ channel, payload }),
    });
    const setAutoApprove = vi.fn();
    drivers.set('ws-auto', { setAutoApprove } as unknown as SessionDriver);
    const pool = {
      activeWorkspaceId: () => 'ws-auto',
      get: () => null,
    } as unknown as RunnerPool;
    const { bus, handlers } = fakeBus();
    setActiveBus(bus);
    registerSessionHandlers(pool);

    try {
      const setAutoApproveHandler = handlers.get('session.setAutoApprove');
      assertDefined(setAutoApproveHandler, 'session.setAutoApprove handler');
      await setAutoApproveHandler({
        workspaceId: 'ws-auto',
        enabled: true,
      });

      expect(setAutoApprove).toHaveBeenCalledWith(true);
      expect(events).toContainEqual({
        channel: 'session.autoApprove.changed',
        payload: { workspaceId: 'ws-auto', enabled: true },
      });
    } finally {
      drivers.delete('ws-auto');
      off();
    }
  });
});

describe('session.runTurn handler', () => {
  it('forwards remote inline attachments to the session driver', async () => {
    const inlineAttachments = [
      {
        kind: 'image' as const,
        content: 'AQID',
        mediaType: 'image/png',
        name: 'phone-screen.png',
      },
    ];
    const runTurn = vi.fn().mockResolvedValue({ turnId: 'turn-inline' });
    drivers.set('ws-inline', { runTurn } as unknown as SessionDriver);
    const pool = {
      activeWorkspaceId: () => 'ws-inline',
      get: (id: string) =>
        id === 'ws-inline'
          ? ({
              getCwd: () => '/tmp/moxxy-test',
              remote: () => null,
            } as unknown as RunnerSupervisor)
          : null,
    } as unknown as RunnerPool;
    const { bus, handlers } = fakeBus();
    setActiveBus(bus);
    registerSessionHandlers(pool);

    try {
      const runTurnHandler = handlers.get('session.runTurn');
      assertDefined(runTurnHandler, 'session.runTurn handler');
      await runTurnHandler({
        workspaceId: 'ws-inline',
        prompt: 'Przeanalizuj obraz',
        inlineAttachments,
      });

      expect(runTurn).toHaveBeenCalledWith(
        'Przeanalizuj obraz',
        undefined,
        undefined,
        inlineAttachments,
        undefined,
      );
    } finally {
      drivers.delete('ws-inline');
    }
  });

  it("sends a message written in a bot's chat with the bot's model, whatever the app last picked", async () => {
    const runTurn = vi.fn().mockResolvedValue({ turnId: 'turn-bot' });
    drivers.set('moxxy-channel-telegram', { runTurn } as unknown as SessionDriver);
    const pool = {
      activeWorkspaceId: () => 'moxxy-channel-telegram',
      get: (id: string) => id === 'moxxy-channel-telegram'
        ? ({ getCwd: () => '/tmp/moxxy-test', remote: () => null } as unknown as RunnerSupervisor)
        : null,
    } as unknown as RunnerPool;
    const { bus, handlers } = fakeBus();
    setActiveBus(bus);
    registerSessionHandlers(pool, {
      channelModels: {
        vault: () => ({ get: async (key: string) => (key === 'telegram_model' ? 'codex-agent::gpt-5.6-luna' : null) }),
        activateProvider: async () => undefined,
      },
    });

    try {
      const runTurnHandler = handlers.get('session.runTurn');
      assertDefined(runTurnHandler, 'session.runTurn handler');
      await runTurnHandler({ workspaceId: 'moxxy-channel-telegram', prompt: 'hi', model: 'gpt-5.5' });

      expect(runTurn).toHaveBeenCalledWith('hi', 'gpt-5.6-luna', undefined, undefined, undefined);
    } finally {
      drivers.delete('moxxy-channel-telegram');
    }
  });

  it('forwards the selected custom model context window to the runner driver', async () => {
    const runTurn = vi.fn().mockResolvedValue({ turnId: 'turn-custom-context' });
    drivers.set('ws-custom-context', { runTurn } as unknown as SessionDriver);
    const pool = {
      activeWorkspaceId: () => 'ws-custom-context',
      get: (id: string) => id === 'ws-custom-context'
        ? ({ getCwd: () => '/tmp/moxxy-test', remote: () => null } as unknown as RunnerSupervisor)
        : null,
    } as unknown as RunnerPool;
    const { bus, handlers } = fakeBus();
    setActiveBus(bus);
    registerSessionHandlers(pool);

    try {
      const setModelHandler = handlers.get('session.setModel');
      const runTurnHandler = handlers.get('session.runTurn');
      assertDefined(setModelHandler, 'session.setModel handler');
      assertDefined(runTurnHandler, 'session.runTurn handler');
      await setModelHandler({
        workspaceId: 'ws-custom-context',
        model: 'vendor/model-v2',
        contextWindow: 200_000,
      });
      await runTurnHandler({
        workspaceId: 'ws-custom-context',
        prompt: 'hello',
        model: 'vendor/model-v2',
      });

      expect(runTurn).toHaveBeenCalledWith(
        'hello', 'vendor/model-v2', undefined, undefined, undefined, 200_000,
      );
    } finally {
      drivers.delete('ws-custom-context');
    }
  });

  it('uses the configured local model only when the live server advertises it', async () => {
    const model = 'SpeakLeash/bielik-11b-v3.0-instruct:Q8_0';
    const server = createServer((_request, response) => {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ data: [{ id: model }] }));
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address() as AddressInfo;
    const home = await mkdtemp(path.join(os.tmpdir(), 'moxxy-local-turn-'));
    const previousHome = process.env.MOXXY_HOME;
    const previousBaseURL = process.env.LOCAL_MODEL_BASE_URL;
    process.env.MOXXY_HOME = home;
    process.env.LOCAL_MODEL_BASE_URL = `http://127.0.0.1:${address.port}/v1`;
    await writeFile(
      path.join(home, 'config.yaml'),
      `plugins:\n  provider:\n    items:\n      local:\n        model: ${model}\n`,
    );

    const runTurn = vi.fn().mockResolvedValue({ turnId: 'turn-local' });
    drivers.set('ws-local', { runTurn } as unknown as SessionDriver);
    const remote = { getInfo: () => ({ ...sessionInfo('ws-local'), activeProvider: 'local' }) };
    const pool = {
      activeWorkspaceId: () => 'ws-local',
      get: () => ({ getCwd: () => home, remote: () => remote }),
    } as unknown as RunnerPool;
    const { bus, handlers } = fakeBus();
    setActiveBus(bus);
    registerSessionHandlers(pool);

    try {
      const runTurnHandler = handlers.get('session.runTurn');
      assertDefined(runTurnHandler, 'session.runTurn handler');
      await runTurnHandler({ workspaceId: 'ws-local', prompt: 'Cześć' });
      expect(runTurn).toHaveBeenCalledWith('Cześć', model, undefined, undefined, undefined);
    } finally {
      drivers.delete('ws-local');
      if (previousHome === undefined) delete process.env.MOXXY_HOME;
      else process.env.MOXXY_HOME = previousHome;
      if (previousBaseURL === undefined) delete process.env.LOCAL_MODEL_BASE_URL;
      else process.env.LOCAL_MODEL_BASE_URL = previousBaseURL;
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
      });
      await removeDir(home);
    }
  });
});

describe('session.activeTurn handler', () => {
  it('reports only the foreground turn owned by the targeted live driver', async () => {
    const activeForegroundTurnId = vi.fn().mockReturnValue('turn-live');
    drivers.set('ws-live', { activeForegroundTurnId } as unknown as SessionDriver);
    const pool = {
      activeWorkspaceId: () => 'ws-live',
      get: () => null,
    } as unknown as RunnerPool;
    const { bus, handlers } = fakeBus();
    setActiveBus(bus);
    registerSessionHandlers(pool);

    try {
      const activeTurnHandler = handlers.get('session.activeTurn');
      assertDefined(activeTurnHandler, 'session.activeTurn handler');
      await expect(activeTurnHandler({ workspaceId: 'ws-live' })).resolves.toEqual({
        turnId: 'turn-live',
      });
    } finally {
      drivers.delete('ws-live');
    }
  });

  it('returns idle when a restarted workspace has no live driver turn', async () => {
    const pool = {
      activeWorkspaceId: () => 'ws-idle',
      get: () => null,
    } as unknown as RunnerPool;
    const { bus, handlers } = fakeBus();
    setActiveBus(bus);
    registerSessionHandlers(pool);

    const activeTurnHandler = handlers.get('session.activeTurn');
    assertDefined(activeTurnHandler, 'session.activeTurn handler');
    await expect(activeTurnHandler({ workspaceId: 'ws-idle' })).resolves.toEqual({
      turnId: null,
    });
  });
});

describe('session.transcribe / hasTranscriber fallback chain', () => {
  const WS = 'ws-voice';
  const AUDIO = 'AAAA'; // valid 3-byte base64
  const MIME = 'audio/x-moxxy-pcm16-24khz'; // the desktop mic capture tag

  // A pool whose single workspace's supervisor exposes the given fake remote
  // (or null to model "not connected to a runner").
  function makePool(remote: unknown): RunnerPool {
    return {
      activeWorkspaceId: () => WS,
      get: (id: string) =>
        id === WS ? ({ remote: () => remote } as unknown as RunnerSupervisor) : null,
    } as unknown as RunnerPool;
  }

  function register(pool: RunnerPool): Map<string, Handler> {
    const { bus, handlers } = fakeBus();
    setActiveBus(bus);
    registerSessionHandlers(pool);
    return handlers;
  }

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('routes transcribe to the runner active transcriber (offline local STT), not Codex', async () => {
    const runnerTranscribe = vi.fn(async () => ({ text: 'hello from the runner' }));
    const remote = {
      getInfo: () => ({ ...sessionInfo(WS), activeTranscriber: 'stt-local' }),
      transcribers: { tryGetActive: () => ({ name: 'stt-local', transcribe: runnerTranscribe }) },
    };
    const handlers = register(makePool(remote));

    const transcribeHandler = handlers.get('session.transcribe');
    assertDefined(transcribeHandler, 'session.transcribe handler');
    await expect(
      transcribeHandler({ workspaceId: WS, audioBase64: AUDIO, mimeType: MIME }),
    ).resolves.toBe('hello from the runner');
    expect(runnerTranscribe).toHaveBeenCalledTimes(1);
    // The mic's mimeType flows through to the runner transcriber unchanged.
    const firstCall = runnerTranscribe.mock.calls[0];
    assertDefined(firstCall, 'runner transcribe first call');
    expect(firstCall[1]).toEqual({ mimeType: MIME });
    expect(codexTranscribe).not.toHaveBeenCalled();
  });

  it('falls back to the in-process Codex transcriber when the runner has none active', async () => {
    codexTranscribe.mockResolvedValue({ text: 'from codex' });
    const remote = {
      getInfo: () => sessionInfo(WS), // activeTranscriber: null
      transcribers: { tryGetActive: () => null },
    };
    const handlers = register(makePool(remote));

    const transcribeHandler = handlers.get('session.transcribe');
    assertDefined(transcribeHandler, 'session.transcribe handler');
    await expect(
      transcribeHandler({ workspaceId: WS, audioBase64: AUDIO, mimeType: MIME }),
    ).resolves.toBe('from codex');
    expect(codexTranscribe).toHaveBeenCalledTimes(1);
    const firstCall = codexTranscribe.mock.calls[0];
    assertDefined(firstCall, 'codex transcribe first call');
    expect(firstCall[1]).toEqual({ mimeType: MIME });
  });

  it('falls back to Codex when not connected to a runner at all', async () => {
    codexTranscribe.mockResolvedValue({ text: 'from codex, no runner' });
    const handlers = register(makePool(null)); // supervisor.remote() → null

    const transcribeHandler = handlers.get('session.transcribe');
    assertDefined(transcribeHandler, 'session.transcribe handler');
    await expect(
      transcribeHandler({ workspaceId: WS, audioBase64: AUDIO }),
    ).resolves.toBe('from codex, no runner');
    expect(codexTranscribe).toHaveBeenCalledTimes(1);
  });

  it('surfaces an error from a present-but-failing runner transcriber (no silent Codex fallback)', async () => {
    const runnerTranscribe = vi.fn(async () => {
      throw new Error('whisper model missing');
    });
    const remote = {
      getInfo: () => ({ ...sessionInfo(WS), activeTranscriber: 'stt-local' }),
      transcribers: { tryGetActive: () => ({ name: 'stt-local', transcribe: runnerTranscribe }) },
    };
    const handlers = register(makePool(remote));

    const transcribeHandler = handlers.get('session.transcribe');
    assertDefined(transcribeHandler, 'session.transcribe handler');
    await expect(
      transcribeHandler({ workspaceId: WS, audioBase64: AUDIO }),
    ).rejects.toThrow('whisper model missing');
    // A broken local model must NOT quietly fall through to the cloud path.
    expect(codexTranscribe).not.toHaveBeenCalled();
  });

  describe('as feature usage', () => {
    let home: string;
    let originalHome: string | undefined;

    beforeEach(async () => {
      home = await mkdtemp(path.join(os.tmpdir(), 'transcribe-analytics-'));
      originalHome = process.env.MOXXY_HOME;
      process.env.MOXXY_HOME = home;
      configureAnalytics({ endpoint: 'http://127.0.0.1:9/v1/events', appVersion: '0.54.1', platform: 'darwin', arch: 'arm64', autoFlush: false });
      await updatePrivacy({ basicAnalytics: true, featureUsage: true });
    });

    afterEach(async () => {
      configureAnalytics(null);
      if (originalHome === undefined) delete process.env.MOXXY_HOME;
      else process.env.MOXXY_HOME = originalHome;
      await removeDir(home);
    });

    const voiceEvents = async (): Promise<number> => {
      const state = JSON.parse(await readFile(path.join(home, 'desktop', 'analytics.json'), 'utf8')) as {
        queue: Array<{ name: string; feature?: string }>;
      };
      return state.queue.filter((event) => event.feature === 'voice').length;
    };

    it('counts voice when speech was turned into text', async () => {
      const remote = {
        getInfo: () => ({ ...sessionInfo(WS), activeTranscriber: 'stt-local' }),
        transcribers: { tryGetActive: () => ({ name: 'stt-local', transcribe: async () => ({ text: 'hi' }) }) },
      };
      const transcribe = register(makePool(remote)).get('session.transcribe');
      assertDefined(transcribe, 'session.transcribe handler');

      await transcribe({ workspaceId: WS, audioBase64: AUDIO, mimeType: MIME });

      expect(await voiceEvents()).toBe(1);
    });

    it('does not count a transcription that failed', async () => {
      const remote = {
        getInfo: () => ({ ...sessionInfo(WS), activeTranscriber: 'stt-local' }),
        transcribers: { tryGetActive: () => ({ name: 'stt-local', transcribe: async () => { throw new Error('no model'); } }) },
      };
      const transcribe = register(makePool(remote)).get('session.transcribe');
      assertDefined(transcribe, 'session.transcribe handler');

      await expect(transcribe({ workspaceId: WS, audioBase64: AUDIO })).rejects.toThrow('no model');

      expect(await voiceEvents()).toBe(0);
    });
  });

  it('rejects a malformed base64 payload at the handler boundary', async () => {
    const handlers = register(makePool(null));
    const transcribeHandler = handlers.get('session.transcribe');
    assertDefined(transcribeHandler, 'session.transcribe handler');
    await expect(
      transcribeHandler({ audioBase64: 'not base64!!!' }),
    ).rejects.toThrow(/base64/);
    expect(codexTranscribe).not.toHaveBeenCalled();
  });

  it('hasTranscriber is true when the runner reports an active transcriber (no vault probe)', async () => {
    const remote = { getInfo: () => ({ ...sessionInfo(WS), activeTranscriber: 'stt-local' }) };
    const handlers = register(makePool(remote));

    const hasTranscriberHandler = handlers.get('session.hasTranscriber');
    assertDefined(hasTranscriberHandler, 'session.hasTranscriber handler');
    await expect(hasTranscriberHandler()).resolves.toBe(true);
    expect(vaultGet).not.toHaveBeenCalled();
  });

  it('hasTranscriber is true when an OpenAI API key is saved and the runner has none active', async () => {
    vaultGet.mockImplementation(async (name: string) => (name === 'OPENAI_API_KEY' ? 'sk-test' : null));
    const remote = { getInfo: () => sessionInfo(WS) }; // activeTranscriber: null
    const handlers = register(makePool(remote));

    const hasTranscriberHandler = handlers.get('session.hasTranscriber');
    assertDefined(hasTranscriberHandler, 'session.hasTranscriber handler');
    await expect(hasTranscriberHandler()).resolves.toBe(true);
    expect(vaultGet).toHaveBeenCalledWith('OPENAI_API_KEY');
    expect(vaultGet).not.toHaveBeenCalledWith('oauth/codex-agent/refresh_token');
  });

  it('hasTranscriber is false when neither a runner transcriber nor an OpenAI key exist', async () => {
    vaultGet.mockResolvedValue(null);
    const remote = { getInfo: () => sessionInfo(WS) };
    const handlers = register(makePool(remote));

    const hasTranscriberHandler = handlers.get('session.hasTranscriber');
    assertDefined(hasTranscriberHandler, 'session.hasTranscriber handler');
    await expect(hasTranscriberHandler()).resolves.toBe(false);
  });
});

describe('session.synthesize prosody', () => {
  it('forwards the validated language and rate to the runner synthesizer', async () => {
    const synthesize = vi.fn(async () => ({
      audio: new Uint8Array([82, 73, 70, 70]),
      mimeType: 'audio/wav',
    }));
    const remote = {
      synthesizers: {
        tryGetActive: () => ({ name: 'local-supertonic', synthesize }),
      },
    };
    const pool = {
      activeWorkspaceId: () => 'ws-prosody',
      get: (id: string) =>
        id === 'ws-prosody'
          ? ({ remote: () => remote } as unknown as RunnerSupervisor)
          : null,
    } as unknown as RunnerPool;
    const { bus, handlers } = fakeBus();
    setActiveBus(bus);
    registerSessionHandlers(pool);

    const handler = handlers.get('session.synthesize');
    assertDefined(handler, 'session.synthesize handler');
    await expect(
      handler({
        workspaceId: 'ws-prosody',
        text: 'Świetnie!',
        language: 'pl',
        rate: 1.06,
      }),
    ).resolves.toEqual({
      audioBase64: 'UklGRg==',
      mimeType: 'audio/wav',
    });
    expect(synthesize).toHaveBeenCalledWith('Świetnie!', {
      language: 'pl',
      rate: 1.06,
      signal: expect.any(AbortSignal),
    });
  });

  it('returns cloud speech without recording or broadcasting a usage estimate', async () => {
    // An older runner or third-party synthesizer may still attach token counts.
    const synthesize = vi.fn(async () => ({
      audio: new Uint8Array([82, 73, 70, 70]),
      mimeType: 'audio/wav',
      usage: { inputTextTokens: 8, outputAudioTokens: 25 },
    }));
    const remote = {
      synthesizers: {
        tryGetActive: () => ({ name: 'gemini-tts', synthesize }),
      },
    };
    const pool = {
      activeWorkspaceId: () => 'ws-gemini',
      get: (id: string) => id === 'ws-gemini'
        ? ({ remote: () => remote } as unknown as RunnerSupervisor)
        : null,
    } as unknown as RunnerPool;
    const { bus, handlers } = fakeBus();
    const emittedEvents: Array<{ channel: string; payload: unknown }> = [];
    const unsubscribe = desktopEventBus.addSink({
      broadcast: (channel, payload) => emittedEvents.push({ channel, payload }),
    });
    setActiveBus(bus);
    registerSessionHandlers(pool);

    const handler = handlers.get('session.synthesize');
    assertDefined(handler, 'session.synthesize handler');
    const result = await handler({ workspaceId: 'ws-gemini', text: 'A short sentence.' });
    unsubscribe();
    expect(result).toEqual({ audioBase64: 'UklGRg==', mimeType: 'audio/wav' });
    expect(emittedEvents.map((e) => e.channel)).not.toContain('voice.usage.changed');
  });

  it('aborts the matching in-flight synthesizer request', async () => {
    let observedSignal: AbortSignal | undefined;
    let rejectSynthesis: ((reason?: unknown) => void) | undefined;
    const synthesize = vi.fn((_text: string, options?: { signal?: AbortSignal }) => {
      observedSignal = options?.signal;
      return new Promise<never>((_resolve, reject) => { rejectSynthesis = reject; });
    });
    const remote = {
      synthesizers: { tryGetActive: () => ({ name: 'gemini-tts', synthesize }) },
    };
    const pool = {
      activeWorkspaceId: () => 'ws-cancel',
      get: (id: string) => id === 'ws-cancel'
        ? ({ remote: () => remote } as unknown as RunnerSupervisor)
        : null,
    } as unknown as RunnerPool;
    const { bus, handlers } = fakeBus();
    setActiveBus(bus);
    registerSessionHandlers(pool);

    const synthesizeHandler = handlers.get('session.synthesize');
    const cancelHandler = handlers.get('session.cancelSynthesis');
    assertDefined(synthesizeHandler, 'session.synthesize handler');
    assertDefined(cancelHandler, 'session.cancelSynthesis handler');
    const request = synthesizeHandler({
      workspaceId: 'ws-cancel', requestId: 'speech-abort-1', text: 'Przerwij.', voice: 'Fola',
    });
    await Promise.resolve();
    expect(observedSignal).toBeDefined();
    await cancelHandler({ workspaceId: 'ws-cancel', requestId: 'speech-abort-1' });
    expect(observedSignal?.aborted).toBe(true);
    rejectSynthesis?.(new Error('aborted'));
    await expect(request).rejects.toThrow('aborted');
  });

  it('rejects a duplicate active speech request id without replacing its cancellation target', async () => {
    let observedSignal: AbortSignal | undefined;
    const synthesize = vi.fn((_text: string, options?: { signal?: AbortSignal }) =>
      new Promise<never>((_resolve, reject) => {
        observedSignal = options?.signal;
        options?.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
      }),
    );
    const remote = {
      synthesizers: { tryGetActive: () => ({ name: 'gemini-tts', synthesize }) },
    };
    const pool = {
      activeWorkspaceId: () => 'ws-duplicate',
      get: (id: string) => id === 'ws-duplicate'
        ? ({ remote: () => remote } as unknown as RunnerSupervisor)
        : null,
    } as unknown as RunnerPool;
    const { bus, handlers } = fakeBus();
    setActiveBus(bus);
    registerSessionHandlers(pool);
    const synthesizeHandler = handlers.get('session.synthesize');
    const cancelHandler = handlers.get('session.cancelSynthesis');
    assertDefined(synthesizeHandler, 'session.synthesize handler');
    assertDefined(cancelHandler, 'session.cancelSynthesis handler');
    const args = { workspaceId: 'ws-duplicate', requestId: 'speech-duplicate', text: 'Sentence.' };

    const first = synthesizeHandler(args);
    await expect(synthesizeHandler(args)).rejects.toThrow(/already active/u);
    await cancelHandler({ workspaceId: 'ws-duplicate', requestId: 'speech-duplicate' });

    expect(observedSignal?.aborted).toBe(true);
    await expect(first).rejects.toThrow('aborted');
  });
});

describe('session.* attachment provenance', () => {
  const WS = 'ws1';
  const CWD = path.join(os.tmpdir(), 'session-ipc-cwd');

  // 1x1 transparent PNG — the smallest blob persistImageBlob accepts.
  const PNG_1x1 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

  let provenanceHandlers: Map<string, Handler>;
  let driverRunTurn: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    vi.clearAllMocks();
    __resetPickedAttachments();
    await removeDir(CWD);
    await mkdir(CWD, { recursive: true });
    const { bus, handlers } = fakeBus();
    provenanceHandlers = handlers;
    // A pool whose single workspace reports a cwd (a root for authz to test
    // against) but no live RemoteSession — runTurn dispatches through the driver,
    // so requireSession:false means a null session is fine.
    const pool = {
      activeWorkspaceId: () => WS,
      get: (id: string) => (id === WS ? { getCwd: () => CWD, remote: () => null } : undefined),
    } as unknown as RunnerPool;
    driverRunTurn = vi.fn(async () => ({ turnId: 't1' }));
    publishDriver(WS, { runTurn: driverRunTurn } as unknown as SessionDriver);
    setActiveBus(bus);
    registerSessionHandlers(pool);
  });

  afterEach(async () => {
    unpublishDriver(WS);
    await removeDir(CWD);
  });

  const invoke = (channel: string, args?: unknown): Promise<unknown> => {
    const handler = provenanceHandlers.get(channel);
    assertDefined(handler, `handler for ${channel}`);
    return handler(args);
  };

  /** The attachments `session.runTurn` forwarded to the driver after the gate. */
  const forwardedAttachments = (): ReadonlyArray<unknown> => {
    const firstCall = driverRunTurn.mock.calls[0];
    assertDefined(firstCall, 'driver runTurn first call');
    return firstCall[2] as ReadonlyArray<unknown>;
  };

  it('saveImageAttachment remembers its temp path so a later runTurn keeps the image', async () => {
    const saved = (await invoke('session.saveImageAttachment', {
      dataBase64: PNG_1x1,
      mediaType: 'image/png',
      name: 'browser-capture.png',
    })) as { path: string; name: string };
    // Sanity: it really did land outside the workspace cwd — the whole reason
    // the provenance gate would otherwise drop it.
    expect(saved.path.startsWith(CWD)).toBe(false);

    try {
      await invoke('session.runTurn', {
        workspaceId: WS,
        prompt: 'what is in this screenshot?',
        attachments: [saved],
      });
      expect(driverRunTurn).toHaveBeenCalledTimes(1);
      expect(forwardedAttachments()).toEqual([saved]); // authorized, NOT dropped
    } finally {
      await rm(saved.path, { force: true });
    }
  });

  it('saveAttachment keeps a dropped file for the turn, whatever its kind', async () => {
    const saved = (await invoke('session.saveAttachment', {
      dataBase64: Buffer.from('a,b\n1,2\n').toString('base64'),
      name: 'figures.csv',
    })) as { path: string; name: string };
    expect(saved.name).toBe('figures.csv');
    expect(saved.path.startsWith(CWD)).toBe(false);

    try {
      await invoke('session.runTurn', { workspaceId: WS, prompt: 'sum these', attachments: [saved] });
      expect(forwardedAttachments()).toEqual([saved]); // authorized, NOT dropped
    } finally {
      await rm(saved.path, { force: true });
    }
  });

  it('checkAttachment takes any file in the workspace and says why a folder would be left out', async () => {
    const binary = path.join(CWD, 'blob.bin');
    const text = path.join(CWD, 'notes.txt');
    const folder = path.join(CWD, 'assets');
    await writeFile(binary, Buffer.from([0x00, 0x01, 0x02]));
    await writeFile(text, 'hello');
    await mkdir(folder, { recursive: true });

    // A binary the model cannot read still goes, as its path for the agent's tools.
    await expect(invoke('session.checkAttachment', { workspaceId: WS, path: binary, name: 'blob.bin' })).resolves.toBeNull();
    await expect(invoke('session.checkAttachment', { workspaceId: WS, path: text, name: 'notes.txt' })).resolves.toBeNull();
    await expect(invoke('session.checkAttachment', { workspaceId: WS, path: folder, name: 'assets' })).resolves.toBe(
      'assets is a folder. Attach the files inside it.',
    );
  });

  it('checkAttachment refuses a path the turn would drop, without looking at it', async () => {
    const stray = path.join(os.tmpdir(), `session-check-stray-${process.pid}.txt`);
    await writeFile(stray, 'hello');
    try {
      await expect(invoke('session.checkAttachment', { workspaceId: WS, path: stray, name: 'stray.txt' })).resolves.toBe(
        'stray.txt is outside this workspace. Use Attach file, or drop it here.',
      );
    } finally {
      await rm(stray, { force: true });
    }
  });

  it('drops an attachment that was neither picked nor under the workspace cwd', async () => {
    const stray = path.join(os.tmpdir(), `session-ipc-stray-${process.pid}.png`);
    await writeFile(stray, Buffer.from(PNG_1x1, 'base64'));
    try {
      await invoke('session.runTurn', {
        workspaceId: WS,
        prompt: 'read this',
        attachments: [{ path: stray, name: 'stray.png' }],
      });
      expect(driverRunTurn).toHaveBeenCalledTimes(1);
      expect(forwardedAttachments()).toEqual([]); // unauthorized → dropped
    } finally {
      await rm(stray, { force: true });
    }
  });

  it('previews a remembered image attachment without sending it', async () => {
    const saved = (await invoke('session.saveImageAttachment', {
      dataBase64: PNG_1x1,
      mediaType: 'image/png',
      name: 'browser-capture.png',
    })) as { path: string; name: string };

    try {
      await expect(
        invoke('session.previewAttachment', {
          workspaceId: WS,
          path: saved.path,
          name: saved.name,
        }),
      ).resolves.toEqual({
        kind: 'image',
        name: 'browser-capture.png',
        mediaType: 'image/png',
        base64: PNG_1x1,
        byteLength: Buffer.from(PNG_1x1, 'base64').byteLength,
      });
    } finally {
      await rm(saved.path, { force: true });
    }
  });

  it('returns null when the authorized attachment is not an image', async () => {
    const textPath = path.join(CWD, 'notes.txt');
    await writeFile(textPath, 'hello');

    await expect(
      invoke('session.previewAttachment', {
        workspaceId: WS,
        path: textPath,
        name: 'notes.txt',
      }),
    ).resolves.toBeNull();
  });

  it('returns null for an image path that was not picked and is outside the workspace', async () => {
    const stray = path.join(os.tmpdir(), `session-preview-stray-${process.pid}.png`);
    await writeFile(stray, Buffer.from(PNG_1x1, 'base64'));

    try {
      await expect(
        invoke('session.previewAttachment', {
          workspaceId: WS,
          path: stray,
          name: 'stray.png',
        }),
      ).resolves.toBeNull();
    } finally {
      await rm(stray, { force: true });
    }
  });

  it('returns null when an authorized image exceeds the attachment image limit', async () => {
    const huge = path.join(CWD, 'huge.png');
    await writeFile(huge, Buffer.alloc(8 * 1024 * 1024 + 1));

    await expect(
      invoke('session.previewAttachment', {
        workspaceId: WS,
        path: huge,
        name: 'huge.png',
      }),
    ).resolves.toBeNull();
  });
});

describe('read aloud with Gemini: whole messages, heard again from disk', () => {
  let cacheDir: string;
  beforeEach(async () => {
    cacheDir = await mkdtemp(path.join(os.tmpdir(), 'moxxy-read-aloud-'));
  });
  afterEach(async () => {
    await removeDir(cacheDir);
  });

  function setup(synthesizerName: string | null): {
    handlers: Map<string, Handler>;
    synthesize: ReturnType<typeof vi.fn>;
  } {
    const synthesize = vi.fn(async (text: string) => ({
      audio: new Uint8Array([82, 73, 70, 70, text.length]),
      mimeType: 'audio/wav',
    }));
    const remote = {
      synthesizers: {
        tryGetActive: () => (synthesizerName ? { name: synthesizerName, synthesize } : undefined),
      },
    };
    const pool = {
      activeWorkspaceId: () => 'ws-read',
      get: (id: string) => id === 'ws-read'
        ? ({ remote: () => remote } as unknown as RunnerSupervisor)
        : null,
    } as unknown as RunnerPool;
    const { bus, handlers } = fakeBus();
    setActiveBus(bus);
    registerSessionHandlers(pool, {
      speechCache: createSpeechCache({ dir: cacheDir, maxBytes: 10_000 }),
      geminiVoice: async () => 'Fola',
    });
    return { handlers, synthesize };
  }

  it('asks for large parts when Gemini speaks, and sentence by sentence otherwise', async () => {
    const plan = async (name: string | null) => {
      const handler = setup(name).handlers.get('session.readAloudPlan');
      assertDefined(handler, 'session.readAloudPlan handler');
      return handler({ workspaceId: 'ws-read' });
    };
    expect(await plan('gemini-tts')).toEqual({ partChars: GEMINI_TTS_READ_ALOUD_PART_CHARS });
    expect(await plan('local-supertonic')).toBeNull();
    expect(await plan(null)).toBeNull();
  });

  it('synthesizes a message Gemini already read only once', async () => {
    const { handlers, synthesize } = setup('gemini-tts');
    const handler = handlers.get('session.synthesize');
    assertDefined(handler, 'session.synthesize handler');
    const request = { workspaceId: 'ws-read', text: 'The whole message.', language: 'en', rate: 1, cache: true };

    const first = await handler(request);
    const second = await handler(request);

    expect(synthesize).toHaveBeenCalledOnce();
    expect(second).toEqual(first);
  });

  it('synthesizes again for another voice', async () => {
    const { handlers, synthesize } = setup('gemini-tts');
    const handler = handlers.get('session.synthesize');
    assertDefined(handler, 'session.synthesize handler');
    await handler({ workspaceId: 'ws-read', text: 'Same words.', cache: true });
    await handler({ workspaceId: 'ws-read', text: 'Same words.', voice: 'Kore', cache: true });
    expect(synthesize).toHaveBeenCalledTimes(2);
  });

  it('keeps nothing for voice, nor for speech not asked to be kept', async () => {
    const local = setup('local-supertonic');
    const localHandler = local.handlers.get('session.synthesize');
    assertDefined(localHandler, 'session.synthesize handler');
    await localHandler({ workspaceId: 'ws-read', text: 'Local.', cache: true });
    await localHandler({ workspaceId: 'ws-read', text: 'Local.', cache: true });
    expect(local.synthesize).toHaveBeenCalledTimes(2);

    const voiceMode = setup('gemini-tts');
    const voiceHandler = voiceMode.handlers.get('session.synthesize');
    assertDefined(voiceHandler, 'session.synthesize handler');
    await voiceHandler({ workspaceId: 'ws-read', text: 'A sentence.' });
    await voiceHandler({ workspaceId: 'ws-read', text: 'A sentence.' });
    expect(voiceMode.synthesize).toHaveBeenCalledTimes(2);
  });
});
