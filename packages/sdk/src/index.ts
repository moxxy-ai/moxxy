export type {
  EventId,
  TurnId,
  ToolCallId,
  SessionId,
  PluginId,
  SkillId,
} from './ids.js';
export { asEventId, asTurnId, asToolCallId, asSessionId, asPluginId, asSkillId } from './ids.js';

export type {
  EventBase,
  EventSource,
  MoxxyEvent,
  MoxxyEventType,
  MoxxyEventOfType,
  EmittedEvent,
  UserPromptEvent,
  UserPromptAttachment,
  TriggerOrigin,
  AssistantChunkEvent,
  AssistantMessageEvent,
  ReasoningChunkEvent,
  ReasoningMessageEvent,
  ReasoningReplayItem,
  ToolCallRequestedEvent,
  ToolCallApprovedEvent,
  ToolCallDeniedEvent,
  ToolResultEvent,
  SkillInvokedEvent,
  SkillCreatedEvent,
  PluginRegisteredEvent,
  PluginUnregisteredEvent,
  ModeIterationEvent,
  CompactionEvent,
  ElisionEvent,
  ProviderRequestEvent,
  ProviderResponseEvent,
  ProviderCallTiming,
  ErrorEvent,
  AbortEvent,
  PluginEvent,
} from './events.js';

export type { EventLogReader } from './log.js';
export {
  computerControlStateSchema, computerControlOwnerSchema,
  computerControlCommandSchema, computerControlSnapshotSchema,
  computerApprovalFocusSchema, type ComputerApprovalFocus,
  computerCursorPhaseSchema, computerCursorSchema, computerTargetSchema,
} from './computer-control.js';
export type {
  ComputerControlState, ComputerControlCommand, ComputerControlSnapshot, ComputerControlService,
  ComputerCursor, ComputerTarget,
} from './computer-control.js';

// Identity. The type + pure helpers ride the main barrel; the OS resolver needs
// `node:os` and is exported from `@moxxy/sdk/server`.
export type { Principal } from './principal.js';
export { samePrincipal, formatPrincipal } from './principal.js';

export { verifyEd25519 } from './signature.js';

export { TOOL_ICONS, isToolIcon, type ToolIcon } from './tool-icon.js';

export type {
  AuditExporterDef,
  AuditExportBatch,
  AuditExportContext,
  AuditExportResource,
} from './audit-export.js';
export { defineAuditExporter } from './audit-export.js';

// Audit trail: the tamper-evident receipt, distinct from the event log.
export type {
  AuditAction,
  AuditRecord,
  AuditSinkDef,
  AuditSinkScope,
  AuditSinkSession,
  UnchainedAuditRecord,
} from './audit.js';
export { defineAuditSink, auditActionOf } from './audit.js';

// Where a named secret comes from (external store instead of the local vault).
export type {
  SecretProviderDef,
  SecretProviderScope,
  SecretProviderSession,
} from './secret-provider.js';
export { defineSecretProvider, hostCredentialName } from './secret-provider.js';

// Secret redaction for anything leaving the process.
export {
  isSecretKey,
  redactSecrets,
  redactSecretText,
  REDACTED_PLACEHOLDER,
} from './redact.js';

export type {
  RunTurnOptions,
  SessionLogReader,
  SessionLike,
  SessionInfo,
  GovernanceInfo,
  ProviderInfo,
  ToolInfo,
  SkillInfo,
  CommandInfo,
  CredentialResolver,
  McpAddServerEntry,
  McpAdminView,
  McpEntryTest,
  McpServerStatusView,
  ProviderAdminView,
  ProviderConfigurePatch,
  WorkflowsView,
  WorkflowSummaryView,
  WorkflowRunView,
  WorkflowValidateView,
  WorkflowSaveView,
  PluginsAdminView,
  InstallablePluginView,
  LoadedPluginView,
  CategoryView,
  CategoryItemView,
  ProviderSetupView,
  ProviderConnectIo,
} from './session-like.js';

export type {
  ClientChromeSlot,
  ClientChromeTone,
  ClientChromeContribution,
  ClientChromeItem,
} from './client-chrome.js';

export {
  AUTO_APPROVE_PLUGIN_ID,
  AUTO_APPROVE_SUBTYPE,
  AUTO_APPROVE_RESTORED_SUBTYPE,
  autoApproveFromAgent,
  autoApproveFromEvents,
  autoApproveRecorded,
  autoApproveSwitch,
} from './auto-approve.js';

export {
  WORKING_DIRECTORY_PLUGIN_ID,
  WORKING_DIRECTORY_SUBTYPE,
  workingDirectoryFromEvents,
  workingDirectoryNote,
  workingDirectoryOf,
  workingDirectorySwitch,
} from './working-directory.js';

export {
  QUESTION_PLUGIN_ID,
  QUESTION_ASKED,
  QUESTION_RESOLVED,
  QUESTION_CLOSED_AGENT_WENT_ON,
  QUESTION_CLOSED_NEW_MESSAGE,
  questionCloseNote,
  questionOptionSchema,
  questionItemSchema,
  envShareNameSchema,
  questionAnswerSchema,
  questionAnswersSchema,
  questionRecord,
  openQuestionsFromEvents,
  questionAnswersProblem,
  describeQuestionAnswers,
  questionAnswerDisplay,
} from './question.js';
export type {
  QuestionOption,
  QuestionItem,
  QuestionAnswer,
  QuestionAnswers,
  QuestionCloseNote,
  QuestionAskOptions,
  QuestionOutcome,
  QuestionRecord,
  OpenQuestion,
  QuestionAsker,
  SessionQuestions,
} from './question.js';
export { emptyDraft, chooseOption, typeOwnAnswer, draftAnswers } from './question-draft.js';
export type { QuestionDraft } from './question-draft.js';

export type {
  ClientSession,
  ProvidersClientView,
  ModesClientView,
  ToolsClientView,
  CommandsClientView,
  SkillsClientView,
  AgentsClientView,
  TranscribersClientView,
  SynthesizersClientView,
  RequirementsClientView,
  PermissionsClientView,
} from './client-session.js';

export type {
  PermissionMode,
  PermissionDecision,
  PermissionRule,
  PendingToolCall,
  PermissionContext,
  PermissionResolver,
  StandingAllowRule,
} from './permission.js';

export type {
  ToolContext,
  ToolDef,
  HostedTool,
  ToolImageResult,
  ToolCompactPresentation,
  BrokeredFs,
  BrokeredStat,
  BrokeredFetch,
  BrokeredFetchInit,
  BrokeredFetchResponse,
  BrokeredExec,
  BrokeredExecOpts,
  BrokeredExecResult,
} from './tool.js';

export type {
  FsCapability,
  NetCapability,
  CapabilitySpec,
  IsolationStrength,
  ToolIsolationSpec,
  IsolatedToolCall,
  Isolator,
  HandlerModuleRef,
} from './isolation.js';
export { ISOLATION_RANK, aggregateCapabilitySpecs } from './isolation.js';

export { FIRST_PARTY_PLUGIN_SCOPE, isFirstPartyPackage } from './first-party.js';

export type {
  SubagentSpec,
  SubagentResult,
  SubagentSpawner,
  SubagentContinueArgs,
} from './subagent.js';


export type {
  ContentBlock,
  ProviderMessage,
  ProviderRequest,
  ReasoningEffort,
  ProviderEvent,
  CacheHint,
  TokenUsage,
  ModelDescriptor,
  LLMProvider,
  ProviderDef,
  McpEntrySource,
  McpSourceChoice,
  McpSourcesView,
  ProviderKeyValidation,
  ProviderVault,
  ProviderAuthContext,
  ProviderHostContext,
  ProviderCredentialContext,
  ProviderOAuthResult,
  ProviderOAuthStatus,
  ProviderAuthDescriptor,
  AgentCliState,
  AgentCliOrigin,
  AgentCliReport,
  ProviderAgentCli,
} from './provider.js';
export type {
  AgentStepRequest,
  AgentStepHost,
  AgentTurnStart,
  AgentActivity,
  AgentBackgroundWork,
  AgentScheduledWakeup,
  AgentWorkEnd,
  AgentStepEvent,
  AgentGoalStatus,
  AgentOwnModes,
  AgentToolCall,
  AgentToolOutcome,
  AgentApprovalRequest,
  AgentApprovalDecision,
} from './provider.js';
export { startingModel } from './starting-model.js';
export {
  ACCOUNT_LIMIT_NEAR_PERCENT,
  AGENT_ACCOUNT_LIMIT_SUBTYPE,
  accountLimitInForce,
  accountLimitOfEvent,
  recordedAccountLimit,
  sameAccountLimit,
  withKnownReset,
  type AgentAccountLimit,
  type RecordedAccountLimit,
} from './agent-account-limit.js';
export {
  AGENT_CONTEXT_WINDOW_SUBTYPE,
  contextWindowOfEvent,
  isContextWindowSize,
  recordedContextWindows,
  withRecordedContextWindows,
  type RecordedContextWindow,
} from './agent-context-window.js';
export { AGENT_NO_REPLY_SUBTYPE, AGENT_NO_REPLY_TEXT, isAgentNoReplyEvent } from './agent-no-reply.js';
export {
  AGENT_BACKGROUND_WORK_ENDED_SUBTYPE,
  AGENT_BACKGROUND_WORK_SUBTYPE,
  AGENT_WORK_OUTPUT_LIMIT,
  SUBAGENT_MESSAGE_SUBTYPE,
  agentActivityRecord,
  isAgentWorkEvent,
  isSubagentEvent,
  type AgentActivityRecord,
  type SubagentNames,
} from './agent-work.js';
export { AGENT_CONNECTION_PLUGIN_ID, AGENT_GOAL_SUBTYPE, AGENT_SESSION_SUBTYPE, GOAL_MODE_PLUGIN_ID, SUBAGENTS_PLUGIN_ID, agentSessionFromEvents, isGoalMetEvent } from './agent-step.js';
export {
  conversationTurns,
  EARLIER_CONVERSATION_CHARS,
  renderEarlierConversation,
  renderMissedTurns,
  searchConversation,
  type ConversationMatch,
  type ConversationTurn,
} from './conversation-history.js';
export {
  encodeLoginAuthUrl,
  decodeLoginAuthUrl,
  encodeLoginPrompt,
  decodeLoginPrompt,
  createLoginStreamScanner,
} from './provider-login-bridge.js';
export type { LoginPromptRequest, LoginStreamItem } from './provider-login-bridge.js';
export type { CacheStrategyDef, CacheStrategyContext } from './cache-strategy.js';
export type {
  DiffLine,
  DiffHunk,
  DiffRow,
  FileDiffDisplay,
  AnsweredQuestion,
  QuestionAnswerDisplay,
  ListedStep,
  StepListDisplay,
  StepStatus,
  ToolDisplay,
  ToolDisplayResult,
  ToolImage,
} from './tool-display.js';
export {
  isToolDisplayResult,
  isToolDisplay,
  isFileDiffDisplay,
  isQuestionAnswerDisplay,
  isStepListDisplay,
  stepStatusOf,
  stepsFromTodos,
  stepListOutput,
  stepListProgress,
  stepsAllDone,
  questionAnswerLines,
  fileDiffSummary,
  fileDiffVerb,
  diffGutterNo,
  toDiffRows,
  toolImagesOf,
  imageToolOutput,
} from './tool-display.js';
export { fileDiffFromText, fileDiffFromPatch, parseUnifiedDiff, diffPathIn, type PatchHunk } from './file-diff.js';
export { agentComputerUseOf, type AgentComputerUse } from './agent-computer-use.js';
export { toolOutputForModel, type ToolOutputForModel, type ToolImageBlock } from './tool-output.js';
export {
  WORKING_SCREENSHOTS_PLUGIN_ID,
  TURN_SETTLED_SUBTYPE,
  WORKING_RETENTION,
  isWorkingScreenshot,
  isTurnSettled,
  workingScreenshotFates,
  closedScreenshotText,
  type WorkingScreenshotFates,
} from './working-screenshots.js';
export type {
  ViewNode,
  ViewAction,
  ViewDoc,
  ViewParseError,
  ViewParseResult,
  AttrType,
  AttrSpec,
  ViewTagSpec,
  ViewRendererDef,
} from './view-renderer.js';
export { VIEW_PRIMITIVES, VIEW_COMPONENTS, DEFAULT_VIEW_TAGS, isSafeViewUrl, countNodes } from './view-renderer.js';
export type { TunnelProviderDef, TunnelHandle, TunnelOpenOptions } from './tunnel.js';
export type {
  EventStoreDef,
  EventStoreSession,
  EventStoreScope,
  EventLogLike,
  EventPage,
  SessionMeta,
  SessionSource,
} from './event-store.js';
export { SESSION_SOURCES } from './event-store.js';
export type {
  ReflectorDef,
  ReflectContext,
  ReflectionProposal,
} from './reflector.js';
// Node-runtime helpers (writeFileAtomic*, moxxyHome/moxxyPath,
// readRequestBody/bearerTokenMatches, channel-auth) are exported from the
// './server' subpath, NOT the main barrel — they statically reach node:*
// builtins and would break a browser/RN bundle. See ./server.ts.
export {
  isRetryableError,
  toFriendlyError,
  zodToJsonSchema,
  estimateTextTokens,
  type StopReason,
} from './provider-utils.js';
export {
  resolveProviderTools,
  type ResolvedProviderTools,
} from './provider-tool-utils.js';
export type {
  BoundedNetworkCacheOptions,
  SignedNetworkCacheEnvelope,
  SignedNetworkCacheOptions,
  WriteFileAtomicOptions,
} from './fs-utils.js';
export type {
  EgressProxySettings,
  EgressStatus,
  InstallEgressProxyOptions,
} from './egress.js';
export type { ChannelRunStatus } from './channel-status.js';
export type { CrossProcessFireLock, CrossProcessFireLockOptions } from './cross-process-lock.js';
export { createMutex, type Mutex } from './mutex.js';
export { waitFor, wakeAfter, type WaitForOptions, type WaitOutcome, type WakeSource } from './wait-for.js';
export {
  createJsonFileStore,
  type JsonFileStore,
  type JsonFileStoreOptions,
} from './json-file-store.js';
export { assertDefined, assertNever, invariant } from './assert.js';
export {
  ATTACHMENT_READ_CHUNK_CHARS,
  CLIENT_INLINE_ATTACHMENT_CHARS,
  CLIENT_INLINE_EVENT_CHARS,
  HISTORY_PAGE_MAX_CHARS,
  MODEL_ATTACHMENT_BUDGET_CHARS,
  attachmentBytes,
  attachmentKey,
  eventForClient,
  findAttachment,
  historyPageForClient,
  listAttachments,
  readAttachmentChunk,
  restoredAttachmentRef,
  type AttachmentChunk,
  type FoundAttachment,
  type HistoryPage,
  type RestoredAttachmentOutput,
} from './attachment-payload.js';
export { compareSemver, parseSemverCore } from './semver.js';
// readRequestBody/bearerTokenMatches (http-utils) and the channel-auth value
// helpers live on the './server' subpath — they reach node:http/crypto/fs/path.
export type { ChannelTokenOptions } from './channel-auth.js';
export {
  autoAllowResolver,
  denyByDefaultResolver,
  createCallbackResolver,
  createAllowListResolver,
  createDeferredPermissionResolver,
  createSessionGrants,
  alwaysAllowRule,
  evaluateToolRule,
  type SessionGrants,
  type CallbackResolverOptions,
  type PermissionPromptHandler,
  type DeferredPermissionResolver,
  type DeferredPermissionResolverOptions,
} from './resolvers.js';
export {
  MoxxyError,
  classifyHttpStatus,
  classifyNetworkError,
  type MoxxyErrorCode,
  type MoxxyErrorInit,
} from './errors.js';
// Shared retry primitives: a leak-safe, abort-aware sleep + the exponential
// back-off schedule. General-purpose — not mode-loop internals: the runner's
// connect retry and the desktop supervisor's restart wait use them too, so
// don't reimplement an ad-hoc `new Promise(setTimeout)` back-off elsewhere.
export { sleepWithAbort, nextBackoffMs } from './mode/abort-backoff.js';
export {
  collectProviderStream,
  runSingleShotTurn,
  projectMessagesFromLog,
  projectMessages,
  buildSystemPromptWithSkills,
  skillsWithinReach,
  createStuckLoopDetector,
  stableHash,
  runReactLoop,
  MAX_CONSECUTIVE_RETRIES,
  __setRetrySleepForTests,
  type CollectedToolUse,
  type StreamResult,
  type ProjectMessagesOptions,
  type ProjectedMessages,
  type StuckLoopDetector,
  type StuckSignal,
  type LoopGuardSettings,
  type ReactLoopOptions,
  type ProviderSuccessInfo,
  type ToolBatchInfo,
  type StopDirective,
  type CheckpointContext,
  type CheckpointResult,
  type TurnCheckpoint,
} from './mode-helpers.js';
export type { WorkflowApprovalScope, WorkflowApprovalChoice, WorkflowApprovalItem, WorkflowApprovalsView } from './workflow-approval.js';
export {
  dispatchToolCall,
  executeToolUses,
  emitRequestsAndDetectStuck,
  emitRequestsAndNudgeOnStuck,
  type StuckLoopReport,
  type StuckNudgeReport,
  type StuckTripInfo,
} from './tool-dispatch.js';

export type { TokenBudget, CompactContext, CompactorDef } from './compactor.js';
export {
  estimateContextTokens,
  runCompactionIfNeeded,
  runManualCompaction,
  resolveModelContext,
  exceedsBudget,
  type ManualCompactionInput,
  type ManualCompactionResult,
} from './compactor-helpers.js';
export {
  isContextOverflowError,
  parseContextOverflow,
  type ContextOverflow,
} from './context-overflow.js';
export {
  compactFinishedTurnSteps,
  finishedStepsOfRunningTurn,
  type TurnStepsCompaction,
  type TurnStepsOptions,
  type TurnStepsWindow,
} from './turn-steps.js';
export {
  forecastRequestTokens,
  requestChars,
  type ForecastInput,
  type RequestForecast,
  type RequestShape,
} from './request-forecast.js';
export {
  activeCompactionRanges,
  makeCompactionLookup,
  type CompactionRange,
} from './compaction-state.js';
export {
  summarizeWithProvider,
  truncateMiddle,
  isAbort,
  abortError,
  type ProviderSummaryOptions,
} from './compactor-summary.js';
export {
  runElisionIfNeeded,
  resolveElisionSettings,
  type ResolvedElisionSettings,
} from './elision-helpers.js';
export {
  computeElisionState,
  toolResultStub,
  conversationalStub,
  toolResultBytes,
  toolResultStubbed,
  toolResultStubText,
  conversationalStubbed,
  TINY_TURN_CHARS,
  type ElisionState,
} from './elision-state.js';
export { jsonLength, LAZY_STRING_LENGTHS } from './lazy-strings.js';
export { supersedeOf, supersededCallIds, supersededStub, type Supersede } from './supersede.js';
export {
  progressOf,
  unfinishedWork,
  unfinishedWorkCheckpoint,
  unfinishedWorkNudge,
  type Progress,
} from './progress.js';
export { openShortfall, shortfallNudge, shortfallOf, unfinishedStepCheckpoint, type Shortfall } from './shortfall.js';
export { AGENT_CONDUCT, SELF_REFERENCE_NOTE, withAgentConduct } from './conduct.js';
export {
  applyLazyTools,
  buildToolIndex,
  matchLoadableTools,
  shouldGateTools,
  LAZY_TOOLS_AUTO_THRESHOLD,
  loadedToolNames,
  ALWAYS_ON_TOOLS,
  type GatedTools,
} from './tool-gating.js';

export {
  summarizeSessionTokens,
  summarizeSessionTokensFromEvents,
  summarizeTokensByModel,
  addModelTotals,
  usageEventFields,
  type SessionTokenSummary,
  type ModelUsageTotals,
} from './token-accounting.js';

export type { Skill, SkillDef, SkillFrontmatter, SkillScope, SkillSchedule } from './skill.js';
export {
  insertMention,
  mentionedSkills,
  mentionOptions,
  mentionQueryAt,
  skillAttachment,
  toolPatternMatches,
  withoutTools,
  type MentionOption,
  type MentionQuery,
} from './skill-mentions.js';
export { toolsForMode } from './tool-modes.js';

export type {
  Workflow,
  WorkflowStep,
  WorkflowLoopAction,
  WorkflowTrigger,
  WorkflowStepErrorMode,
  WorkflowLogicStepFormat,
  WorkflowInputSpec,
  WorkflowDelivery,
  WorkflowUi,
  WorkflowUiLayout,
  WorkflowUiLayoutNode,
  WorkflowUiViewport,
  WorkflowToolRunner,
  WorkflowLookup,
  WorkflowEventSubtype,
  WorkflowRunDeps,
  WorkflowStepStatus,
  WorkflowRunStatus,
  WorkflowStepResult,
  WorkflowRunResult,
  WorkflowExecutorDef,
} from './workflow.js';

export type { AgentDef } from './agent.js';

export type {
  CommandDef,
  CommandContext,
  CommandOutput,
  CommandHandlerResult,
} from './command.js';

export type {
  ToolRegistry,
  SkillRegistry,
  PluginHostHandle,
  ModeContext,
  ModeDef,
  ModeBadge,
  ModeSpecial,
  ElisionSettings,
  ApprovalResolver,
  ApprovalRequest,
  ApprovalDecision,
  ApprovalOption,
} from './mode.js';

export type {
  AppContext,
  TurnContext,
  ToolCallContext,
  ToolResultContext,
  ToolCallVerdict,
  ToolCallRequest,
  LifecycleHooks,
  HookDispatcher,
} from './hooks.js';

export type { ServiceRegistry, NamedRegistry } from './services.js';

export type {
  PluginKind,
  PluginSpec,
  Plugin,
  PluginManifest,
  ResolvedPluginManifest,
} from './plugin.js';

export { startChannelWith, EXIT_AFTER_PAIR_FLAG, exitAfterPairRequested, finishPairing } from './channel.js';
export type {
  Channel,
  ChannelHandle,
  ChannelStartArgs,
  ChannelStartOptsBase,
  ChannelFactoryDeps,
  ChannelDef,
  ChannelConfigField,
  ChannelConfigDescriptor,
  ChannelConnectStep,
  ChannelAvailability,
  ChannelRegistry,
  ChannelSubcommand,
  ChannelSubcommandContext,
  ChannelCommandArgs,
} from './channel.js';
export type { EmbeddingProvider, EmbedderDef } from './embedding.js';
export { CachedEmbeddingProvider } from './embedding-cache.js';

export { defineSurface } from './surface.js';
export type {
  SurfaceKind,
  SurfaceDataMessage,
  SurfaceInputMessage,
  SurfaceSize,
  SurfaceInstance,
  SurfaceAvailability,
  SurfaceContext,
  SurfaceDef,
  SurfaceRegistry,
  SurfaceInfo,
  OpenSurfaceResult,
  SurfaceHost,
} from './surface.js';

export type {
  RequirementKind,
  RequirementState,
  MoxxyRequirement,
  RequirementIssue,
  RequirementCheck,
} from './requirements.js';

export type {
  Transcriber,
  TranscriberDef,
  TranscriptionResult,
  TranscriptionSegment,
  TranscribeOptions,
} from './transcriber.js';
export { MOXXY_PCM16_24KHZ_MIME } from './transcriber.js';

export type {
  Synthesizer,
  SynthesizerDef,
  SynthesizerCreateContext,
  SynthesisResult,
  SynthesizeOptions,
} from './synthesizer.js';

export interface PluginLoader {
  load(manifest: import('./plugin.js').ResolvedPluginManifest): Promise<import('./plugin.js').Plugin>;
}

export {
  definePlugin,
  defineTool,
  defineProvider,
  defineMode,
  defineCompactor,
  defineCacheStrategy,
  defineViewRenderer,
  defineTunnelProvider,
  defineChannel,
  definePermission,
  defineSkill,
  defineTranscriber,
  defineSynthesizer,
  defineEmbedder,
  defineCommand,
  defineAgent,
  defineWorkflowExecutor,
} from './define.js';

export { migrateModeName, isSelectableMode } from './mode.js';

export {
  skillFrontmatterSchema,
  pluginManifestSchema,
  moxxyPackageSchema,
  pluginSetupFieldSchema,
  pluginSetupSchema,
  requirementSchema,
  type SkillFrontmatterInput,
  type PluginManifestInput,
  type MoxxyPackageInput,
  type PluginSetupField,
  type PluginSetupSpec,
} from './schemas.js';

export {
  parseFrontmatterFile,
  parseFrontmatter,
  renderFrontmatter,
  type ParsedFrontmatter,
} from './frontmatter.js';

export {
  getInstallHint,
  type InstallHint,
  type InstallTarget,
} from './install-hints.js';

export { z } from 'zod/v3';
export { workflowApprovalItemSchema, workflowApprovalItemsSchema } from './workflow-approval.js';
