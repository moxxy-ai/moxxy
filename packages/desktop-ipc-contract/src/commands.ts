import type {
  McpEntrySource,
  McpEntryTest,
  McpSourcesView,
  ComputerControlCommand,
  ComputerControlSnapshot,
  MoxxyEvent,
  SessionInfo,
  OpenSurfaceResult,
  QuestionAnswers,
  SurfaceInfo,
  SurfaceInputMessage,
  SurfaceSize,
} from '@moxxy/sdk';

import type { AskResponse } from './ask.js';
import type { ConnectionSnapshot } from './connection.js';
import type { OnboardingStatus, NodeProbe } from './onboarding.js';
import type { DesktopPrefs } from './prefs.js';
import type { AppPresence } from './presence.js';
import type {
  WorkflowSummary,
  WorkflowRun,
  WorkflowValidate,
  WorkflowSave,
  WorkflowDetail,
} from './workflows.js';
import type { ScheduleCreateInput, ScheduleSummary, SchedulerDeleteResult } from './scheduler.js';
import type { WebhookSummary, WebhookDeleteResult } from './webhooks.js';
import type { ChannelEntry, ChannelRunMode, ChannelRuntimeStatus } from './channels.js';
import type {
  ProviderEntry,
  ProviderCatalogEntry,
  McpServerEntry,
  VaultEntryName,
  GeminiVoiceInfo,
  LocalTranscriptionModelId,
  TranscriptionSettings,
  SkillFile,
  SkillSource,
  ReasoningEffort,
  ModelDefaultsChange,
  StoredModelDefaults,
  AgentCliAction,
  AgentCliRunResult,
} from './settings.js';
import type { Desk, DeskSession, DesksOverview, SessionsOverview } from './desks.js';
import type {
  ActiveTurnSnapshot,
  ContextCandidate,
  EnqueueTurnResult,
  PromptAttachment,
  QueuedTurn,
  RunTurnArgs,
  RunTurnResult,
} from './chat.js';
import type { SharedWork } from './shared-work.js';
import type { ChatMediaImageChunk, ChatMediaImageData, ChatMediaLibrary } from './chat-media.js';
import type {
  AppUpdateInfo,
  AppUpdateCheck,
  ComponentUpdateCheck,
  AppUpdatePlan,
  AppSetupState,
  AppUpdateDiagnostics,
} from './app-update.js';
import type { DeepLinkPayload } from './deep-link.js';
import type { AppInstallStatus, AnonymizerParseResult } from './apps.js';
import type { FocusVerticalAnchor } from './focus-layout.js';
import type { BrowserControlState, BrowserTabInfo } from './browser.js';

// ---------- Invokable commands (renderer → main) --------------------------

export interface ImageAttachmentPreview {
  readonly kind: 'image';
  readonly name: string;
  readonly mediaType: string;
  readonly base64: string;
  readonly byteLength: number;
}

/**
 * Every invokable IPC command the renderer can call. The preload
 * surface is built mechanically from this; misnaming a command in the
 * renderer is a type error rather than a silent runtime failure.
 */
export interface IpcCommands {
  /** Reply to an `ask.request` (permission/approval bottom sheet). */
  'ask.respond': (args: { requestId: string; response: AskResponse }) => Promise<void>;
  /** Snapshot every supervised workspace (active + background). Used
   *  on cold start so the renderer learns about running background
   *  workspaces without waiting for events. */
  'connection.snapshotAll': () => Promise<
    ReadonlyArray<ConnectionSnapshot & { workspaceId: string }>
  >;
  /** Currently foregrounded workspace id, or null if no workspace is
   *  bound. */
  'connection.activeWorkspace': () => Promise<string | null>;
  /** Kick the supervisor out of failed / reconnecting back into the
   *  resolution loop. */
  'connection.retry': (args?: { workspaceId?: string }) => Promise<void>;

  /** Drain `moxxy://` deep-links that arrived before the renderer was
   *  listening (cold-start launch, or before the bridge mounted). The
   *  DeepLinkBridge calls this once on mount; live links thereafter arrive
   *  via the `deepLink:received` event. Returns + clears the main-side
   *  buffer. */
  'deepLink:drain': () => Promise<DeepLinkPayload[]>;

  /** Version + on-disk path of the moxxy CLI the desktop is currently
   *  running. Either field may be null if it can't be resolved. */
  'app.cliInfo': () => Promise<{ version: string | null; path: string | null }>;
  /** Install the latest published `@moxxy/cli` into the writable
   *  userData copy, then restart every runner so the new binary is
   *  used immediately. Streams npm output via
   *  `onboarding.install.progress`. Returns the exit code (0 = ok) and
   *  the post-update version. */
  'app.updateCli': () => Promise<{ code: number; version: string | null }>;
  /** Whether the runner or the installed `@moxxy` extensions are behind the
   *  latest published release. Never throws — failures come back in `error`. */
  'app.checkComponents': () => Promise<ComponentUpdateCheck>;
  /** Update the runner and the `@moxxy` extensions to the latest release,
   *  streaming `app.update.progress`. Each is installed and verified next to
   *  the live copy and swapped in only then, so a failure changes nothing.
   *  The new versions run after a relaunch; `updated` says whether anything
   *  was installed. */
  'app.updateComponents': () => Promise<{ ok: boolean; updated: boolean; error?: string }>;

  /** The one "Update": decides how the app gets to the newest release (its JS
   *  bundle or the full installer), carries that out and restarts Moxxy,
   *  sending `app.update.plan` as steps change. Nothing is installed from npm
   *  here: the launch after the restart brings the runner and extensions to
   *  the version the new app was built with (`app.setup`). `plan` is null when
   *  the app is current. A step that fails stops the update there, without a
   *  restart. */
  'app.updateAll': () => Promise<{ ok: boolean; plan: AppUpdatePlan | null; error?: string }>;
  /** The last update's plan as this launch finds it: the restart is checked
   *  against the version now running, so an update that did not take effect
   *  reads as failed. Null when no update has run. */
  'app.updatePlan': () => Promise<AppUpdatePlan | null>;
  /** What this launch sets up before the first runner starts, and how far it
   *  is. Changes arrive as `app.setup.changed`. */
  'app.setup': () => Promise<AppSetupState>;

  /** The dashboard (app bundle) the desktop is currently running. */
  'app.updateInfo': () => Promise<AppUpdateInfo>;
  /** Fetch + verify the published manifest and report whether a newer
   *  dashboard is available (and whether it fits this shell). Never throws —
   *  failures come back in `error`. */
  'app.checkUpdate': () => Promise<AppUpdateCheck>;
  /** Download + verify + install the latest compatible dashboard bundle into
   *  the writable userData copy, streaming `app.update.progress`. On success
   *  the new bundle activates on the next launch (the UI offers a relaunch).
   *  The update SOURCE is resolved entirely main-side — the renderer passes no
   *  URL. `requiresFullUpdate` ⇒ the bundle was deliberately NOT staged: its
   *  runner protocol outruns the spawnable CLI, so only the full app installer
   *  (Tier-2) can deliver it. */
  'app.updateDashboard': () => Promise<{
    ok: boolean;
    version: string | null;
    error?: string;
    requiresFullUpdate?: boolean;
  }>;
  /** Download + install the FULL app installer (Tier-2, electron-updater) for
   *  the newest desktop release, streaming `app.update.progress`. The path for
   *  updates a hot-update can't deliver (`requiresFullUpdate` — runner bump —
   *  or an Electron/ABI `incompatible`). The feed is resolved entirely
   *  main-side (the renderer passes no URL), pinned at the exact
   *  `desktop-v<version>` release assets. On success the app quits and
   *  reinstalls itself, so callers may never observe the resolved promise;
   *  failures (e.g. unsigned macOS build, missing installer asset) come back
   *  in `error` so the UI can fall back to the release page. */
  'app.updateShell': () => Promise<{ ok: boolean; error?: string }>;
  /** Relaunch the app so a freshly-installed dashboard bundle takes effect. */
  'app.relaunch': () => Promise<void>;
  /** Gives up on an update that only the installed app is left to finish
   *  (`AppUpdatePlan.completes`): Moxxy restarts on the version it had. */
  'app.revertUpdate': () => Promise<void>;
  /** Renderer → main heartbeat: the React tree mounted past the splash. Clears
   *  the boot-probe so a hot-updated bundle is marked healthy (no-op on the
   *  bundled floor). */
  'app.appBooted': () => Promise<void>;
  /** Renderer → main: the boot heartbeat could not be delivered (all retries
   *  failed). Recorded to the boot-log so a confirm-path failure is visible
   *  rather than silently letting the probe revert a healthy bundle. */
  'app.bootHeartbeatFailed': (args: { error: string }) => Promise<void>;
  /** Self-update troubleshooting snapshot (pointer state + recent boot log). */
  'app.updateDiagnostics': () => Promise<AppUpdateDiagnostics>;

  'onboarding.status': () => Promise<OnboardingStatus>;
  /** The provider-migration notice in `onboarding.status` was shown; forget it. */
  'onboarding.dismissProviderMigration': () => Promise<void>;
  /** Probe Node.js — used by the first wizard step before we offer
   *  the install. */
  'onboarding.probeNode': () => Promise<NodeProbe>;
  /** Run `npm install -g @moxxy/cli`. Streams progress via
   *  `onboarding.install.progress`. Returns the exit code (0 = ok). */
  'onboarding.installMoxxyCli': () => Promise<number>;
  /** Download + extract the official Node LTS for this machine into the
   *  app's data dir and put it on PATH (no admin / package manager).
   *  Streams progress via `onboarding.install.progress`; resolves with
   *  the installed version on success. */
  'onboarding.installNode': () => Promise<{ ok: boolean; version: string | null }>;
  /** Open a URL in the user's default browser. Used for the Node.js
   *  install fallback (the manual nodejs.org download). */
  'onboarding.openExternal': (args: { url: string }) => Promise<void>;
  /** Open a local file the chat links to (an absolute path). Documents, media
   *  and images open in their default app; anything that could run (scripts,
   *  apps, unknown types) and folders are only shown in the file manager. */
  'files.open': (args: { path: string }) => Promise<{ opened: 'app' | 'folder' }>;
  /** Show a linked local file in the file manager (Finder, File Explorer, the
   *  Linux file manager), whatever its type. Opens nothing. */
  'files.reveal': (args: { path: string }) => Promise<void>;
  /** Open a web address from a chat link in the Moxxy browser: main brings the
   *  main window forward and sends it `browser.showUrl`. Any window may ask, so
   *  the mini chat can too. Only http(s). */
  'browser.showUrl': (args: { url: string }) => Promise<void>;
  /** Run `moxxy vault set <NAME>_API_KEY` with the given secret piped
   *  on stdin, then call `provider.setActive` on the running session
   *  so the next turn picks it up without a relaunch. */
  'onboarding.saveProviderKey': (args: { provider: string; secret: string }) => Promise<void>;
  /** Returns how a provider authenticates so the wizard can pick the
   *  right UI affordance: a key field vs an OAuth button. */
  'onboarding.providerAuthKind': (args: { provider: string }) => Promise<'oauth' | 'api-key'>;
  /** Install + provision a non-bundled provider on demand: runs the CLI's
   *  headless `moxxy provision <provider>` (the API key was already stored via
   *  `saveProviderKey`), then restarts the runner so it discovers the freshly
   *  installed package and its boot activation makes the provider active. The
   *  slim kernel bundles ONLY the OAuth providers; every API-key provider
   *  (anthropic, openai, …) lives on npm and must be installed first, or
   *  `setActive` throws "Provider not registered". */
  'onboarding.provisionProvider': (args: { provider: string; model?: string }) => Promise<void>;

  // ---- Interactive provider sign-in (OAuth) ------------------------------
  /** Begin an interactive sign-in for `provider`, correlated by the
   *  renderer-supplied `loginId`. Spawns `moxxy login <provider>`, which opens
   *  the browser; the CLI streams progress via `provider.login.output` and —
   *  for out-of-band providers (claude-code) — asks for a pasted token /
   *  `code#state` via `provider.login.prompt`. Resolves once the subprocess is
   *  spawned; completion arrives as `provider.login.done`. Used by both the
   *  onboarding wizard and Settings → Providers. */
  'provider.login.start': (args: { loginId: string; provider: string }) => Promise<void>;
  /** Answer the current `provider.login.prompt` with one line (a pasted token,
   *  a `code#state`, or empty to take the browser branch). */
  'provider.login.answer': (args: { loginId: string; value: string }) => Promise<void>;
  /** Abort a running login (the sign-in modal was closed). No-op if it already
   *  finished. */
  'provider.login.cancel': (args: { loginId: string }) => Promise<void>;
  /** Sign out of an OAuth provider (an agent connection's account) by running
   *  `moxxy login logout <provider>`; afterwards every runner checks its agent
   *  CLIs again, so the new state reaches every client. A failed sign-out
   *  resolves with `ok: false` and the CLI's message. */
  'provider.logout': (args: { provider: string }) => Promise<{ readonly ok: boolean; readonly message: string }>;

  'desks.list': () => Promise<DesksOverview>;
  'desks.create': (args: { name: string; cwd: string }) => Promise<Desk>;
  'desks.remove': (args: { id: string }) => Promise<void>;
  'desks.setActive': (args: { id: string }) => Promise<void>;
  'desks.rename': (args: { id: string; name: string }) => Promise<Desk>;
  /** Open a native folder picker; resolves to the absolute path or null
   *  if the user cancelled. */
  'desks.pickFolder': () => Promise<string | null>;

  // ---- Sessions (multiple conversations per desk) ------------------------
  /** List a desk's sessions (defaults to the active desk). */
  'sessions.list': (args?: { deskId?: string }) => Promise<SessionsOverview>;
  /** Create a NEW session under a desk (defaults to the active desk) and
   *  spawn its runner. Unlike `session.newSession` (which destructively
   *  resets the CURRENT session in place), this adds another concurrent
   *  conversation. Name defaults to "Session N". Does not change the
   *  active session — call `sessions.setActive` to foreground it. */
  'sessions.create': (args?: { deskId?: string; name?: string }) => Promise<DeskSession>;
  /** Foreground a session: persists it as its desk's active session (and
   *  that desk as the active desk), spawns its runner if needed, and
   *  points the pool at it. */
  'sessions.setActive': (args: { id: string }) => Promise<void>;
  /** Delete a session: stop its runner, delete its persisted runner log
   *  and chat transcript. A desk always keeps >= 1 session — removing the
   *  last one seeds a fresh empty session in its place. */
  'sessions.remove': (args: { id: string }) => Promise<void>;
  'sessions.rename': (args: { id: string; name: string }) => Promise<DeskSession>;

  /** Returns the runner's SessionInfo snapshot for the workspace.
   *  Defaults to the active workspace. */
  'session.info': (args?: { workspaceId?: string }) => Promise<SessionInfo | null>;
  'computer.snapshot': (args: {workspaceId: string}) => Promise<{workspaceId: string; turns: ReadonlyArray<ComputerControlSnapshot>}>;
  'computer.control': (args: ComputerControlCommand & {workspaceId: string}) => Promise<void>;
  /** Issue a new turn. Defaults to the active workspace; pass a
   *  workspaceId to start a turn in a background workspace. Events
   *  stream back via 'runner.event' tagged with the same id. */
  'session.runTurn': (
    args: RunTurnArgs & { workspaceId?: string },
  ) => Promise<RunTurnResult>;
  /** Send a message to a chat: it runs at once when the chat is free and
   *  otherwise waits in the chat's queue in the host, in order, whoever runs
   *  the turn before it. */
  'session.enqueueTurn': (
    args: Omit<RunTurnArgs, 'visibility'> & { workspaceId?: string },
  ) => Promise<EnqueueTurnResult>;
  /** The messages waiting in a chat's queue, oldest first. */
  'session.queue': (args?: { workspaceId?: string }) => Promise<ReadonlyArray<QueuedTurn>>;
  /** Take one waiting message out of the queue. */
  'session.queue.remove': (args: { workspaceId?: string; id: string }) => Promise<void>;
  /** Move one waiting message to the front, so it runs next. */
  'session.queue.sendNext': (args: { workspaceId?: string; id: string }) => Promise<void>;
  // ---- Shared work (chats of a workspace doing one task) ----
  /** Every shared work, newest first; with `deskId`, that workspace's only. */
  'sharedWork.list': (args?: { deskId?: string }) => Promise<ReadonlyArray<SharedWork>>;
  /** Give a step not started yet to another chat of the workspace. */
  'sharedWork.assign': (args: { workId: string; stepId: string; chatId: string }) => Promise<SharedWork>;
  /** Reword a step not started yet. */
  'sharedWork.editStep': (args: { workId: string; stepId: string; title: string }) => Promise<SharedWork>;
  /** Send again the steps that failed or stopped; done steps keep their results. */
  'sharedWork.retry': (args: { workId: string; reviewed?: boolean }) => Promise<SharedWork>;
  'sharedWork.revise': (args: { workId: string; proposal: string }) => Promise<SharedWork>;
  'sharedWork.execute': (args: { workId: string; chatId: string }) => Promise<SharedWork>;
  /** Stop the work's waiting and running steps, and nothing else. */
  'sharedWork.stop': (args: { workId: string }) => Promise<SharedWork>;
  /** Live foreground work owned by the current driver. Persisted history is
   * intentionally excluded so a crashed turn cannot resurrect as running. */
  'session.activeTurn': (args?: { workspaceId?: string }) => Promise<ActiveTurnSnapshot>;
  /** Abort the named turn. Best-effort. */
  'session.abortTurn': (args: {
    workspaceId?: string;
    turnId: string;
  }) => Promise<void>;
  /** Switch the active provider. The vault must already hold the
   *  matching credential. */
  'session.setProvider': (args: {
    workspaceId?: string;
    provider: string;
  }) => Promise<void>;
  /** Switch the per-session model override. `null` means use the provider's
   *  default / runner-sticky model. Broadcasts `session.model.changed`. */
  'session.setModel': (args: {
    workspaceId?: string;
    model: string | null;
    contextWindow?: number | null;
  }) => Promise<void>;
  /** Switch the active mode. */
  'session.setMode': (args: { workspaceId?: string; mode: string }) => Promise<void>;
  /** Start a fresh conversation (the `/new` command): wipe the workspace's
   *  persisted runner session and restart it so the model context resets and
   *  doesn't resurrect on the next app launch. The renderer clears its own
   *  transcript separately. */
  'session.newSession': (args: { workspaceId?: string }) => Promise<void>;
  /** Toggle auto-approve ("yolo") for the workspace's session: when
   *  enabled, tool calls are allowed WITHOUT showing the approval sheet.
   *  Goal mode turns this on for hands-off autonomous runs. Belongs to the
   *  conversation: every client of it (a channel bot, the TUI) shares the
   *  switch and `session.autoApprove.changed` reports changes from any of
   *  them. On a runner without the shared switch it lives on the driver and
   *  the renderer re-applies it on connect. */
  'session.setAutoApprove': (args: {
    workspaceId?: string;
    enabled: boolean;
  }) => Promise<void>;
  /** Stop one work the agent of the workspace's conversation runs in the
   *  background (`SessionInfo.backgroundWork`); `false` when it runs no such
   *  work. Every client sees the list without it through `session.info.changed`. */
  'session.stopBackgroundWork': (args: { workspaceId?: string; workId: string }) => Promise<boolean>;
  /** Answer an open Question of the workspace's conversation. Questions are
   *  read from the conversation log, so every client of it shows the same one
   *  and the first answer closes it everywhere; a later answer rejects. */
  'session.shareEnv': (args: { workspaceId: string; questionId: string; value: string | null }) => Promise<void>;
  'session.answerQuestion': (args: {
    workspaceId?: string;
    questionId: string;
    answers: QuestionAnswers;
  }) => Promise<void>;
  /** Run a slash command on the workspace's runner. The runner returns
   *  a CommandOutput (text / session-action / noop / error) which the
   *  caller renders inline in the transcript. */
  'session.runCommand': (args: {
    workspaceId?: string;
    name: string;
    args: string;
  }) => Promise<{
    readonly kind: 'text' | 'session-action' | 'noop' | 'error';
    readonly text?: string;
    readonly action?: 'new' | 'clear' | 'exit';
    readonly notice?: string;
    readonly message?: string;
  }>;
  /** True when a voice transcribe can be served: the runner has an active
   *  transcriber plugin (e.g. local Whisper), OR stored Codex OAuth creds back
   *  the in-process fallback. UI uses this to enable/disable the mic button. */
  'session.hasTranscriber': () => Promise<boolean>;
  /** Cancel an in-flight generated speech request for interruption/barge-in. */
  'session.cancelSynthesis': (args: { workspaceId?: string; requestId: string }) => Promise<void>;
  /** True when the desktop's optional on-device voice package is
   *  complete on disk. */
  'voice.isLocalVoiceInstalled': () => Promise<boolean>;
  /** Install, enable and select the fixed first-party offline voice package, then
   *  restart desktop runners. Accepts no renderer-controlled package spec. */
  'voice.installLocalVoice': () => Promise<void>;
  /** Read the authenticated Gemini voice library through the main process. */
  'voice.listGeminiVoices': () => Promise<ReadonlyArray<GeminiVoiceInfo>>;
  /** Select cloud TTS and persist the chosen voice ID. */
  'voice.useGeminiTts': (args: { voiceId: string }) => Promise<void>;
  /** Select the offline voice. */
  'voice.useLocalVoice': () => Promise<void>;
  /** Read the active backend and the saved Gemini voice selection. */
  'voice.getSettings': () => Promise<{ backend: string | null; voiceId: string }>;
  /** Read whether speech is transcribed in the cloud or on this computer, and
   *  which transcriber the runner actually runs. Host-only. */
  'voice.getTranscription': () => Promise<TranscriptionSettings>;
  /** Download the chosen pinned model when it is missing (progress on
   *  `voice.transcription.changed`), then install, enable and select its fixed
   *  first-party transcriber, restart desktop runners and load the model. Goes
   *  back to the previous choice and rejects when it cannot start. */
  'voice.useLocalTranscription': (args: { model: LocalTranscriptionModelId }) => Promise<void>;
  /** Stop the model download of a running switch; the choice stays as it was.
   *  Does nothing once the download is done or when none runs. */
  'voice.cancelLocalTranscription': () => Promise<void>;
  /** Unselect the local transcriber and restart desktop runners (Cloud transcription). */
  'voice.useCloudTranscription': () => Promise<void>;
  /** Delete a downloaded model's files. Rejects while it is the chosen one. */
  'voice.removeLocalTranscriptionModel': (args: { model: LocalTranscriptionModelId }) => Promise<void>;
  /** Keep the local main renderer realtime while it owns an active Voice Mode
   * capture. Local desktop IPC only; no audio or workspace data crosses here. */
  'voice.setRealtimeCaptureActive': (args: { active: boolean }) => Promise<void>;
  /** Whether an OpenAI API key is saved for GPT-Live. Never returns
   *  credential material. Local desktop IPC only. */
  'voice.live.preflight': () => Promise<{ readonly authenticated: boolean }>;
  /** Exchange a renderer-created WebRTC offer for a GPT-Live call answer. The
   *  host pins the endpoint, API key, instructions and the workspace's chat
   *  history; the renderer only ever sees the SDP answer and call id. */
  'voice.live.start': (args: {
    readonly workspaceId: string;
    readonly sdp: string;
  }) => Promise<{ readonly sdp: string; readonly callId: string }>;
  /** Append one GPT-Live exchange (the user's transcribed speech and/or the
   *  model's spoken reply) to the workspace session as an ordinary turn, so the
   *  chat shows it and later agent turns see it. Runs no model and no tools. */
  'session.recordVoiceExchange': (args: {
    readonly workspaceId: string;
    readonly userText?: string;
    readonly assistantText?: string;
  }) => Promise<void>;
  /** Transcribe an audio blob to text. Routes to the runner's active
   *  transcriber first (offline local STT when a plugin like `stt-local` is
   *  active) and falls back to the in-process Codex transcriber when the runner
   *  has none. Audio must be base64-encoded; returns the recognised text.
   *  `workspaceId` targets a specific workspace's runner (defaults to active). */
  'session.transcribe': (args: {
    workspaceId?: string;
    audioBase64: string;
    mimeType?: string;
  }) => Promise<string>;
  /** Synthesize text to speech via the runner's active synthesizer. Returns
   *  base64 audio + its MIME type, or null when no synthesizer is active.
   *  `language` selects the matching local/remote voice when supported;
   *  `rate` is a bounded speaking-rate multiplier. `cache` asks to keep the
   *  clip on disk and hand it back next time instead of synthesizing again;
   *  only Gemini TTS keeps it (the read-aloud button sets it). */
  'session.synthesize': (args: {
    workspaceId?: string;
    requestId?: string;
    text: string;
    language?: string;
    rate?: number;
    voice?: string;
    cache?: boolean;
  }) => Promise<{ audioBase64: string; mimeType: string } | null>;
  /** How the read-aloud button should send a message: in parts of up to
   *  `partChars` characters, each kept on disk (Gemini TTS), or null to read
   *  sentence by sentence as before (the offline voice and every other synthesizer). */
  'session.readAloudPlan': (args?: { workspaceId?: string }) => Promise<{ partChars: number } | null>;
  /** Open a native file picker and return the absolute path the user
   *  chose. Null when cancelled. */
  'session.pickAttachment': () => Promise<string | null>;
  /** Persist a pasted/dropped image blob (the renderer can't write
   *  files) to a temp file the agent can read, and return it as a
   *  {@link PromptAttachment} ready to ship on the next turn. Rejects
   *  if the image exceeds the attachment size cap. */
  'session.saveImageAttachment': (args: {
    /** Base64-encoded image bytes (no `data:` prefix). */
    dataBase64: string;
    /** MIME type from the clipboard blob, e.g. `image/png`. */
    mediaType: string;
    /** Optional source filename; a friendly default is used otherwise. */
    name?: string;
  }) => Promise<PromptAttachment>;
  /** Persist the bytes of a dropped or pasted file (the renderer can't write
   *  files, and a path it named would not clear the provenance gate) to a
   *  temp file the agent can read. Rejects a file over the size limit. */
  'session.saveAttachment': (args: {
    /** Base64-encoded file bytes (no `data:` prefix). */
    dataBase64: string;
    /** The file's own name; its extension decides how it is read. */
    name: string;
  }) => Promise<PromptAttachment>;
  /** Why a path about to be staged cannot be attached, as a sentence for the
   *  person, or null when it can. Asked before staging, so a file the host
   *  would drop when the prompt is sent is refused where the person can see. */
  'session.checkAttachment': (args: {
    workspaceId?: string;
    path: string;
    name: string;
  }) => Promise<string | null>;
  /** Local desktop-only preview for staged image attachments. The host still
   *  provenance-gates the path before reading it; unauthorized, oversized, or
   *  non-image files return null. */
  'session.previewAttachment': (args: {
    workspaceId?: string;
    path: string;
    name: string;
  }) => Promise<ImageAttachmentPreview | null>;

  // ---- Workspace filesystem browsing ------------------------------------
  /** List one directory inside the workspace's cwd. Relative paths
   *  are resolved against the active desk's cwd; absolute paths must
   *  stay below the cwd or the call errors (no traversing out of the
   *  workspace). Returns entries sorted directories-first. */
  'workspace.listDir': (args: {
    workspaceId: string;
    path?: string;
  }) => Promise<{
    readonly cwd: string;
    readonly path: string;
    readonly entries: ReadonlyArray<{
      readonly name: string;
      readonly kind: 'file' | 'dir';
    }>;
  }>;
  /** Read a workspace file for the "Open" file viewer. Same cwd-scoping +
   *  symlink guard as `workspace.listDir`. Images, PDFs, and browser-decodable
   *  audio/video come back inline; text/code as UTF-8 (`kind:'text'`, head-excerpt +
   *  `truncated` past the cap). Binary-looking or very large files return
   *  `kind:'confirm'` (with `reason`) so the UI can ask before opening — pass
   *  `force: true` to then read it as text anyway. */
  'workspace.readFile': (args: {
    workspaceId: string;
    path: string;
    /** Bypass the binary/large `confirm` gate and decode as text. */
    force?: boolean;
  }) => Promise<{
    readonly path: string;
    readonly kind: 'text' | 'image' | 'pdf' | 'media' | 'confirm';
    readonly content: string;
    readonly truncated: boolean;
    /** Back-compat: true exactly when `kind === 'text'`. */
    readonly text: boolean;
    readonly byteLength: number;
    /** Set for image/PDF/media binary previews. */
    readonly mediaType?: string;
    readonly base64?: string;
    /** Set when `kind:'confirm'` — why the gate fired. */
    readonly reason?: 'binary' | 'large';
  }>;

  // ---- Git (Files-changed pane + diff viewer) ---------------------------
  /** Whether `workspaceId`'s cwd is inside a git work tree. Gates the
   *  "Files changed" dropdown entry. */
  'git.isRepo': (args: { workspaceId: string }) => Promise<boolean>;
  /** Changed files (porcelain): staged + unstaged + untracked, relative to the
   *  repo root, each with a two-letter status code. Empty when not a repo. */
  'git.status': (args: { workspaceId: string }) => Promise<
    ReadonlyArray<{ readonly path: string; readonly status: string }>
  >;
  /** Unified diff for one changed file (HEAD vs working tree; untracked files
   *  diff against /dev/null). Capped in size like `workspace.readFile`. */
  'git.diff': (args: { workspaceId: string; path: string }) => Promise<{
    readonly path: string;
    readonly diff: string;
    readonly truncated: boolean;
  }>;

  // ---- Agentic surfaces (terminal · browser; runner protocol v8) --------
  /** Available surface kinds + availability for `workspaceId`. Empty when no
   *  surface plugin is loaded (or the runner predates v8). */
  /**
   * The agent's browser, hosted as a real Chromium view in the main process.
   * The renderer attaches a `<webview>` and hands main its webContents id;
   * everything after that — CDP, tabs, navigation — is main's. No frames cross
   * this boundary, because the view is composited, not streamed.
   */
  'browser.registerTab': (args: {
    webContentsId: number;
    /** Echoes the id from a `browser.openTab` event, so main can settle the
     *  agent's pending `tabs:new` with the view the pane just created. */
    requestId?: string;
  }) => Promise<{ tabId: string }>;
  'browser.releaseTab': (args: { tabId: string }) => Promise<void>;
  'browser.listTabs': () => Promise<{
    tabs: ReadonlyArray<BrowserTabInfo>;
    activeTabId: string | null;
    control: BrowserControlState;
  }>;
  'browser.selectTab': (args: { tabId: string }) => Promise<void>;
  'browser.navigate': (args: { url: string; tabId?: string }) => Promise<{ url: string; tabId: string }>;
  'browser.history': (args: { action: 'back' | 'forward' | 'reload'; tabId?: string }) => Promise<void>;
  /** The pane reporting that the view it was asked to focus now has it. */
  'browser.confirmFocus': (args: { requestId: string }) => Promise<void>;
  /** The pane reporting that the agent's pointer reached where a `browser.cursor` frame sent it. */
  'browser.confirmCursor': (args: { requestId: string }) => Promise<void>;
  /** The person takes the browser over from the agent, or hands it back. */
  'browser.control': (args: { command: 'takeover' | 'resume' }) => Promise<void>;
  /** The user answered the pane's hand-off banner. */
  'browser.resolveHandoff': (args: { requestId: string; completed: boolean }) => Promise<void>;
  /** A picture of the tab as it stands, for the person to hand to the agent.
   *
   *  How the agent *reads* a page is not on this channel and never was needed
   *  here: perception goes host → agent tools directly. What the renderer wants
   *  is the thing a person can point at. */
  'browser.capture': (args: {
    tabId?: string;
    /** Crop to this rectangle, in CSS pixels of the page's own viewport. Omit
     *  for the whole visible page. */
    clip?: { x: number; y: number; width: number; height: number };
  }) => Promise<{ tabId: string; mediaType: string; base64: string }>;

  'surface.list': (args: { workspaceId: string }) => Promise<ReadonlyArray<SurfaceInfo>>;
  /** Open (or attach to the shared) surface instance; returns a catch-up
   *  snapshot. The runner then streams frames via the `surface.data` event. */
  'surface.open': (args: { workspaceId: string; kind: string }) => Promise<OpenSurfaceResult>;
  /** Relay a viewer input message (keystroke, mouse, navigate) to a surface. */
  'surface.input': (args: {
    workspaceId: string;
    surfaceId: string;
    message: SurfaceInputMessage;
  }) => Promise<void>;
  /** Resize an open surface's viewport. */
  'surface.resize': (args: {
    workspaceId: string;
    surfaceId: string;
    size: SurfaceSize;
  }) => Promise<void>;
  /** Detach an open surface instance. */
  'surface.close': (args: { workspaceId: string; surfaceId: string }) => Promise<void>;

  // ---- Chat transcript history (read from the authoritative session log) ----
  'chat.pending': (args: { workspaceId: string }) => Promise<readonly string[]>;
  'chat.endExchange': (args: { workspaceId: string; messageId: string }) => Promise<void>;
  'chat.context': (args: { workspaceId: string; sourceId: string }) => Promise<ReadonlyArray<ContextCandidate>>;
  /** Page the workspace's sole authoritative log. A connected runner serves
   *  its live log; during startup the desktop host reads the same validated
   *  JSONL directly. `before` is a `seq` cursor; the page is RAW events
   *  (including non-rendered events such as `assistant_chunk`), so the client
   *  projects rendered rows. Returns `null` only for an unknown/unreadable
   *  session. */
  'chat.loadHistory': (args: {
    workspaceId: string;
    before: number | null;
    limit: number;
  }) => Promise<{ events: ReadonlyArray<MoxxyEvent>; prevCursor: number | null } | null>;
  /** One slice of an attachment whose bytes a history page left out
   *  (`omittedBytes`): attachment `index` of event `seq`, from `offset`
   *  characters. Repeat with `offset += data.length` until `total`. Served by
   *  the runner, or from the persisted log while it starts. `null` for an
   *  unknown/unreadable session. */
  'chat.readAttachment': (args: {
    workspaceId: string;
    seq: number;
    index: number;
    offset: number;
  }) => Promise<{ data: string; total: number } | null>;
  /** The chat's photos, files and links, newest first, read from its whole
   *  log (not just the loaded page) through an index the host keeps beside it.
   *  `null` for an unknown/unreadable session. */
  'chat.media': (args: { workspaceId: string }) => Promise<ChatMediaLibrary | null>;
  /** A small copy of a library image, made once and kept. `null` when the
   *  item is gone or cannot be drawn small. */
  'chat.mediaThumbnail': (args: { workspaceId: string; id: string }) => Promise<ChatMediaImageData | null>;
  /** One slice of a library image's bytes from `offset` characters; repeat
   *  with `offset += data.length` until `total`. */
  'chat.readMediaImage': (args: {
    workspaceId: string;
    id: string;
    offset: number;
  }) => Promise<ChatMediaImageChunk | null>;
  /** Open a library file with its default app (only types that just view or
   *  play), or show it in the file manager. An attached copy is written out
   *  under the host's cache first. */
  'chat.openMediaFile': (args: { workspaceId: string; id: string }) => Promise<{ opened: 'app' | 'folder' }>;

  // Workflows
  'workflows.list': () => Promise<ReadonlyArray<WorkflowSummary>>;
  'workflows.approvals': (args: { workspaceId: string }) => Promise<ReadonlyArray<import('@moxxy/sdk').WorkflowApprovalItem>>;
  'workflows.decideApproval': (args: { workspaceId: string; id: string; choice: import('@moxxy/sdk').WorkflowApprovalChoice }) => Promise<void>;
  'workflows.revokeApproval': (args: { workspaceId: string; id: string }) => Promise<void>;
  'workflows.cancelApprovalRun': (args: { workspaceId: string; id: string }) => Promise<void>;
  'workflows.setEnabled': (args: { name: string; enabled: boolean }) => Promise<void>;
  'workflows.delete': (args: { name: string }) => Promise<void>;
  'workflows.run': (args: { name: string }) => Promise<WorkflowRun>;
  // Visual builder (phase 2). Resolve null/throw gracefully when the workflows
  // plugin (or the builder-capable host) is absent — the renderer feature-checks.
  /** Parse + validate a draft YAML without saving. */
  'workflows.validateDraft': (args: { yaml: string }) => Promise<WorkflowValidate>;
  /**
   * Persist a workflow from full YAML (create or overwrite). `previousName`
   * (the name the builder loaded) supports rename: when it differs from the
   * YAML's name, the old workflow file + entry are removed.
   */
  'workflows.save': (args: { yaml: string; previousName?: string }) => Promise<WorkflowSave>;
  /** Fetch one saved workflow as canonical YAML (null when unknown). */
  'workflows.getRun': (args: { name: string }) => Promise<WorkflowDetail | null>;
  /** Pin a workflow's triggered runs to a session (where they run + display),
   *  or pass `sessionId: null` to clear the pin (revert to fire-once across
   *  runners). The host loads the YAML, sets `targetSessionId`, and re-saves. */
  'workflows.setTargetSession': (args: { name: string; sessionId: string | null }) => Promise<WorkflowSummary | null>;
  /**
   * Answer a paused workflow's `awaitInput` question and resume the run (the
   * human-in-the-loop flow). `runId` comes from the `workflow_paused` plugin
   * event; `reply` is the operator's answer. Returns the (usually completed)
   * run result. Throws a coded error when the host predates the resume path.
   */
  'workflows.resume': (args: { runId: string; reply: string }) => Promise<WorkflowRun>;

  // Scheduler
  /** List every persisted scheduler entry (manual, skill-driven, workflow-driven).
   *  The host reads the scheduler store directly so it also sees schedules
   *  created by the agent's schedule_* tools. */
  'scheduler.list': () => Promise<ReadonlyArray<ScheduleSummary>>;
  /** Save a new schedule from the New schedule form. Rejects (`invalid-payload`)
   *  with the reason when it could never run (past moment, ended window, bad cron). */
  'scheduler.create': (args: ScheduleCreateInput) => Promise<ScheduleSummary>;
  /** Pause/resume an existing scheduler entry without rewriting its prompt. */
  'scheduler.setEnabled': (args: { id: string; enabled: boolean }) => Promise<ScheduleSummary | null>;
  /** Permanently remove an existing scheduler entry by id. */
  'scheduler.delete': (args: { id: string }) => Promise<SchedulerDeleteResult>;
  /** Reassign which session a schedule fires in (where its run runs + displays),
   *  or pass `sessionId: null` to clear the binding. Maps to the entry's stored
   *  `ownerSessionId`; the existing poller owner-gate routes the fire. */
  'scheduler.setTargetSession': (args: { id: string; sessionId: string | null }) => Promise<ScheduleSummary | null>;

  // Webhooks
  /** List every persisted webhook trigger. The host reads the shared webhooks
   *  store directly so it also sees triggers the agent's `webhook_*` tools
   *  created; verification secrets are redacted before crossing the boundary. */
  'webhooks.list': () => Promise<ReadonlyArray<WebhookSummary>>;
  /** Pause/resume an existing webhook trigger without rewriting its prompt. */
  'webhooks.setEnabled': (args: { id: string; enabled: boolean }) => Promise<WebhookSummary | null>;
  /** Permanently remove an existing webhook trigger by id. */
  'webhooks.delete': (args: { id: string }) => Promise<WebhookDeleteResult>;
  /** Reassign which session a webhook delivers to (where its run runs + displays),
   *  or pass `sessionId: null` to clear the binding. Maps to the trigger's stored
   *  `ownerSessionId`; the existing queue/drain routes the delivery. */
  'webhooks.setTargetSession': (args: { id: string; sessionId: string | null }) => Promise<WebhookSummary | null>;

  // ---- Communication channels (Slack / Telegram on dedicated runners) --
  /** Every runnable channel with its descriptor (config fields, webhook-url
   *  affordance) + live status (configured / running / requestUrl). */
  'channels.list': () => Promise<ReadonlyArray<ChannelEntry>>;
  /** Store a channel's secrets/settings in the vault (values keyed by
   *  ChannelConfigField.name). Returns the refreshed status (now configured). */
  'channels.saveConfig': (args: {
    channelId: string;
    values: Record<string, string>;
  }) => Promise<ChannelRuntimeStatus>;
  /** Start the channel on its own dedicated, isolated runner subprocess.
   *  Rejects if it isn't configured yet. Streams live updates via
   *  `channels.status`; resolves with the post-start status. */
  'channels.start': (args: { channelId: string }) => Promise<ChannelRuntimeStatus>;
  /** Stop the channel's dedicated-runner subprocess. */
  'channels.stop': (args: { channelId: string }) => Promise<ChannelRuntimeStatus>;
  /** Set the model a channel's bot runs (`provider::model`), or `null` for the
   *  default. Channel-scoped: never changes the global default. The running bot
   *  picks it up on its next turn. Rejects for channels without `supportsModel`. */
  'channels.setModel': (args: {
    channelId: string;
    model: string | null;
  }) => Promise<ChannelRuntimeStatus>;
  /** Open the bot's conversation as a live chat: the host attaches (never
   *  spawns) to the bot's own runner and returns the chat id every `session.*`
   *  / `chat.*` command takes as `workspaceId`. Works in every run mode; while
   *  the bot is down the chat shows its saved history and waits for it. */
  'channels.openChat': (args: { channelId: string }) => Promise<{ workspaceId: string }>;
  /** Choose how the bot runs: `manual`, `app` (starts with the desktop) or
   *  `background` (OS service, 24/7). Leaving `background` removes the service.
   *  Rejects for channels without `supportsBackground`. */
  'channels.setRunMode': (args: {
    channelId: string;
    mode: ChannelRunMode;
  }) => Promise<ChannelRuntimeStatus>;

  // ---- Desktop apps gallery (install lifecycle) ------------------------
  /** Current install state of an app's local assets. */
  'apps.status': (args: { appId: string }) => Promise<AppInstallStatus>;
  /** Download + install an app's local assets (e.g. the anonymizer's NER
   *  model). Streams `apps.install.progress`; resolves with the final status. */
  'apps.install': (args: { appId: string }) => Promise<AppInstallStatus>;
  /** Remove an app's installed local assets. */
  'apps.uninstall': (args: { appId: string }) => Promise<AppInstallStatus>;

  // ---- Document anonymizer (offline; the first app) --------------------
  /** Open a native picker scoped to anonymizable documents; returns the
   *  absolute path (remembered for authz) or null if cancelled. */
  'anonymizer.pickDocument': () => Promise<string | null>;
  /** Parse a user-picked / workspace document to plain text in main (reusing
   *  the attachment officeparser pipeline) so the renderer can redact it
   *  locally. The file is read ONLY if its provenance is authorized (picked or
   *  under a workspace cwd). No provider, no runner, no network. */
  'anonymizer.parseDocument': (args: { path: string }) => Promise<AnonymizerParseResult>;
  /** Parse a document the user DRAG-AND-DROPPED onto the anonymizer, from the
   *  base64 BYTES the renderer already holds (the dropped `File`'s contents) —
   *  NOT a path. The renderer legitimately has the dropped file's content, so
   *  this grants main no new authority: it extracts text from the supplied bytes
   *  (no fs read of a renderer-named path, no provider/runner/network). This is
   *  the safe alternative to taking a path, which a compromised renderer could
   *  forge to read an arbitrary file — exactly what the picker's provenance gate
   *  exists to prevent. Bounded size (see `ipcInputSchemas`). */
  'anonymizer.parseDocumentBytes': (args: {
    name: string;
    dataBase64: string;
  }) => Promise<AnonymizerParseResult>;
  /** Save renderer-produced redacted text to a user-chosen location via a
   *  native Save dialog. Main writes ONLY where the user pointed; returns the
   *  path or null if cancelled. */
  'anonymizer.saveRedacted': (args: {
    suggestedName: string;
    content: string;
  }) => Promise<string | null>;

  // Settings
  // Desktop preferences (separate from runner preferences).
  'prefs.read': () => Promise<DesktopPrefs>;
  'prefs.update': (patch: Partial<DesktopPrefs>) => Promise<DesktopPrefs>;

  // Focus-mode window control (from the floating widget back to main).
  // Returned by focus-window geometry calls so the renderer can keep any
  // collapsed reply preview on the inward-facing side of the tile.
  // Exported inline in the command map to keep the boundary compact.
  /** Toggle focus mode from trusted local desktop UI. This follows the same
   *  main-process controller path as the app menu, tray menu, and global
   *  shortcut. Local desktop IPC only. */
  'focus.toggle': () => Promise<void>;
  /** Which of the app's windows has the keyboard, so the renderer can tell a
   *  chat being read from one that needs a chime or a banner. Local desktop
   *  IPC only. */
  'window.presence': () => Promise<AppPresence>;
  'focus.close': () => Promise<void>;
  'focus.restoreMain': () => Promise<void>;
  /** Resize the focus window. Keeps the nearer screen edge pinned so the
   *  widget stays in its corner as it expands. `resizable` toggles OS
   *  edge-resize grabs — on for the mini-text panel (so the user can drag
   *  it bigger), off for the small inactive tile / active pill. */
  'focus.resize': (args: {
    width: number;
    height: number;
    resizable?: boolean;
    /** Keep character chrome fixed while transient content grows above it. */
    verticalAnchor?: FocusVerticalAnchor;
  }) => Promise<{ horizontalAnchor: 'left' | 'right' } | null>;
  /** Move the focus window by a renderer-measured pointer delta. */
  'focus.moveBy': (args: {
    dx: number;
    dy: number;
  }) => Promise<{ horizontalAnchor: 'left' | 'right' } | null>;
  /** Start a native focus-tile drag session at a global screen point. The host
   *  captures the current BrowserWindow bounds so later dragMove calls can set
   *  absolute target bounds instead of accumulating stale renderer deltas. */
  'focus.dragStart': (args: {
    screenX: number;
    screenY: number;
  }) => Promise<{ horizontalAnchor: 'left' | 'right' } | null>;
  /** Move the focus window to the current global pointer position relative to
   *  the captured dragStart origin. Local desktop IPC only. */
  'focus.dragMove': (args: {
    screenX: number;
    screenY: number;
  }) => Promise<{ horizontalAnchor: 'left' | 'right' } | null>;
  /** End the host-side focus-tile drag session. */
  'focus.dragEnd': () => Promise<void>;

  /** Provider list for the given workspace (defaults to active). */
  'settings.providers': (args?: { workspaceId?: string }) => Promise<ReadonlyArray<ProviderEntry>>;
  /** Enable/disable a provider on the runner (persists across restarts).
   *  Disabling the ACTIVE provider is refused with a clear error. */
  'settings.providerSetEnabled': (args: {
    workspaceId?: string;
    name: string;
    enabled: boolean;
  }) => Promise<void>;
  /** Patch a stored (runtime-registered) provider's config — live registry
   *  re-register + unified-config persist (plugins.provider.items). Built-ins are not configurable. */
  'settings.providerConfigure': (args: {
    workspaceId?: string;
    name: string;
    patch: { baseURL?: string; defaultModel?: string; envVar?: string };
  }) => Promise<void>;
  /** Re-probe every provider's credentials on the runner so a key just saved
   *  via `settings.vaultSet` flips readiness without a restart. */
  'settings.providerRefreshReady': (args?: { workspaceId?: string }) => Promise<void>;
  /** Set the session's reasoning/thinking effort live on the runner — maps onto
   *  `config.context.reasoning` (the proven CLI path). `off` clears it.
   *  Session-scoped (not per-provider); honored only by models that advertise
   *  `supportsReasoning`. Throws a coded error against a pre-v9 runner. */
  'settings.setReasoning': (args: {
    workspaceId?: string;
    effort: ReasoningEffort;
  }) => Promise<void>;
  /** Switch the session to the provider's faster, pricier tier (OpenAI fast
   *  mode) on the runner. Read the current value from `session.info().fast`.
   *  Throws a coded error against a pre-v24 runner. */
  'settings.setFast': (args: { workspaceId?: string; enabled: boolean }) => Promise<void>;
  /** What a new conversation starts with, read from the config every surface shares. */
  'settings.modelDefaults': () => Promise<StoredModelDefaults>;
  /** Save it. Conversations already open keep what they run on. */
  'settings.setModelDefaults': (args: ModelDefaultsChange) => Promise<void>;
  /** Hit the provider's /v1/models endpoint and return the model ids
   *  it advertises. Useful for admin-registered providers whose
   *  stored provider entry didn't enumerate models upfront. */
  'settings.fetchProviderModels': (args: { provider: string }) => Promise<ReadonlyArray<string>>;
  /** Lists every provider the user could realistically pick from during
   *  onboarding — built-ins (anthropic, openai, the coding agents) plus the stored vendors in the unified config
   *  (plugins.provider.items) — each tagged agent or api. */
  'settings.providerCatalog': () => Promise<ReadonlyArray<ProviderCatalogEntry>>;
  /** Subset of providers that the user added via `provider_add` — the
   *  ones for which live /v1/models fetching is wired. */
  'settings.adminProviders': () => Promise<ReadonlyArray<string>>;
  /** Check every agent connection's CLI now, asking the registry again; the
   *  new state arrives in each runner's info (`ProviderEntry.agentCli`). */
  'agents.check': (args?: { workspaceId?: string }) => Promise<void>;
  /** Install the CLI behind an agent connection with the vendor's installer,
   *  or update it with its own command, on this computer. Lines and progress
   *  stream as `agents.progress`. An update is refused while any turn runs. */
  'agents.run': (args: { provider: string; action: AgentCliAction }) => Promise<AgentCliRunResult>;
  /** The chat's agent's own MCP servers that Moxxy also has, and which copy new chats use; null when the chat's agent has none of its own. */
  'settings.mcpSources': (args?: { workspaceId?: string }) => Promise<McpSourcesView | null>;
  /** Pick Moxxy's copy or the agent's own of one MCP server for new chats with any agent. */
  'settings.mcpSetSource': (args: { workspaceId?: string; name: string; source: McpEntrySource }) => Promise<void>;
  /** Connect to a saved Moxxy MCP entry once and count its tools. */
  'settings.mcpTestServer': (args: { workspaceId?: string; name: string }) => Promise<McpEntryTest>;
  /** Add the MCP servers in a pasted config or URL; each is tested and saved apart, its secrets kept in the vault. */
  'settings.mcpAddServers': (args: { workspaceId?: string; text: string }) => Promise<
    ReadonlyArray<{ readonly name: string; readonly ok: true; readonly toolCount: number } | { readonly name: string; readonly ok: false; readonly error: string }>
  >;
  'settings.mcpGenerate': (args: { workspaceId: string; taskId: string; description: string }) => Promise<
    ReadonlyArray<{ readonly name: string; readonly ok: true; readonly toolCount: number; readonly needsReconnect?: boolean }>
  >;
  'settings.mcpCancelGenerate': (args: { taskId: string }) => Promise<void>;
  'settings.mcpServers': (args?: { workspaceId?: string }) => Promise<ReadonlyArray<McpServerEntry>>;
  'settings.mcpToggle': (args: {
    workspaceId?: string;
    name: string;
    enabled: boolean;
  }) => Promise<void>;
  /** Vault entries are global per-user — no workspaceId. */
  'account.syncKey': (args: { name: import('./account-sync.js').SyncKeyName; value: string | null; token: string }) => Promise<void>;
  'account.setKeySync': (args: { enabled: boolean; token: string }) => Promise<void>;
  'account.sync': (args: { action: import('./account-sync.js').SyncAction; token: string }) => Promise<number>;
  'settings.vaultEntries': () => Promise<ReadonlyArray<VaultEntryName>>;
  /** Store (or overwrite) a vault secret. Value is encrypted at rest. */
  'settings.vaultSet': (args: { name: string; value: string }) => Promise<void>;
  /** Delete a vault secret by name. */
  'settings.vaultDelete': (args: { name: string }) => Promise<void>;
  /** Skills under ~/.moxxy/skills are global per-user — no workspaceId. */
  /** The global skills plus those of one workspace's folder (the active workspace without an id). */
  'settings.skills': (args?: { workspaceId?: string }) => Promise<ReadonlyArray<SkillFile>>;
  /** Whether Moxxy also loads the skills in `~/.claude/skills` and `~/.agents/skills` (config `skills.includeHomeFolders`). */
  'settings.skillHomeFolders': () => Promise<boolean>;
  /** Save that choice; the running conversations restart and resume so they load the new set. */
  'settings.setSkillHomeFolders': (args: { enabled: boolean }) => Promise<void>;
  'settings.readSkill': (args: {
    name: string;
    source?: SkillSource;
    scope?: 'workspace';
    workspaceId?: string;
  }) => Promise<string>;
  'settings.writeSkill': (args: { name: string; body: string }) => Promise<void>;
  'settings.deleteSkill': (args: { name: string }) => Promise<void>;
}

/** Names of every command, derived. */
export type IpcCommandName = keyof IpcCommands;
