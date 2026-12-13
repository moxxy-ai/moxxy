/**
 * Public surface of the transport-agnostic client layer. The desktop renderer
 * consumes this barrel and injects its transport (`./transport`) and platform
 * capabilities (`./platform`) at boot.
 */

// Transport + platform injection seams.
export * from './transport.js';
export * from './platform.js';

// Pure utilities.
export * from './errors.js';
export * from './step-flow.js';
export * from './runner-retry.js';
export * from './speech.js';
export * from './streaming-speech.js';
export * from './speech-prosody.js';
export * from './speech-playback-queue.js';
export * from './voice-activity.js';
export * from './voice-call-machine.js';
export * from './voice-feedback-scheduler.js';
export * from './voice-operations.js';

// Chat model + stores.
export * from './chatModel.js';
export * from './chatStore.js';
export * from './chatPersistence.js';
export * from './askStore.js';
export * from './composerDraftStore.js';

// Hooks.
export * from './useChat.js';
export * from './useChatExchanges.js';
export * from './useConnection.js';
export * from './useWorkflowApprovals.js';
export * from './useQuestion.js';
export * from './useChatMedia.js';
export * from './question-draft.js';
export * from './usePrefs.js';
export * from './useSettings.js';
export * from './useAgentClis.js';
export * from './useAgentWork.js';
export * from './agentConnection.js';
export * from './useDesks.js';
export * from './useSessions.js';
export * from './useWorkflows.js';
export * from './useScheduler.js';
export * from './useWebhooks.js';
export * from './useChannels.js';
export * from './useChannelChat.js';
export * from './usePausedWorkflows.js';
export * from './useWorkflowBuilder.js';
export * from './useActionCatalog.js';
export * from './useMentionPicker.js';
export * from './useWordMenu.js';
export * from './chatPicker.js';
export * from './chatMentions.js';
export * from './useOnboarding.js';
export * from './useContextUsage.js';
export * from './useAppUpdate.js';
export * from './useUpdateActivity.js';
export * from './useVoiceRecorder.js';
export * from './useReadAloud.js';
export * from './useStreamingVoiceMode.js';
export * from './useVoiceCall.js';
export * from './useActiveModeBadge.js';
export * from './useSessionInfoBridge.js';
export * from './useSessionInfoReady.js';
export * from './useApps.js';
export * from './useAnonymizer.js';
export {
  sharedWorkStore,
  useSharedWork,
  useSharedWorkActions,
  useSharedWorks,
  type SharedWorkActions,
} from './sharedWork.js';
export {
  chatContextsStore,
  contextCandidates,
  useChatContexts,
  useChatContextSource,
  type ContextCandidate,
} from './chatContexts.js';
