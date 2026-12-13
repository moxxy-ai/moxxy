/**
 * Per-workspace session commands.
 *
 * Turn lifecycle (runTurn / abortTurn) routes through the workspace's
 * {@link SessionDriver} in the {@link drivers} registry; provider / mode
 * switches and slash commands talk straight to the {@link RemoteSession}
 * (then settle via {@link waitForSessionState}). Voice (hasTranscriber /
 * transcribe) prefers the RUNNER's active transcriber — a runner-side STT
 * plugin (e.g. the local Whisper `@moxxy/plugin-stt-local`) so the desktop
 * mic can transcribe fully offline — and falls back to the in-process Codex
 * transcriber when the runner has none active (byte-identical to the pre-
 * local-STT behavior, mirroring the TUI's self-host setup).
 *
 * Every command accepts an optional `workspaceId` and defaults to the
 * pool's active workspace so the renderer can target a background
 * workspace without foregrounding it.
 */

import { dialog, BrowserWindow as BrowserWindowApi } from 'electron';

import type { DeskStore } from '../desks.js';
import { verifyContexts } from '../chat-messaging/context.js';
import type { RunnerPool } from '../runner-pool';
import type { RunTurnArgs } from '@moxxy/desktop-ipc-contract';
import type { TurnRequest } from '../turn-queue';
import { authorizeAttachments, rememberPickedAttachment } from '../attachment-authz';
import { attachmentProblem, persistFileBlob, persistImageBlob, previewImageAttachment } from '../attachments.js';
import { broadcastHostEvent } from '../event-bus.js';
import { assertDefined } from '@moxxy/sdk';
import {
  getSessionModel,
  getSessionModelContextWindow,
  setSessionModel,
} from '../session-models.js';
import {
  getInProcessPlugins,
  handle,
  IpcError,
  mustDriver,
  resolveCtx,
  resolveDriver,
  resolveSupervisor,
  providerActivator,
  waitForRemoteSession,
  waitForSessionState,
} from './shared';
import { channelOfChat, syncChannelChatModel, type ChannelChatModelDeps } from '../channel-chat-model';
import { loadCategoryItemConfig } from '@moxxy/config';
import { OPENAI_API_KEY_NAME } from '../openai-transcriber';
import {
  DEFAULT_VOICE,
  GEMINI_TTS_MODEL,
  GEMINI_TTS_READ_ALOUD_PART_CHARS,
  GEMINI_TTS_SYNTHESIZER_NAME,
} from '@moxxy/plugin-tts-gemini';
import {
  createSpeechCache,
  defaultSpeechCacheDir,
  SPEECH_CACHE_MAX_BYTES,
  speechCacheKey,
  type SpeechCache,
} from '../speech-cache';

/** Strict base64 (optional `=` padding). `Buffer.from(x, 'base64')` silently
 *  drops invalid characters and decodes a partial/garbage buffer, so reject a
 *  malformed payload AT the boundary instead of feeding the transcriber junk. */
const BASE64_RE = /^[A-Za-z0-9+/]*={0,2}$/;

/** Active speech requests are keyed by their resolved workspace and opaque
 *  renderer request id. This lets barge-in stop the network fetch already in
 *  progress instead of merely discarding its eventual audio. */
const synthesisRequests = new Map<string, AbortController>();

function synthesisRequestKey(workspaceId: string, requestId: string): string {
  return `${workspaceId}\u0000${requestId}`;
}

export interface SessionHandlerDependencies {
  readonly desks: DeskStore;
  /** Where a bot chat's model comes from (defaults to the in-process vault). */
  readonly channelModels: ChannelChatModelDeps;
  /** Where read-aloud keeps Gemini's speech (defaults to `$MOXXY_HOME/cache/speech`). */
  readonly speechCache: SpeechCache;
  /** The Gemini voice the person chose in Settings, part of what a kept clip is. */
  readonly geminiVoice: () => Promise<string>;
}

async function configuredGeminiVoice(): Promise<string> {
  const config = await loadCategoryItemConfig('synthesizer', GEMINI_TTS_SYNTHESIZER_NAME);
  return typeof config.voice === 'string' ? config.voice : DEFAULT_VOICE;
}

export function registerSessionHandlers(
  pool: RunnerPool,
  dependencies: Partial<SessionHandlerDependencies> = {},
): void {
  const channelModels: ChannelChatModelDeps = dependencies.channelModels ?? {
    vault: () => getInProcessPlugins().vault,
    activateProvider: providerActivator(pool),
  };
  const speechCache = dependencies.speechCache
    ?? createSpeechCache({ dir: defaultSpeechCacheDir(), maxBytes: SPEECH_CACHE_MAX_BYTES });
  const geminiVoice = dependencies.geminiVoice ?? configuredGeminiVoice;
  // ---- Session (per-workspace) --------------------------------------------

  handle('computer.snapshot', async ({workspaceId}) => {
    const {session} = resolveCtx(pool, {workspaceId});
    const control = session.computerControl;
    return {workspaceId, turns: control ? await control.snapshot() : []};
  });
  handle('computer.control', async ({workspaceId, ...command}) => {
    const {session} = resolveCtx(pool, {workspaceId});
    if (command.sessionId !== session.getInfo().sessionId) throw new IpcError('runner-error', 'Computer Use session mismatch');
    const control = session.computerControl;
    if (!control) throw new IpcError('runner-error', 'Computer Use control is unavailable');
    await control.control(command);
  });

  handle('session.info', async (args) => {
    const session = await waitForRemoteSession(pool, args?.workspaceId);
    if (!session) return null;
    const { mergeDiscoveredLocalModels } = await import('../provider-discovery.js');
    return mergeDiscoveredLocalModels(session.getInfo());
  });
  /** What a turn needs from the window's message, made safe and complete:
   *  only attachments the person picked or that live in the workspace, and
   *  the model this chat runs. Shared by sending now and sending to the queue. */
  const prepareTurn = async (
    workspaceId: string | undefined,
    args: Omit<RunTurnArgs, 'visibility'>,
  ): Promise<{ id: string; request: TurnRequest }> => {
    // requireSession:false — the turn is dispatched through the driver, not the
    // RemoteSession directly, so we only need the id + supervisor (for cwd).
    const { workspaceId: id, supervisor } = resolveCtx(pool, { workspaceId }, { requireSession: false });
    const { prompt, model, attachments, inlineAttachments, chats } = args;
    const contexts = args.contexts?.length ? await verifyContexts(dependencies.desks, id, args.contexts) : undefined;
    // Gate attachment paths on provenance before buildAttachments reads them:
    // only user-picked paths or paths under the workspace cwd are allowed, so
    // a hostile renderer can't inline arbitrary files into the prompt.
    let safe = attachments;
    if (attachments && attachments.length > 0) {
      const cwd = supervisor.getCwd();
      const { authorized, dropped } = await authorizeAttachments(attachments, cwd ? [cwd] : []);
      if (dropped.length > 0) {
        console.warn(
          `[session.runTurn] dropped ${dropped.length} unauthorized attachment(s): ${dropped.join(', ')}`,
        );
      }
      safe = authorized;
    }
    // A bot's chat runs the bot's model (one state with the bot, see
    // channel-chat-model); a workspace chat runs the model its picker sent.
    const channelId = channelOfChat(id);
    if (channelId) await syncChannelChatModel(channelId, channelModels);
    else if (model !== undefined) setSessionModel(id, model);
    let selectedModel = (channelId ? undefined : model) ?? getSessionModel(id) ?? undefined;
    const activeProvider = supervisor.remote()?.getInfo().activeProvider ?? null;
    if (activeProvider === 'local' && selectedModel === undefined) {
      const { resolveLocalModelForTurn } = await import('../provider-discovery.js');
      selectedModel = await resolveLocalModelForTurn();
      setSessionModel(id, selectedModel);
    }
    const contextWindow = getSessionModelContextWindow(id);
    return {
      id,
      request: {
        prompt,
        ...(selectedModel !== undefined ? { model: selectedModel } : {}),
        ...(contextWindow !== undefined ? { contextWindow } : {}),
        ...(safe ? { attachments: safe } : {}),
        ...(inlineAttachments && inlineAttachments.length > 0 ? { inlineAttachments } : {}),
        ...(chats && chats.length > 0 ? { chats } : {}),
        ...(contexts ? {
          contexts,
          beforeStart: async () => { await verifyContexts(dependencies.desks, id, contexts); },
        } : {}),
      },
    };
  };

  handle('session.runTurn', async ({ workspaceId, visibility, ...args }) => {
    const { id, request } = await prepareTurn(workspaceId, args);
    const driver = mustDriver(id);
    if (request.contexts || request.chats) {
      return driver.runTurn(request.prompt, request.model, request.attachments, request.inlineAttachments,
        visibility, request.contextWindow, request);
    }
    return request.contextWindow === undefined
      ? driver.runTurn(request.prompt, request.model, request.attachments, request.inlineAttachments, visibility)
      : driver.runTurn(
          request.prompt,
          request.model,
          request.attachments,
          request.inlineAttachments,
          visibility,
          request.contextWindow,
        );
  });
  handle('session.enqueueTurn', async ({ workspaceId, ...args }) => {
    const { id, request } = await prepareTurn(workspaceId, args);
    return mustDriver(id).enqueueTurn(request);
  });
  handle('session.queue', async (args) => resolveDriver(pool, args?.workspaceId)?.queuedTurns() ?? []);
  handle('session.queue.remove', async ({ workspaceId, id }) => {
    resolveDriver(pool, workspaceId)?.dropQueuedTurn(id);
  });
  handle('session.queue.sendNext', async ({ workspaceId, id }) => {
    resolveDriver(pool, workspaceId)?.sendQueuedTurnNext(id);
  });
  handle('session.activeTurn', async (args) => ({
    turnId: resolveDriver(pool, args?.workspaceId)?.activeForegroundTurnId() ?? null,
  }));
  handle('session.abortTurn', async ({ workspaceId, turnId }) => {
    // Active-workspace fallback lives in resolveDriver, not inline here.
    resolveDriver(pool, workspaceId)?.abortTurn(turnId);
  });
  handle('session.setProvider', async ({ workspaceId, provider }) => {
    const { workspaceId: id, session, supervisor } = resolveCtx(pool, { workspaceId });
    await session.setActiveProvider(provider);
    await waitForSessionState(session, (info) => info.activeProvider === provider);
    setSessionModel(id, null, { force: true, contextWindow: null });
    // Re-emit the connection phase so the renderer sees the new activeProvider
    // — otherwise the onboarding `connectedWithoutProvider` gate never clears.
    supervisor.refreshConnectedInfo();
  });
  handle('session.setModel', async ({ workspaceId, model, contextWindow }) => {
    const { workspaceId: id } = resolveCtx(pool, { workspaceId }, { requireSession: false });
    setSessionModel(id, model, { force: true, contextWindow });
  });
  handle('session.setMode', async ({ workspaceId, mode }) => {
    const { session, supervisor } = resolveCtx(pool, { workspaceId });
    session.modes.setActive(mode);
    await waitForSessionState(session, (info) => info.activeMode === mode);
    supervisor.refreshConnectedInfo();
  });
  handle('session.newSession', async ({ workspaceId }) => {
    // `/new`: reset the runner to a fresh, empty sticky session (the renderer
    // clears its own transcript). resolveSupervisor (not resolveCtx) because a
    // reset deliberately tears the RemoteSession down — requiring a live one
    // would be self-defeating.
    const sup = resolveSupervisor(pool, workspaceId);
    if (sup) await sup.resetSession();
  });
  handle('session.setAutoApprove', async ({ workspaceId, enabled }) => {
    const id = workspaceId ?? pool.activeWorkspaceId();
    if (!id) return;
    // The driver shares the switch with the conversation on the runner (and
    // keeps it itself for an older runner that has no shared switch).
    await mustDriver(id).setAutoApprove(enabled);
    broadcastHostEvent('session.autoApprove.changed', { workspaceId: id, enabled });
  });
  handle('session.stopBackgroundWork', async ({ workspaceId, workId }) => {
    const id = workspaceId ?? pool.activeWorkspaceId();
    if (!id) return false;
    return mustDriver(id).stopBackgroundWork(workId);
  });
  handle('session.shareEnv', async ({ workspaceId, questionId, value }) => {
    await mustDriver(workspaceId).shareEnv(questionId, value);
  });
  handle('session.answerQuestion', async ({ workspaceId, questionId, answers }) => {
    const id = workspaceId ?? pool.activeWorkspaceId();
    if (!id) throw new IpcError('not-connected', 'no active session to answer the question in');
    await mustDriver(id).answerQuestion(questionId, answers);
  });
  handle('session.runCommand', async ({ workspaceId, name, args }) => {
    const { session } = resolveCtx(pool, { workspaceId });
    const def = session.commands.get(name);
    if (!def) return { kind: 'error', message: `unknown command: /${name}` } as const;
    // The runner doesn't care about the channel name beyond logging,
    // but some command handlers gate behaviour on it. "desktop"
    // mirrors the TUI's "tui" convention and keeps things grep-able.
    const result = await def.handler({
      channel: 'desktop',
      sessionId: session.getInfo().sessionId,
      args,
      // CommandContext.session is `unknown` (the SDK stays core-free); the
      // RemoteSession is assignable directly — no cast needed.
      session,
    });
    return result;
  });
  handle('session.hasTranscriber', async () => {
    // The mic affordance lights up when EITHER voice path can serve a
    // transcribe:
    //   1. the RUNNER has an active transcriber (a runner-side STT plugin such
    //      as the local Whisper `@moxxy/plugin-stt-local`, adopted via the
    //      `plugins.transcriber.default` config) — read straight off the
    //      RemoteSession's info snapshot, no extra RPC; or
    //   2. an OpenAI API key is saved, for the in-process cloud transcriber.
    // Checking `activeTranscriber` (not the "any registered" `hasTranscriber`
    // flag) keeps this in lockstep with `session.transcribe` below, which
    // routes through `transcribers.tryGetActive()` — also keyed on the ACTIVE
    // transcriber.
    const remote = resolveSupervisor(pool)?.remote();
    if (remote?.getInfo().activeTranscriber) return true;
    try {
      const { vault } = getInProcessPlugins();
      return (await vault.get(OPENAI_API_KEY_NAME)) != null;
    } catch {
      return false;
    }
  });
  handle('session.transcribe', async ({ workspaceId, audioBase64, mimeType }) => {
    if (typeof audioBase64 !== 'string' || !BASE64_RE.test(audioBase64)) {
      throw new IpcError('invalid-payload', 'audioBase64 is not valid base64');
    }
    const audio = Buffer.from(audioBase64, 'base64');
    const opts = mimeType ? { mimeType } : undefined;
    // Prefer the RUNNER's active transcriber (like `session.synthesize` routes
    // TTS): a runner-side STT plugin (e.g. the local Whisper transcriber) lets
    // the desktop mic transcribe fully offline. `tryGetActive()` returns the
    // proxy when the runner reports an active transcriber, else null.
    const runnerTranscriber = resolveSupervisor(pool, workspaceId)
      ?.remote()
      ?.transcribers.tryGetActive();
    if (runnerTranscriber) {
      // A PRESENT-but-failing runner transcriber (a broken local model) surfaces
      // its error to the user — we deliberately do NOT silently fall back to the
      // cloud Codex path here, which would mask the breakage. Only the "no
      // active transcriber" case (tryGetActive() === null, handled below) falls
      // back.
      const result = await runnerTranscriber.transcribe(new Uint8Array(audio), opts);
      return result.text;
    }
    // No active runner transcriber → in-process OpenAI transcriber on the
    // person's own API key; without a key it says how to set one up.
    const { transcriber } = getInProcessPlugins();
    const result = await transcriber.transcribe(audio, opts);
    return result.text;
  });
  handle('session.readAloudPlan', async (args) => {
    const synth = resolveSupervisor(pool, args?.workspaceId)?.remote()?.synthesizers.tryGetActive();
    return synth?.name === GEMINI_TTS_SYNTHESIZER_NAME
      ? { partChars: GEMINI_TTS_READ_ALOUD_PART_CHARS }
      : null;
  });
  handle('session.synthesize', async ({ workspaceId, requestId, text, language, rate, voice, cache }) => {
    // Text-to-speech routes through the RUNNER's active synthesizer (unlike
    // STT, which uses the in-process Codex transcriber): a user-authored TTS
    // plugin (e.g. ElevenLabs) lives in ~/.moxxy/plugins, loaded by the runner.
    // Returns null only when no synthesizer is active. A present-but-failing
    // synthesizer surfaces its error; silently switching voices would hide a
    // broken offline voice installation from the user.
    const resolvedWorkspaceId = workspaceId ?? pool.activeWorkspaceId();
    const key = resolvedWorkspaceId && requestId
      ? synthesisRequestKey(resolvedWorkspaceId, requestId)
      : null;
    if (key && synthesisRequests.has(key)) {
      throw new IpcError('runner-error', 'speech synthesis request id is already active');
    }
    const controller = new AbortController();
    if (key) synthesisRequests.set(key, controller);
    try {
      const session = resolveSupervisor(pool, workspaceId)?.remote();
      const synth = session?.synthesizers.tryGetActive();
      if (!synth) return null;
      const options = {
        ...(language ? { language } : {}),
        ...(rate !== undefined ? { rate } : {}),
        ...(voice ? { voice } : {}),
        signal: controller.signal,
      };
      // Only Gemini's speech is kept: it costs money and counts against a
      // rate limit, while the local voice speaks for free.
      const cacheKey = cache && synth.name === GEMINI_TTS_SYNTHESIZER_NAME
        ? speechCacheKey({
          synthesizer: synth.name,
          model: GEMINI_TTS_MODEL,
          voice: voice ?? await geminiVoice().catch(() => DEFAULT_VOICE),
          text,
          ...(language ? { language } : {}),
          ...(rate !== undefined ? { rate } : {}),
        })
        : null;
      const kept = cacheKey ? await speechCache.get(cacheKey) : null;
      if (kept) {
        return { audioBase64: Buffer.from(kept.audio).toString('base64'), mimeType: kept.mimeType };
      }
      const result = await synth.synthesize(text, options);
      if (cacheKey) await speechCache.put(cacheKey, result);
      return {
        audioBase64: Buffer.from(result.audio).toString('base64'),
        mimeType: result.mimeType,
      };
    } finally {
      if (key && synthesisRequests.get(key) === controller) synthesisRequests.delete(key);
    }
  });
  handle('session.cancelSynthesis', async ({ workspaceId, requestId }) => {
    const resolvedWorkspaceId = workspaceId ?? pool.activeWorkspaceId();
    if (!resolvedWorkspaceId) return;
    synthesisRequests.get(synthesisRequestKey(resolvedWorkspaceId, requestId))?.abort(
      new DOMException('Speech synthesis was interrupted.', 'AbortError'),
    );
  });
  handle('session.recordVoiceExchange', async ({ workspaceId, userText, assistantText }) => {
    // GPT-Live answers the user itself; recording both sides keeps the runner
    // log the one authoritative conversation the chat and later turns read.
    const { session } = resolveCtx(pool, { workspaceId });
    await session.recordExchange({
      ...(userText ? { userText } : {}),
      ...(assistantText ? { assistantText } : {}),
    });
  });
  handle('session.pickAttachment', async () => {
    const window =
      BrowserWindowApi.getFocusedWindow() ?? BrowserWindowApi.getAllWindows()[0];
    const opts: Electron.OpenDialogOptions = {
      title: 'Attach a file to the next prompt',
      properties: ['openFile'],
      // Steer the picker toward what the agent can actually use: documents,
      // images, and text/code. buildAttachments is the real gate (it reads the
      // bytes and routes / drops as needed), but the filter keeps the user from
      // picking a 4 GB video.
      filters: [
        {
          name: 'Attachable files',
          extensions: [
            'pdf', 'docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp',
            'png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp',
            'txt', 'md', 'markdown', 'json', 'yaml', 'yml', 'csv', 'tsv', 'log', 'sql',
            'js', 'jsx', 'ts', 'tsx', 'py', 'rb', 'go', 'rs', 'java', 'kt', 'c', 'h',
            'cpp', 'hpp', 'cs', 'php', 'sh', 'bash', 'zsh', 'html', 'css', 'scss',
            'xml', 'toml', 'ini', 'env', 'conf',
          ],
        },
        { name: 'Documents', extensions: ['pdf', 'docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp'] },
        { name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'] },
        { name: 'All files', extensions: ['*'] },
      ],
    };
    // Use the honest parentless overload when no window exists rather than
    // coercing an intentionally-null value with `null!`.
    const result = window
      ? await dialog.showOpenDialog(window, opts)
      : await dialog.showOpenDialog(opts);
    if (result.canceled || result.filePaths.length === 0) return null;
    const picked = result.filePaths[0];
    assertDefined(picked, 'a file path is present when filePaths is non-empty');
    // Remember the user's choice so the later runTurn that references it is
    // authorized even though it lives outside the workspace cwd.
    await rememberPickedAttachment(picked);
    return picked;
  });
  handle('session.saveImageAttachment', async ({ dataBase64, mediaType, name }) => {
    // The renderer can't write files, so a pasted/dropped/captured image's
    // bytes are stashed to a temp file here; the returned path then rides the
    // same attachment pipeline as a picked file.
    const saved = await persistImageBlob(dataBase64, mediaType, name);
    // Remember the temp path so the later runTurn that references it clears the
    // provenance gate. The file lives under os.tmpdir() — not the workspace cwd
    // — and was never handed out by the picker, so without this
    // authorizeAttachments drops it and the prompt is sent with NO image
    // (clipboard paste, drag-drop, AND browser-capture screenshots all land
    // here). Mirrors session.pickAttachment, which remembers its picked path.
    await rememberPickedAttachment(saved.path);
    return saved;
  });
  handle('session.saveAttachment', async ({ dataBase64, name }) => {
    // A dropped or pasted file of any kind, as bytes for the reason given on
    // persistFileBlob; remembered for the reason given just above.
    const saved = await persistFileBlob(dataBase64, name);
    await rememberPickedAttachment(saved.path);
    return saved;
  });
  handle('session.checkAttachment', async ({ workspaceId, path, name }) => {
    const { supervisor } = resolveCtx(pool, { workspaceId }, { requireSession: false });
    const cwd = supervisor.getCwd();
    // The gate first: a path the turn would drop is not one to open here either.
    const { authorized } = await authorizeAttachments([{ path, name }], cwd ? [cwd] : []);
    const [att] = authorized;
    if (!att) return `${name} is outside this workspace. Use Attach file, or drop it here.`;
    return attachmentProblem(att.path, att.name);
  });
  handle('session.previewAttachment', async ({ workspaceId, path, name }) => {
    const { supervisor } = resolveCtx(pool, { workspaceId }, { requireSession: false });
    const cwd = supervisor.getCwd();
    const { authorized } = await authorizeAttachments(
      [{ path, name }],
      cwd ? [cwd] : [],
    );
    const [att] = authorized;
    if (!att) return null;
    return previewImageAttachment(att.path, att.name);
  });
}
