---
'@moxxy/sdk': minor
'@moxxy/cli': minor
'@moxxy/desktop': minor
---

Show live running-task status and elapsed time in Moxxy Desktop during long model waits and tool-argument streaming:

- Add ephemeral `TurnActivity` progress/heartbeat signals (`connecting`, `thinking`, `preparing_tool`, `searching`, `writing`, `waiting_approval`, `reconnecting`, `retrying`) outside the durable event log across `@moxxy/sdk`, `@moxxy/core`, `@moxxy/runner` (protocol v39, additive), `@moxxy/desktop-host`, `@moxxy/desktop-ipc-contract`, and `@moxxy/client-core`.
- Emit live activity heartbeats across Claude Code (including `thinking: { type: 'adaptive', display: 'summarized' }` for adaptive-thinking models), Codex, OpenCode/Antigravity (ACP), Anthropic, and OpenAI providers. Whatever an agent sends counts as a sign of life, also what shows nothing in the chat. An agent always thinks at the Effort shown in Moxxy, so a Claude turn thinks even when `alwaysThinkingEnabled` is off in Claude Code's own settings.
- Say when a request never reached the model (`No connection to the model. Retrying…`) or its service failed it (`Model request failed. Retrying…`) while Claude Code, Codex, OpenCode or Moxxy's own loop tries again.
- Extend the compact `WorkGroupView` (shared by Main Chat and Mini Chat) with live phase captions, a tabular-nums elapsed clock, waiting-for-approval and disconnect/reconnecting states, and a calm `No update for Xm` notice after 60 seconds of stream silence that no running tool, helper or open approval explains. The clock counts from the start of the work, so it survives a window reload and matches the final `Worked for`. When the words of an answer stop coming, the row comes back under them.
- Tell what the agent does in plain words while it works, the same for every agent and provider: `Running the tests` instead of `Running Bash`, with up to three things it has just done listed above (`Looked through 4 files`). Commands, paths and tool names stay in the opened details.
- When a reply breaks off and the agent writes it again, show only the new one. The broken-off words used to stay in front of it, in the desktop, the terminal, Telegram and Discord, and when read out loud.
- Name the file in the read, write and edit steps of OpenCode 2.
