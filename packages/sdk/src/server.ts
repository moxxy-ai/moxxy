/**
 * Node-runtime-only surface of @moxxy/sdk.
 *
 * Importing `@moxxy/sdk/server` pulls in the value helpers that statically
 * depend on Node builtins (`node:child_process`, `node:fs`, `node:os`,
 * `node:http`, `node:crypto`, `node:path`). The MAIN barrel (`@moxxy/sdk`) is
 * deliberately kept free of these so a browser/React-Native bundle can value-
 * import from it (and from `@moxxy/sdk/tool-display`) without dragging a Node
 * builtin into the bundle — Metro cannot polyfill `node:child_process`.
 *
 * Node-side consumers (cli, runner, desktop-host, channel/oauth/webhooks
 * plugins, …) import these helpers from here. The corresponding *type* exports
 * (e.g. `TunnelHandle`, `WriteFileAtomicOptions`, `ChannelTokenOptions`) remain
 * on the main barrel because types are erased at build time and never reach a
 * bundle.
 */

export {
  writeFileAtomic,
  writeFileAtomicSync,
  writeSignedNetworkCacheAtomic,
  writeBoundedDataCacheAtomic,
  writeBoundedNetworkCacheAtomicSync,
  moxxyHome,
  moxxyPath,
  ensurePrivateDir,
  ensurePrivateFile,
  pruneStaleTempFiles,
  PRIVATE_DIR_MODE,
  PRIVATE_FILE_MODE,
} from './fs-utils.js';
// The local OS account as a Principal (node:os). The type and its pure helpers
// ride the main barrel.
export { resolveOsPrincipal } from './principal-os.js';
// Outbound proxy support for global `fetch` (dynamic `undici` import). Node-only.
export {
  installEgressProxy,
  readProxyEnv,
  parseNoProxy,
  shouldBypassProxy,
  redactProxyUrl,
  hasProxy,
} from './egress.js';
// Where a project ends on the disk, and whether a path leads out of it.
export { isInsideFolder, leadsInto, projectFolder, repositoryRoot, staysInFolder } from './project-folder.js';
// The UTF-8 character type a GUI-launched process lacks (read from process.env).
export { utf8Locale } from './locale.js';
// Cross-process "fire exactly once" lock (node:fs). Value lives here; its
// options type is re-exported from the main barrel like other erased types.
export { CrossProcessFireLock } from './cross-process-lock.js';
// Hold `<file>.lock` while a file shared by several processes is read, changed and written.
export { withFileLock } from './file-lock.js';
export { readRequestBody, bearerTokenMatches } from './http-utils.js';
export { fetchNpmLatest, type FetchNpmLatestOptions } from './npm-registry.js';
// Stop a child and everything it started (process group / taskkill /T).
export { killTree } from './process-tree.js';
// PowerShell, taskkill and Explorer by their whole path.
export { installedProgram, windowsExplorer, windowsPowerShell, windowsTaskkill } from './windows-programs.js';
// Dedicated-channel run-status file: a channel publishes readiness + its public
// ingest URL so the desktop "Channels" supervisor can observe it out-of-process
// (node:fs). The `ChannelRunStatus` *type* rides the main barrel like the others.
export {
  channelStatusPath,
  writeChannelStatus,
  readChannelStatus,
  clearChannelStatus,
} from './channel-status.js';
// Process-independent control of dedicated channel runners (start detached,
// discover via status files, stop) — shared by the TUI `/channels` panel and the
// `moxxy channels start|stop|status` subcommands (node:child_process + node:fs).
export {
  spawnDedicatedChannel,
  isPidAlive,
  liveChannelStatus,
  listLiveChannelStatuses,
  stopDedicatedChannel,
} from './channel-control.js';
export {
  resolveChannelToken,
  rotateChannelToken,
  bearerGuard,
  encodeWsBearerProtocol,
  tokenFromWsProtocolHeader,
  MOXXY_WS_SUBPROTOCOL,
  MOXXY_WS_BEARER_PROTOCOL_PREFIX,
} from './channel-auth.js';
export {
  execExecutableTargetSync,
  executableCandidates,
  findExecutable,
  resolveExecutableTarget,
  spawnExecutableTarget,
  type ExecutableSearchOptions,
  type ExecutableTarget,
  type SafeExecFileSyncOptions,
  type SafeSpawnOptions,
} from './process-invocation.js';
