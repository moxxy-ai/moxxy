export {
  FakeProvider,
  textReply,
  toolUseReply,
  streamingTextReply,
  type FakeProviderOptions,
  type ScriptedReply,
  type ScriptedReplies,
} from './fake-provider.js';

export {
  RecordedProvider,
  fixtureMode,
  type FixtureMode,
  type RecordedProviderOptions,
} from './record-replay.js';

export { FakeAgentProvider, type AgentScript, type FakeAgentOptions } from './fake-agent-provider.js';
export { hurryPauses } from './hurried-pauses.js';
export { hashRequest, type HashRequestOptions } from './hash.js';
export { addFakeProvider, createFakeSession, type FakeSessionOptions } from './session-helpers.js';
export {
  describeAgentMcpSources,
  type AgentMcpSourcesAdapter,
  type AgentMcpSourcesOutcome,
  type AgentMcpSourcesScenario,
} from './agent-mcp-sources-contract.js';
