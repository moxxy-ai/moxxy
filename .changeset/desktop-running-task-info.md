---
'@moxxy/sdk': minor
'@moxxy/cli': minor
'@moxxy/desktop': minor
---

Show live running-task status and elapsed time in Moxxy Desktop during long model waits and tool-argument streaming:

- Add ephemeral `TurnActivity` progress/heartbeat signals (`connecting`, `thinking`, `preparing_tool`, `searching`, `writing`, `waiting_approval`, `reconnecting`, `retrying`) outside the durable event log across `@moxxy/sdk`, `@moxxy/core`, `@moxxy/runner` (protocol v39, additive), `@moxxy/desktop-host`, `@moxxy/desktop-ipc-contract`, and `@moxxy/client-core`.
- Emit live activity heartbeats across Claude Code (including `thinking: { type: 'adaptive', display: 'summarized' }` for adaptive-thinking models), Codex, OpenCode/Antigravity (ACP), Anthropic, and OpenAI providers. Whatever an agent sends counts as a sign of life, also what shows nothing in the chat. An agent always thinks at the Effort shown in Moxxy, so a Claude turn thinks even when `alwaysThinkingEnabled` is off in Claude Code's own settings.
- Say when a request never reached the model (`No connection to the model. Retrying…`) or its service failed it (`Model request failed. Retrying…`) while Claude Code, Codex, OpenCode or Moxxy's own loop tries again.
- Extend the compact `WorkGroupView` (shared by Main Chat and Mini Chat) with live phase captions, a tabular-nums elapsed clock, secondary phase alongside confirmed past-tense steps, waiting-for-approval and disconnect/reconnecting states, and a calm `No update for Xm` notice after 60 seconds of stream silence that no running tool, helper or open approval explains. The clock counts from the start of the work, so it survives a window reload and matches the final `Worked for`. When the words of an answer stop coming, the row comes back under them.
