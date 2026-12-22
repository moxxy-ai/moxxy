---
'@moxxy/sdk': minor
'@moxxy/cli': minor
'@moxxy/desktop': minor
---

Show live running-task status and elapsed time in Moxxy Desktop during long model waits and tool-argument streaming:

- Add ephemeral `TurnActivity` progress/heartbeat signals (`connecting`, `thinking`, `preparing_tool`, `searching`, `writing`, `waiting_approval`) outside the durable event log across `@moxxy/sdk`, `@moxxy/core`, `@moxxy/runner` (protocol v39, additive), `@moxxy/desktop-host`, `@moxxy/desktop-ipc-contract`, and `@moxxy/client-core`.
- Emit live activity heartbeats across Claude Code (including `thinking: { type: 'adaptive', display: 'summarized' }` for adaptive-thinking models), Codex, OpenCode/Antigravity (ACP), Anthropic, and OpenAI providers.
- Extend the compact `WorkGroupView` (shared by Main Chat and Mini Chat) with live phase captions, a tabular-nums elapsed clock, secondary phase alongside confirmed past-tense steps, waiting-for-approval and disconnect/reconnecting states, and a calm `No update for Xm` notice after 60 seconds of true stream silence.
