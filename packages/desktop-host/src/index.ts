/**
 * Public surface of the desktop main-process host. The @moxxy/desktop
 * app's thin `electron/main/index.ts` entry wires these together; the
 * rest of the host (stores, the IPC handler bodies, the runner internals)
 * stays encapsulated behind this barrel.
 */

export { RunnerPool, UNBOUND_ID } from './runner-pool.js';
export { initialRunnerTarget } from './initial-runner.js';
export { bindWindow, registerIpcHandlers } from './ipc.js';
export { autostartConfiguredChannels } from './ipc/channels.js';
export { sendEvent } from './send-event.js';
export { ElectronCommandBus } from './bus/electron-bus.js';
export { EventBus } from './event-bus.js';
export { type UpdateConfig } from './ipc/update.js';
export { preferredCliEntry } from './cli-resolver.js';
export {
  repairSeededPluginManifest,
  seedPluginsFromResources,
  type SeedManifestRepairResult,
  type SeedPluginsResult,
} from './seed-plugins.js';
export { seedModelsFromResources, type SeedModelsResult } from './seed-models.js';
export { adoptSeededLocalVoice, migrateLocalVoiceChoice, removeRetiredVoices } from './local-voice.js';
export { activateManagedNode } from './node-manager.js';
export { activateRuntimes, bundledRuntimesReady, prepareBundledRuntimes } from './seed-runtimes.js';
export { findNpm, npmRegistry } from './component-update.js';
export { getCliVersion } from './installer.js';
export { prepareInstalledApp, StartupSetup, type PrepareInstalledAppOptions } from './startup-setup/index.js';
export { appBundleOf, applyShellUpdate, prepareMacAppUpdate } from './shell-update/index.js';
export { ensureDesktopVaultKey } from './vault-key.js';
export {
  cwdForSession,
  defaultWorkspaceRegistryPath,
  DeskStore,
  MOXXY_WORKSPACE_COLOR,
  MOXXY_WORKSPACE_ID,
  MOXXY_WORKSPACE_NAME,
  WorkspaceRegistry,
  type WorkspaceSessionSource,
} from './desks.js';
export { readPrefs, updatePrefs } from './prefs.js';
export { startAnalytics } from './telemetry/analytics.js';
export { recordInstallResult } from './telemetry/observe.js';
export { noteAppQuitting, recordCrash, recordRendererExit, recordUncaughtError, startErrorReports } from './telemetry/error-reports.js';
export { sweepStaleSockets } from './sweep-sockets.js';
export { watchSessionsForChanges } from './sessions-watcher.js';
export {
  bindMainWindowFocusDismissal,
  bindMainWindowMinimize,
  beginFocusWindowDrag,
  closeFocusWindow,
  endFocusWindowDrag,
  moveFocusWindowDrag,
  moveFocusWindowBy,
  resizeFocusWindow,
  showFocusWindow,
  toggleFocusWindow,
  isFocusOpen,
  openFocusWindow,
  type FocusWindowPlacement,
} from './focus-window.js';
export { appPresence, type PresenceWindow } from './app-presence.js';
export {
  createFocusModeController,
  type FocusModeController,
  type FocusModeControllerDeps,
  type FocusModeMainWindow,
} from './focus-mode-controller.js';
export {
  installContentSecurityPolicy,
  installMediaPermissions,
  lockDownNavigation,
  isSafeExternalUrl,
  opensInBrowser,
  clerkFrontendApiHost,
  clerkCspHostSources,
  clerkAccountPortalHost,
  installAccountPortalRecovery,
} from './security.js';
export {
  startLoopbackServer,
  DEFAULT_LOOPBACK_PORTS,
  type LoopbackServer,
  type LoopbackServerOptions,
} from './loopback-server.js';
export { installAppAssetProtocol, APP_ASSET_SCHEME } from './apps/assets-protocol.js';
export {
  DESKTOP_APP_HOST,
  generateSelfSignedCert,
  loadOrCreateSelfSignedCert,
  isTrustedLoopbackCert,
  isTrustedLoopbackCertByHost,
  type SelfSignedCert,
} from './self-signed-cert.js';

// The agent's browser: a real Chromium view this window composites, driven by
// CDP. See @moxxy/plugin-browser's page/host.ts for why there is no frame pipeline.
export { BrowserHost, BROWSER_PARTITION, type HostWebContents, type HostReply } from '@moxxy/plugin-browser/host';
export { BrowserBridge, type BridgeAddress } from './browser/bridge.js';
export { routeGuestPopups } from './browser/popups.js';
export { setRunnerExtraEnv } from './runner-env.js';
