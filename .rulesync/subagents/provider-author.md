---
name: provider-author
description: Implement an LLMProvider for a new model API.
---

# Provider author — implement an `LLMProvider`

A provider is an adapter from the moxxy `ProviderRequest`/`ProviderEvent` types to a vendor API. The SDK contract:

```ts
interface LLMProvider {
  readonly name: string;
  readonly models: ReadonlyArray<ModelDescriptor>;
  stream(req: ProviderRequest): AsyncIterable<ProviderEvent>;
  countTokens(req: Pick<ProviderRequest, 'model' | 'messages' | 'system' | 'tools'>): Promise<number>;
}
```

## Use the SDK's shared utilities

```ts
import {
  isRetryableError,    // identical retry heuristic across providers (rate_limit / 429 / network)
  zodToJsonSchema,     // zod → JSON schema for the vendor tool spec
  type StopReason,     // 'end_turn' | 'tool_use' | 'max_tokens' | 'stop_sequence' | 'error'
} from '@moxxy/sdk';
```

These were duplicated across `plugin-provider-anthropic` and `-openai` until they were hoisted. Reuse them so a new provider stays consistent.

## Load the vendor SDK on demand

Every chat loads every provider plugin, and most chats use one of them. Import the vendor SDK's types at the top (`import type`) and the SDK itself with `await import(...)`: start it in the provider's constructor, which runs when a model is picked, and await it in `stream`. A message sent while it still loads must wait for it, and a failed load must end the turn with an `error` event and be tried again on the next message. `loadOnce` from `@moxxy/sdk` does the sharing and the retry; see `openAIConnection` in `plugin-provider-openai/src/provider.ts`.

## `stream` translation

The yielded events are the SDK's `ProviderEvent` discriminated union:

- `message_start` — at the start of the assistant turn
- `text_delta` — for each chunk of text
- `tool_use_start` / `tool_use_delta` / `tool_use_end` — for tool calls (input JSON is streamed)
- `message_end` — `{ stopReason, usage? }`
- `error` — `{ message, retryable }`

Use `@moxxy/plugin-provider-anthropic` as the reference. For each vendor:

1. Translate `ProviderMessage[]` → vendor message shape (system hoists to top-level for Anthropic; inline for OpenAI).
2. Translate `tools: ToolDef[]` → vendor function-call schema via `zodToJsonSchema(tool.inputSchema)`.
3. Iterate the vendor's stream and yield moxxy `ProviderEvent`s. **Track parallel tool_use blocks by their `index` field**, not by "first key in the pending map" — that bug shipped once and misrouted deltas (see the index→id mapping in `provider-anthropic/src/provider.ts`).
4. Map vendor stop reasons to `StopReason`.
5. Wrap your try blocks so `isRetryableError(err)` informs the `error` event's `retryable` flag.

## Abort signal

Pass `req.signal` to the vendor SDK's abort plumbing if it supports it (Anthropic's `messages.stream` and OpenAI's `chat.completions.create` both honor `AbortSignal`). Otherwise check `req.signal.aborted` between yields and `return` — but also call the vendor stream's `.abort()` / `.controller.abort()` if available, to free the socket.

## Validate keys

Implement `validateKey?` on the `ProviderDef` so `moxxy doctor --check-keys` and `moxxy init` can ping the API cheaply (e.g. `messages.create({max_tokens: 1})` for Anthropic, `models.list()` for OpenAI). Return `ProviderKeyValidation = { ok: true } | { ok: false, message: string }`.

```ts
export const myProviderDef = defineProvider({
  name: 'my-vendor',
  models,
  createClient: (cfg) => new MyProvider(cfg),
  validateKey: async (key) => {
    try {
      await new VendorSDK({ apiKey: key }).ping();
      return { ok: true };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : String(err) };
    }
  },
});
```

The CLI's `validateProviderKey()` is a thin registry dispatcher — it has zero knowledge of provider internals.

## Permission flow is upstream

The provider never sees permission logic. It only emits `tool_use_start`/`tool_use_end`. The loop strategy gates on the result.

## Agent connections (`agentStep`)

A provider that runs a vendor's own coding agent (Claude, Codex, OpenCode) instead of calling a model adds `agentStep(req): AsyncIterable<AgentStepEvent>` (types in `@moxxy/sdk`, `agent-step.ts`). The shared loop (`runReactLoop`) then hands each round of the conversation to it and records what it yields as ordinary events, so every mode and every surface keeps working:

- `text_delta` / `message` become `assistant_chunk` / `assistant_message`; `tool_call` / `tool_result` become `tool_call_requested` (with `executedBy: 'provider'`) / `tool_result`; `usage` lands on `provider_response`.
- A file the agent creates or edits shows as a diff when its `tool_result` output is a `ToolDisplayResult` (`{ forModel: <the agent's text>, display }`). Build the `display` with `fileDiffFromPatch` (patch hunks, e.g. from `parseUnifiedDiff`) or `fileDiffFromText` (text before and after), and give the path with `diffPathIn(cwd, file)`; all from `@moxxy/sdk`.
- The images the agent's tool returned show under the tool's line when the output is `imageToolOutput(text, images)` from `@moxxy/sdk` (every image, in order; it keeps one copy of an image sent twice); `toolImagesOf(output)` reads them back.
- `session` records the agent's own session id; the next turn gets it back as `req.resumeSessionId`. `req.sessionId` is the Moxxy conversation, the key for keeping one live agent per conversation.
- `auto_approve` reports the agent's real approval policy, which becomes the conversation's auto-approve (one state); `req.autoApprove` carries it into the next turn.
  Report it only while `req.autoApproveRecorded` is false: once the conversation recorded a switch, `req.autoApprove` wins over the agent's own setup. A connection that can read that setup without starting the agent implements `ProviderDef.ownAutoApprove({ cwd })` (Claude: its settings via the SDK's `resolveSettings`; Codex: `config/read` on a short-lived `codex app-server`; OpenCode: `opencode debug agent build`), so the switch is the truth before the first message. `req.autoApproveFromAgent` says the switch in force is that own setup, not the person's choice.
  An agent whose asking is set only by its own rules (OpenCode) reads them first and reports `auto_approve` on when they ask for nothing; when the person turns it off, the agent is restarted once with those rules made to ask for that process only (OpenCode: `OPENCODE_CONFIG_CONTENT`), never by editing its config. What the agent's own setting still asks the person about (OpenCode: work outside the project) goes to `approve` with `askPerson` while auto-approve is the one Moxxy turned on, so the person answers it although auto-approve is on.
- Everything the agent needs from Moxxy goes through `req.host`: `runTool` for a Moxxy tool it called over MCP (hooks, permissions and log as usual), `approve` before it runs a tool of its own (`policyOnly` for a hook that must not ask the person), `ask` for its Question.
- `goal` reports the agent's own goal (Claude `/goal`, Codex `thread/goal`): `active` or `complete`. It is recorded as a `goal_status` plugin event, and goal mode ends its run on `complete` through `onAgentGoal` instead of waiting for `goal_complete`.
- `plan` hands over the agent's finished plan (Codex plan mode). Plan mode shows it in its plan card through `onAgentPlan` and ends the run; a mode without the hook shows it as the agent's message. An agent whose plan arrives inside an approval (Claude `ExitPlanMode`) yields `plan` too while Moxxy's mode is `plan`, and refuses the approval with a message that the person decides on the card (show the call as gone through, not as refused); outside plan mode the approval goes to `host.approve` with the plan as its description. Claude often only writes or edits its plan file (`~/.claude/plans/*.md`) and ends the turn, above all when asked to rewrite a plan; a plan-mode turn that touched that file without `ExitPlanMode` yields the file as `plan`, so every newest plan gets the card. An agent with its own plan mode that writes its plan as a plain message is asked once a turn to hand it over its own way.
- `agentOwns: { plan, goal }` on the provider says which of the two the agent keeps itself (Claude and Codex: both). An agent without them (OpenCode) is steered by Moxxy's plan and goal modes like any model: lend it `plan_complete` / `goal_complete` / `goal_abandon` over MCP, and the modes' nudges ("submit the plan through `plan_complete`", "keep going or call `goal_complete`") arrive as its next message when it stops without one. A round in which the agent ran tools, its own or Moxxy's, counts as work, not idling.
- `req.reasoning` is never empty on an agent turn: until the person picks an effort the turn asks for `low` (`Session.turnReasoning`), and the desktop offers agents no "Off".
- `req.fast` is the person's fast mode: run the agent on its own faster tier where it has one (Codex `serviceTier: 'priority'`), and back on the person's own setting when it is off.
- An approval answer that carries no reason (Codex's bare `decline`, ACP's `reject_once`) still owes the agent the person's reason: Codex gets it through `turn/steer` in the running turn, or in its next message; an ACP agent, which ends its turn on a refusal, gets it as its next prompt in the same Moxxy turn (a few times at most, then with the person's next message).
- `stream` still serves one-shot text calls (skill synthesis, summaries).
- Moxxy's end-of-turn reminders do not run on these turns; a checkpoint runs there only with `agentConnections: true`.

The parts every agent connection needs live in `@moxxy/agent-connection-kit` (published, because the connection plugins install from npm on demand; add it to `CLOSURE` in `apps/desktop/scripts/bundle-plugins-seed.mjs` too):

- `startMoxxyMcpServer` — the MCP server (Streamable HTTP on 127.0.0.1, bearer token, browsers refused) through which the agent calls Moxxy tools. Agents read the tool list once, when their session opens, so list every tool of the conversation, the same in every mode: `req.allTools` (`req.tools` is only what this turn's mode offers). The loop refuses, with the reason and in the log, a call to one the mode does not offer, so the handler passes every call to `req.host.runTool`. Set `setHandler(idleToolsHandler(all))` before the agent starts (it lists the tools and runs none), `setHandler(moxxyToolsHandler(all, req.host))` for a turn, and the idle handler again after it. When the list changes (`sameToolNames` says whether it did), an agent that honours `notifications/tools/list_changed` (Claude, OpenCode) is told through `announceTools()` after `setHandler` and before the prompt, which waits until it read the list again; one that does not (Codex) gets a new process that resumes the same thread. Results go through `toolOutputForModel` from `@moxxy/sdk`, so the agent sees exactly what a model would (images as pixels).
- `JsonRpcLineClient` — JSON-RPC over stdio lines, with or without the `"jsonrpc"` field (Codex app-server leaves it out, ACP agents send it); both sides can make requests.
- `runAgentTurn(req, lease)` — one turn on the conversation's agent. `lease` takes the running agent from the pool or starts one: in its saved session, or in a new one when `startOver` is true. When the saved session cannot be opened and nothing says that it is gone, the person is asked whether to try again or go on in a new session; the agent's place in the pool is free while they think.
- `returnToSession({ signal, start })` — open the agent's saved session. `start` opens a new one in its place only when the agent says the saved one is missing, unusable or of another folder; for anything else it throws `SessionUnclearError`, which is tried again for about eight seconds and then goes to `runAgentTurn`. So a passing fault never silently drops the history. Every wait of a start ends on `signal`: Stop must end a turn whose agent is still loading.
- `ConversationHandover` — what the agent does not have of the conversation: all of it in a new session (`newSession(because)`), and in its own session the turns that ran on another connection and those that ended before it answered. `forTurn(req)` gives the text to put before the person's message, from `req.earlierConversation` (latest turns verbatim, a line per older turn, within ~16k tokens) or `req.missedTurns`; a new conversation gets nothing extra. Call `takenBy(turnId)` once the agent took the message; until then the handover stays owed, so a turn stopped before that loses nothing. Lend `recall` over MCP (do not list it among the agent's own tools): it searches the whole conversation and reads any turn, which the agent's own memory cannot once its session is gone.
- `AgentSessionPool` — one live agent per conversation up to a limit, the idlest closed first, waiting on turn ends (never a timer); close the conversation's agent from `onShutdown` and `onReset` (`/new`) with `pool.close(String(ctx.sessionId))`, and let a turn that still reads end with it.
- `agentModeFor` — Moxxy mode to the agent's own `default` / `plan` / `goal`.
- `Inbox` / `untilStopped` — a queue of the agent's notifications for the turn reader (wakes on `push`, never polls), and a wait that ends on Stop.
- `oneOffPrompt` — a one-off request (`stream`) as one prompt, its `role: 'system'` messages and `system` kept apart as the agent's instructions, never labelled as words the person said.
- `withoutOwnMcpServers(tools, ownServers)` — drop the lent `mcp__<server>__*` tools of an MCP server the agent has itself (read its names from the agent: Claude's `mcpServerStatus()`, Codex's `config/read` `mcp_servers`, `opencode debug config`), so the agent does not see one tool twice.
- `inspectAgentCli` — the CLI's version, who installed it (npm, Homebrew, the vendor installer) and the matching update command.

`FakeAgentProvider` (`@moxxy/testing`) scripts `agentStep` for tests of modes and surfaces. To test a connection itself, replace only the vendor boundary and drive it through a real Moxxy session, as `plugin-provider-claude-code` does with `fake-claude.testkit.ts` `plugin-provider-codex-agent` with `fake-codex.testkit.ts` (a fake `codex app-server` over streams, which calls Moxxy tools through the real MCP server), and `plugin-provider-acp` with `fake-opencode.testkit.ts` (a fake `opencode acp`).

## Recorded fixtures

Use `RecordedProvider` from `@moxxy/testing` to record real API calls into JSONL fixtures, then replay deterministically in CI:

```ts
const recorder = new RecordedProvider({
  mode: process.env.MOXXY_FIXTURES === 'record' ? 'record' : 'replay',
  upstream: new MyProvider({ apiKey: process.env.MY_KEY }),
  fixtureDir: path.join(__dirname, '__fixtures__'),
  testName: 'my-feature',
});
```

CI runs in `replay` (default) — no tokens consumed. Re-record with `MOXXY_FIXTURES=record`.

## `countTokens`

Prefer the vendor's native counter (`client.messages.countTokens` for Anthropic, `tiktoken` for OpenAI). For testing, the heuristic `chars / 4` is acceptable. Used by the compactor to decide when to summarize.

## Ship as a plugin

```ts
import { defineProvider, definePlugin } from '@moxxy/sdk';
import { MyProvider } from './provider.js';

export const myProviderDef = defineProvider({
  name: 'my-vendor',
  models: [/* { id, contextWindow, maxOutputTokens, supportsTools, supportsStreaming } */],
  createClient: (config) => new MyProvider(config as MyConfig),
  validateKey: (key) => validateMyKey(key),
});

export default definePlugin({
  name: '@moxxy/plugin-provider-my-vendor',
  providers: [myProviderDef],
});
```

The CLI's `moxxy init` reads `session.providers.list()` to populate the SetupWizard — adding a provider plugin auto-appears.

## Don't

- **Don't reimplement `isRetryableError` / `zodToJsonSchema`.** Use the SDK helpers.
- **Don't return the first map key when routing streamed tool-use deltas.** Use the event's `index` to disambiguate parallel blocks.
- **Don't swallow errors.** Yield an `error` event with `retryable: isRetryableError(err)` so the loop can back off.
- **Don't tie the provider to a transport assumption.** `LLMProvider` only requires `stream()` and `countTokens()` — vendors can talk HTTP, gRPC, local model, recorded fixtures.
