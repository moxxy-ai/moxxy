# @moxxy/plugin-provider-claude-code

## 0.56.0

### Patch Changes

- Updated dependencies [cd916ea]
- Updated dependencies [9712c69]
- Updated dependencies [a8eb123]
- Updated dependencies [07235a8]
  - @moxxy/sdk@0.56.0
  - @moxxy/agent-connection-kit@0.5.2
  - @moxxy/plugin-browser@0.56.0

## 0.55.1

### Patch Changes

- Updated dependencies [54efba6]
  - @moxxy/sdk@0.55.1
  - @moxxy/agent-connection-kit@0.5.1
  - @moxxy/plugin-browser@0.55.1

## 0.55.0

### Patch Changes

- a7af989: The app, its chats and the terminal open sooner. You can write while a chat starts, and the message goes out by itself when the chat is ready.

  For plugin authors: `loadOnce` from `@moxxy/sdk` loads a library on first use. `startSkillDiscovery` from `@moxxy/core` begins with the skill folders it knows and takes the plugins' folders later. Plugins stay separate packages, imports stay the same, and browser and mobile builds still get the separate files.

- a7af989: Your skills reach Claude Code, Codex, OpenCode and Antigravity from `~/.moxxy/skills`, the project, the folders in `skills.extraDirs` and the plugins you installed. A skill you save or change counts from your next message.

  For plugin authors: `Skill` says which `plugin` it came with, and `skillInstructions` gives the text of a skill with its folder. `discoverSkills` and `startSkillDiscovery` take `cwd`. `@moxxy/sdk/server` gains `projectFolder`, `repositoryRoot`, `isInsideFolder`, `leadsInto` and `staysInFolder`. An `McpToolHandler` can offer `skills` (`McpSkillSource`) to an agent that takes skills from an MCP server. `buildSynthesizeSkillPlugin` takes `rescanBeforeTurns` instead of `rescanBeforeAgentTurns`.

- a7af989: The Agents pane shows what the background commands of Claude, Codex and OpenCode 2 print while they run, and you can stop them there.
- 658f3ef: A chat with nothing to do for 15 minutes gives its memory back and stays in the list. Open it or write to it, and it goes on in the same mode, on the same connection and with what you allowed.

  For plugin authors: with the `onIdleCheck` hook of `@moxxy/sdk` a plugin says whether it still needs the process of its chat. A plugin with an `onShutdown` and without this hook keeps that process running.

- Updated dependencies [a7af989]
- Updated dependencies [a7af989]
- Updated dependencies [a7af989]
- Updated dependencies [a7af989]
- Updated dependencies [658f3ef]
- Updated dependencies [a7af989]
  - @moxxy/sdk@0.55.0
  - @moxxy/agent-connection-kit@0.5.0
  - @moxxy/plugin-browser@0.55.0

## 0.54.1

### Patch Changes

- Updated dependencies [a82e594]
  - @moxxy/sdk@0.54.1
  - @moxxy/agent-connection-kit@0.4.1
  - @moxxy/plugin-browser@0.54.1

## 0.54.0

### Patch Changes

- 625be46: Stop works on Claude Code from the first moment. Pressed while Claude was still starting, or reading the turns it missed on another agent, it ended only that step: Claude then took up the message and ran it to the end, and pressing Stop again did nothing.
- Updated dependencies [f5af1a3]
- Updated dependencies [8210cb3]
  - @moxxy/sdk@0.54.0
  - @moxxy/agent-connection-kit@0.4.0
  - @moxxy/plugin-browser@0.54.0

## 0.53.1

### Patch Changes

- @moxxy/sdk@0.53.1
- @moxxy/plugin-browser@0.53.1
- @moxxy/agent-connection-kit@0.3.1

## 0.53.0

### Patch Changes

- Updated dependencies [fc849b4]
- Updated dependencies [8040fdd]
  - @moxxy/agent-connection-kit@0.3.0
  - @moxxy/sdk@0.53.0
  - @moxxy/plugin-browser@0.53.0

## 0.52.0

### Patch Changes

- Updated dependencies [7311945]
- Updated dependencies [0c5189b]
- Updated dependencies [9769ca1]
  - @moxxy/agent-connection-kit@0.2.10
  - @moxxy/sdk@0.52.0
  - @moxxy/plugin-browser@0.52.0

## 0.51.0

### Patch Changes

- Updated dependencies [31d5aa3]
- Updated dependencies [e7fe0d6]
- Updated dependencies [e3b63ab]
- Updated dependencies [f31e2fc]
  - @moxxy/sdk@0.51.0
  - @moxxy/agent-connection-kit@0.2.9
  - @moxxy/plugin-browser@0.51.0

## 0.50.5

### Patch Changes

- @moxxy/sdk@0.50.5
- @moxxy/plugin-browser@0.50.5
- @moxxy/agent-connection-kit@0.2.8

## 0.50.4

### Patch Changes

- Updated dependencies [f5fc936]
  - @moxxy/sdk@0.50.4
  - @moxxy/agent-connection-kit@0.2.7
  - @moxxy/plugin-browser@0.50.4

## 0.50.3

### Patch Changes

- 7705890: When Codex, Claude Code or OpenCode has its own MCP server with the same name as one in Moxxy, MCP settings can now pick which copy new chats use. The agent's own copy stays the default. If the agent reports that its copy failed or needs a sign-in, the chat uses Moxxy's copy (Codex and Claude Code report this; OpenCode does not). Moxxy now also reads OpenCode 2's own MCP servers, which it used to miss.

  Claude Code's spelling of its server names is kept across restarts, so a server moved to Moxxy's copy is hidden from Claude even when the two names differ only in case. While the agent is still being asked, the settings show a placeholder where the picker will be.

  Add MCP servers by pasting a configuration or endpoint into Settings. Assisted setup shows progress, approvals and the result in the dialog and leaves the chat history intact.

- Updated dependencies [7705890]
  - @moxxy/sdk@0.50.3
  - @moxxy/agent-connection-kit@0.2.6
  - @moxxy/plugin-browser@0.50.3

## 0.50.2

### Patch Changes

- @moxxy/sdk@0.50.2
- @moxxy/plugin-browser@0.50.2
- @moxxy/agent-connection-kit@0.2.5

## 0.50.1

### Patch Changes

- @moxxy/sdk@0.50.1
- @moxxy/plugin-browser@0.50.1
- @moxxy/agent-connection-kit@0.2.4

## 0.50.0

### Patch Changes

- Updated dependencies [13507cf]
  - @moxxy/sdk@0.50.0
  - @moxxy/agent-connection-kit@0.2.3
  - @moxxy/plugin-browser@0.50.0

## 0.49.2

### Patch Changes

- Updated dependencies [e1df0ea]
  - @moxxy/agent-connection-kit@0.2.2
  - @moxxy/sdk@0.49.2
  - @moxxy/plugin-browser@0.49.2

## 0.49.1

### Patch Changes

- Updated dependencies [15bc6b1]
  - @moxxy/sdk@0.49.1
  - @moxxy/agent-connection-kit@0.2.1
  - @moxxy/plugin-browser@0.49.1

## 0.49.0

### Patch Changes

- ee0e285: Settings → Providers: one "Check for updates" button now sits on the "SDK · OAuth login" heading instead of hiding in each agent's menu, and the agents are checked again on their own when a sign-in from Settings ends and when you come back to the window (at most every 30 seconds), so a sign-in done in a terminal shows without a click. A signed-in agent's menu has "Sign out", which asks first and then signs Claude, Codex or OpenCode out the same way the terminal does (`provider.logout` runs `moxxy login logout <provider>`). In the chat list, a run that waits on you for an approval or a question says "Needs you" beside its name, with an amber dot on its avatar, so it no longer looks the same as a finished one.

  Signing out first ends the agent's live sessions on every runner (runner protocol v34, `provider.closeAgentSessions`, backed by the new `agentCli.closeSessions` hook and `AgentSessionPool.endAll`): a running `codex app-server` holds the account and wrote it back after `codex logout`, so the agent stayed signed in. A sign-out waits while a turn runs.

- Updated dependencies [ee0e285]
- Updated dependencies [2a163eb]
  - @moxxy/sdk@0.49.0
  - @moxxy/agent-connection-kit@0.2.0
  - @moxxy/plugin-browser@0.49.0

## 0.48.4

### Patch Changes

- 677ee41: Claude, Codex and OpenCode no longer inherit two settings meant only for Moxxy's own process. `ELECTRON_RUN_AS_NODE` made an Electron app the agent opened, such as VS Code, start as plain Node. The app's own module folders on `NODE_PATH` were searched by every `node` the agent ran. Folders you put on `NODE_PATH` yourself stay.
- 88d6e30: Claude and Codex no longer inherit Moxxy's own `MOXXY_*` variables. OpenCode already worked this way. The browser bridge token was readable by every command the agent ran. A `moxxy` command run by the agent joined the conversation's own runner instead of starting its own. `MOXXY_HOME` stays, so an isolated Moxxy keeps its own folder.
- 18d2402: On Windows, installing the Claude Agent SDK no longer flashes a console window. Moxxy installs it with npm the first time Claude is used and when its version changes, and npm now starts hidden.
- Updated dependencies [677ee41]
- Updated dependencies [88d6e30]
- Updated dependencies [0116cb4]
  - @moxxy/agent-connection-kit@0.1.8
  - @moxxy/sdk@0.48.4
  - @moxxy/plugin-browser@0.48.4

## 0.48.3

### Patch Changes

- Updated dependencies [757d4d0]
- Updated dependencies [98ecfa5]
- Updated dependencies [15beb98]
  - @moxxy/sdk@0.48.3
  - @moxxy/agent-connection-kit@0.1.7
  - @moxxy/plugin-browser@0.48.3

## 0.48.2

### Patch Changes

- @moxxy/sdk@0.48.2
- @moxxy/plugin-browser@0.48.2
- @moxxy/agent-connection-kit@0.1.6

## 0.48.1

### Patch Changes

- @moxxy/sdk@0.48.1
- @moxxy/plugin-browser@0.48.1
- @moxxy/agent-connection-kit@0.1.5

## 0.48.0

### Patch Changes

- @moxxy/sdk@0.48.0
- @moxxy/plugin-browser@0.48.0
- @moxxy/agent-connection-kit@0.1.4

## 0.47.1

### Patch Changes

- Updated dependencies [89457c4]
  - @moxxy/sdk@0.47.1
  - @moxxy/agent-connection-kit@0.1.3
  - @moxxy/plugin-browser@0.47.1

## 0.47.0

### Patch Changes

- Updated dependencies [53709f4]
- Updated dependencies [1e49040]
- Updated dependencies [5f83fb5]
- Updated dependencies [3879896]
- Updated dependencies [24bd7f3]
  - @moxxy/agent-connection-kit@0.1.2
  - @moxxy/sdk@0.47.0
  - @moxxy/plugin-browser@0.47.0

## 0.46.0

### Patch Changes

- 4b1d041: Claude Code models no longer show the Fast switch. Moxxy never passed it on to Claude, so it did nothing; Fast stays for the Codex agent and for OpenAI models through an API key.
- 37a5280: A sentence Claude writes before a tool call no longer marks the end of its turn. Claude Code sends each part of a reply on its own, so the sentence arrived apart from its call and was recorded as Claude's last word; coming back to a chat while Claude still worked then showed it as idle, and a message sent then ran beside the running turn instead of waiting for it. The sentence is now marked by what follows it: a call, the stop reason of the reply, or the end of the turn.
- Updated dependencies [546836d]
  - @moxxy/sdk@0.46.0
  - @moxxy/agent-connection-kit@0.1.1
  - @moxxy/plugin-browser@0.46.0

## 0.45.0

### Patch Changes

- a8e8418: Claude Agent: the times Claude sets itself to come back (ScheduleWakeup, `/loop`, CronCreate) show above the message box ("Back at 22:59 · in 3 min") and under "Scheduled" in the Agents pane, read from Claude's own list (`SessionInfo.scheduledWakeups`, runner protocol 31); the turn it comes back in reads "Scheduled check-in". The Agents pane and the background line are drawn with the app's own pieces, and the desktop's close, warning, check, fit and broadcast marks are icons rather than text glyphs. The cron parser moved to `@moxxy/sdk/cron`.
- 436496c: Agent connections can lend Moxxy's tools as a catalog of three small tools (`find_tools`, `describe_tools`, `call_tool`) instead of every tool one by one (`moxxyToolsHandler` / `idleToolsHandler` option `{ catalog: true }`). The catalog names the tool groups (an MCP server, or tools sharing a prefix such as `browser`), sorted so it reads the same however the tools were registered and the agent's prompt cache keeps matching; the agent looks a tool up and reads its input only when it wants it, and `call_tool` runs the real tool in the turn, so the chat shows that tool and never the catalog steps.

  ChatGPT — Codex agent: Moxxy's tools now reach Codex as that catalog. Lent one by one, their full descriptions went with every request Codex made, tens of thousands of tokens once the person's MCP servers were set up. Codex's own tools, skills and MCP servers are unchanged.

  Claude Agent: Moxxy's tools now reach Claude as that catalog too. Claude listed every one of them by name in each request, hundreds once the person's MCP servers were set up. Claude's own tools, skills and MCP servers are unchanged.

- e5dfc56: Claude Agent: a turn Claude wakes itself up for (ScheduleWakeup, `/loop`) shows in the chat when it happens. Its result carries no origin, so Moxxy took it for the person's: from the second one on, each reply waited for the person's next message and answered it with the stale one.
- 6f4d652: A new conversation no longer starts on the provider's biggest model when no default model is chosen. It starts on the provider's light starter model instead: Haiku 5.5 for Claude, GPT-6 Luna for Codex (both the agent connection and the ChatGPT sign-in). A default model chosen in Settings → Default model still comes first, and a conversation keeps the model it last ran on. Settings → Default model, the chat's effort and fast controls, a bot's "Default" model and the terminal's header now show the model that really runs, not the first one listed. The helper calls Moxxy makes by itself, outside the conversation, run on the starter model too instead of the biggest one: merging memories (`memory_consolidate`), drafting a workflow (`workflow_create`, unless the host sets a draft model) and the post-turn reflection.

  The SDK adds `LLMProvider.starterModel`, `ProviderDef.starterModel`, `ProviderInfo.starterModel` and `startingModel()`. The runner protocol goes to v30 (`ProviderInfo.starterModel`, additive); an older runner leaves it out and surfaces fall back to the first listed model.

- Updated dependencies [71f8aa8]
- Updated dependencies [db33b95]
- Updated dependencies [71e90e5]
- Updated dependencies [84ff880]
- Updated dependencies [b6c11c4]
- Updated dependencies [02119e8]
- Updated dependencies [29841af]
- Updated dependencies [211f80c]
- Updated dependencies [49dd789]
- Updated dependencies [90ab0bb]
- Updated dependencies [cb494ef]
- Updated dependencies [b6c11c4]
- Updated dependencies [887b8b7]
- Updated dependencies [072b8b5]
- Updated dependencies [a8e8418]
- Updated dependencies [322f2ce]
- Updated dependencies [7868760]
- Updated dependencies [4af5560]
- Updated dependencies [ee669b7]
- Updated dependencies [436496c]
- Updated dependencies [3c1527c]
- Updated dependencies [178a215]
- Updated dependencies [318d476]
- Updated dependencies [7cc93a2]
- Updated dependencies [6e54a6b]
- Updated dependencies [1329245]
- Updated dependencies [8472068]
- Updated dependencies [deeeeea]
- Updated dependencies [46b20d3]
- Updated dependencies [9bfe644]
- Updated dependencies [d2de3a1]
- Updated dependencies [7d718f6]
- Updated dependencies [6f4d652]
- Updated dependencies [d118b03]
- Updated dependencies [d2de3a1]
- Updated dependencies [2160501]
- Updated dependencies [2b9c87f]
- Updated dependencies [332e4c2]
- Updated dependencies [a06de31]
- Updated dependencies [066a949]
- Updated dependencies [fa44b8c]
  - @moxxy/sdk@0.45.0
  - @moxxy/agent-connection-kit@0.1.0
  - @moxxy/plugin-browser@0.45.0

## 0.44.0

### Patch Changes

- Updated dependencies [d70839e]
  - @moxxy/sdk@0.44.0
  - @moxxy/plugin-browser@0.44.0
  - @moxxy/plugin-oauth@0.44.0
  - @moxxy/plugin-provider-anthropic@0.44.0

## 0.43.0

### Patch Changes

- Updated dependencies [7b24827]
- Updated dependencies [45f501a]
- Updated dependencies [889810e]
- Updated dependencies [1c4d5aa]
- Updated dependencies [889810e]
- Updated dependencies [bae6e6e]
- Updated dependencies [889810e]
- Updated dependencies [3b0fcdf]
- Updated dependencies [0a44449]
- Updated dependencies [235ae19]
- Updated dependencies [a501dbd]
  - @moxxy/sdk@0.43.0
  - @moxxy/plugin-browser@0.43.0
  - @moxxy/plugin-oauth@0.43.0
  - @moxxy/plugin-provider-anthropic@0.43.0

## 0.42.1

### Patch Changes

- @moxxy/sdk@0.42.1
- @moxxy/plugin-browser@0.42.1
- @moxxy/plugin-oauth@0.42.1
- @moxxy/plugin-provider-anthropic@0.42.1

## 0.42.0

### Patch Changes

- Updated dependencies [1bde2f6]
- Updated dependencies [ac81f33]
- Updated dependencies [2f408fa]
- Updated dependencies [f44cf63]
- Updated dependencies [54d629a]
- Updated dependencies [ca9a67f]
- Updated dependencies [467542f]
- Updated dependencies [808bbfd]
- Updated dependencies [c329313]
- Updated dependencies [9cb28d6]
- Updated dependencies [bd8473c]
- Updated dependencies [40b40f4]
- Updated dependencies [194abc6]
- Updated dependencies [e825fa1]
- Updated dependencies [40d310e]
- Updated dependencies [5ca8fbe]
- Updated dependencies [c273722]
- Updated dependencies [5a18a15]
- Updated dependencies [97c44bd]
- Updated dependencies [8a10b7d]
- Updated dependencies [a34b1d7]
- Updated dependencies [1e5cb75]
- Updated dependencies [bf368a0]
- Updated dependencies [fe2eb5a]
- Updated dependencies [a34b1d7]
  - @moxxy/sdk@0.42.0
  - @moxxy/plugin-browser@0.42.0
  - @moxxy/plugin-oauth@0.42.0
  - @moxxy/plugin-provider-anthropic@0.42.0

## 0.41.3

### Patch Changes

- 8735a7f: claude-code provider: moxxy tools now work in the default text transport. They are described to Claude in the prompt and its call blocks become real tool calls that go through moxxy's permission flow, instead of the model printing a fake tool call as plain text. Internal CLI `tool_use` stop reasons no longer abort the stream.
- Updated dependencies [6fefc59]
  - @moxxy/sdk@0.41.3
  - @moxxy/plugin-browser@0.41.3
  - @moxxy/plugin-oauth@0.41.3
  - @moxxy/plugin-provider-anthropic@0.41.3

## 0.41.2

### Patch Changes

- @moxxy/sdk@0.41.2
- @moxxy/plugin-browser@0.41.2
- @moxxy/plugin-oauth@0.41.2
- @moxxy/plugin-provider-anthropic@0.41.2

## 0.41.1

### Patch Changes

- @moxxy/sdk@0.41.1
- @moxxy/plugin-browser@0.41.1
- @moxxy/plugin-oauth@0.41.1
- @moxxy/plugin-provider-anthropic@0.41.1

## 0.41.0

### Patch Changes

- Updated dependencies [9039517]
- Updated dependencies [c6ee82d]
- Updated dependencies [b01809e]
- Updated dependencies [46136ab]
- Updated dependencies [f13cda7]
- Updated dependencies [ba473d9]
  - @moxxy/sdk@0.41.0
  - @moxxy/plugin-browser@0.41.0
  - @moxxy/plugin-oauth@0.41.0
  - @moxxy/plugin-provider-anthropic@0.41.0

## 0.40.0

### Patch Changes

- Updated dependencies [7e47604]
  - @moxxy/sdk@0.40.0
  - @moxxy/plugin-browser@0.40.0
  - @moxxy/plugin-oauth@0.40.0
  - @moxxy/plugin-provider-anthropic@0.40.0

## 0.39.0

### Patch Changes

- Updated dependencies [1d983d9]
  - @moxxy/sdk@0.39.0
  - @moxxy/plugin-browser@0.39.0
  - @moxxy/plugin-oauth@0.39.0
  - @moxxy/plugin-provider-anthropic@0.39.0

## 0.38.0

### Patch Changes

- Updated dependencies [971fd32]
  - @moxxy/sdk@0.38.0
  - @moxxy/plugin-browser@0.38.0
  - @moxxy/plugin-oauth@0.38.0
  - @moxxy/plugin-provider-anthropic@0.38.0

## 0.37.2

### Patch Changes

- Updated dependencies [84dd2c5]
  - @moxxy/sdk@0.37.2
  - @moxxy/plugin-browser@0.37.2
  - @moxxy/plugin-oauth@0.37.2
  - @moxxy/plugin-provider-anthropic@0.37.2

## 0.37.1

### Patch Changes

- Updated dependencies [e80b9d6]
- Updated dependencies [abd9482]
- Updated dependencies [5e4ca9f]
  - @moxxy/sdk@0.37.1
  - @moxxy/plugin-browser@0.37.1
  - @moxxy/plugin-oauth@0.37.1
  - @moxxy/plugin-provider-anthropic@0.37.1

## 0.37.0

### Patch Changes

- Updated dependencies [78938f8]
  - @moxxy/sdk@0.37.0
  - @moxxy/plugin-browser@0.37.0
  - @moxxy/plugin-oauth@0.37.0
  - @moxxy/plugin-provider-anthropic@0.37.0

## 0.36.1

### Patch Changes

- Updated dependencies [9d343c0]
  - @moxxy/plugin-provider-anthropic@0.36.1
  - @moxxy/sdk@0.36.1
  - @moxxy/plugin-browser@0.36.1
  - @moxxy/plugin-oauth@0.36.1

## 0.36.0

### Patch Changes

- Updated dependencies [bc7844e]
  - @moxxy/sdk@0.36.0
  - @moxxy/plugin-browser@0.36.0
  - @moxxy/plugin-oauth@0.36.0
  - @moxxy/plugin-provider-anthropic@0.36.0

## 0.35.4

### Patch Changes

- 051f405: Trim the Claude Code subscription catalog to the four current models

  The picker still offered `claude-sonnet-4-6`, `claude-opus-4-7` and `claude-opus-4-6`,
  and pinned the default at `claude-sonnet-4-6`. The catalog is now `claude-fable-5`,
  `claude-opus-5`, `claude-sonnet-5` and `claude-haiku-4-5`, with `claude-sonnet-5` as
  the default (direct successor of the previous one). Haiku moves from the dated
  `claude-haiku-4-5-20251001` id to the alias, and `claude-sonnet-5` gets its real
  128k output ceiling instead of 64k.

  - @moxxy/sdk@0.35.4
  - @moxxy/plugin-browser@0.35.4
  - @moxxy/plugin-oauth@0.35.4
  - @moxxy/plugin-provider-anthropic@0.35.4

## 0.35.3

### Patch Changes

- @moxxy/sdk@0.35.3
- @moxxy/plugin-browser@0.35.3
- @moxxy/plugin-oauth@0.35.3
- @moxxy/plugin-provider-anthropic@0.35.3

## 0.35.2

### Patch Changes

- @moxxy/sdk@0.35.2
- @moxxy/plugin-browser@0.35.2
- @moxxy/plugin-oauth@0.35.2
- @moxxy/plugin-provider-anthropic@0.35.2

## 0.35.1

### Patch Changes

- @moxxy/sdk@0.35.1
- @moxxy/plugin-browser@0.35.1
- @moxxy/plugin-oauth@0.35.1
- @moxxy/plugin-provider-anthropic@0.35.1

## 0.35.0

### Minor Changes

- 57f0810: Refresh the Claude catalogs: `claude-opus-5` replaces the retired `claude-opus-4-8`, and `claude-sonnet-5` is added.

  Opus 4.8 is retired, so offering it meant a picker entry that cannot serve a request. `claude-opus-5` takes its place in both the Anthropic API catalog and the Claude Code subscription catalog, and becomes the Anthropic plugin's recommended `defaultModel`. `claude-sonnet-5` is added alongside `claude-sonnet-4-6` rather than replacing it, because 4.6 is not retired and is still the default. `claude-fable-5` was already listed in both and is unchanged.

  The new row copies the opus line's shape (1M context, 128k output, tools, images, documents, adaptive thinking, hosted web search) rather than being verified against the Models API, because the catalog is still hardcoded (archived backlog P3 #8).

  Removing 4.8 surfaced that the Claude Code catalog is enforced rather than advisory: a test passing a model outside it never reached the CLI at all. Tests that enumerate real catalog models were updated with it. One deliberately keeps `claude-opus-4-8` as its example of an unlisted id, which is now more accurate than before.

### Patch Changes

- Updated dependencies [57f0810]
  - @moxxy/plugin-provider-anthropic@0.35.0
  - @moxxy/sdk@0.35.0
  - @moxxy/plugin-browser@0.35.0
  - @moxxy/plugin-oauth@0.35.0

## 0.34.0

### Patch Changes

- Updated dependencies [ae16897]
- Updated dependencies [d9ae119]
- Updated dependencies [6d8fdcd]
- Updated dependencies [220673e]
- Updated dependencies [b25850c]
- Updated dependencies [63b1df5]
- Updated dependencies [3dfc2f3]
- Updated dependencies [e52e2ed]
- Updated dependencies [e52e2ed]
- Updated dependencies [06e81f8]
  - @moxxy/sdk@0.34.0
  - @moxxy/plugin-browser@0.34.0
  - @moxxy/plugin-provider-anthropic@0.34.0
  - @moxxy/plugin-oauth@0.34.0

## 0.33.0

### Patch Changes

- Updated dependencies [b241085]
  - @moxxy/sdk@0.33.0
  - @moxxy/plugin-browser@0.33.0
  - @moxxy/plugin-oauth@0.33.0
  - @moxxy/plugin-provider-anthropic@0.33.0

## 0.32.0

### Patch Changes

- Updated dependencies [3b0c14a]
  - @moxxy/sdk@0.32.0
  - @moxxy/plugin-browser@0.32.0
  - @moxxy/plugin-oauth@0.32.0
  - @moxxy/plugin-provider-anthropic@0.32.0

## 0.31.0

### Minor Changes

- f4ae185: Add an opt-in native-tools mode for Claude Code subscription tasks, including workspace, permission-mode, and allowed-tool forwarding without duplicate moxxy tool dispatch.

### Patch Changes

- 8bb26b1: Stream Claude subscription turns through the installed Claude CLI instead of constructing the Anthropic API provider directly.
- cbc25dd: Replay deterministic multi-turn transcripts through stateless Claude CLI calls, including inert moxxy tool history and safe placeholders for unsupported content.
- 43926ab: Move provider credential resolution and onboarding metadata to provider-owned contracts and manifests. Unbundled configured providers are installed automatically on first use, while diagnostics now share activation credential semantics and verify both audio capture and transcription readiness.
- d1f747c: Make Claude CLI subprocess failures bounded, cancellable, and safely cleaned up.
- a85866c: Advertise Claude Code subscription models independently, persist the pinned default during provisioning, and make rejected model selections actionable.
- bba28c1: Document and verify the installed Claude CLI subscription flow end to end, including opt-in live text/native-tool smoke coverage and clear desktop sign-in outcomes without handling subscription credentials.
- Updated dependencies [8bb26b1]
- Updated dependencies [43926ab]
  - @moxxy/sdk@0.31.0
  - @moxxy/plugin-provider-anthropic@0.31.0
  - @moxxy/plugin-oauth@0.31.0

## 0.30.0

### Patch Changes

- Updated dependencies [c124a15]
  - @moxxy/sdk@0.30.0
  - @moxxy/plugin-oauth@0.30.0
  - @moxxy/plugin-provider-anthropic@0.30.0

## 0.29.0

### Patch Changes

- ea24f82: Replace non-null assertions and depth-≥2 optional chains with explicit guards (`invariant`/`assertDefined` from `@moxxy/sdk`) across the provider, embeddings, memory, mcp, browser, view, terminal, collab, stt, and voice-admin plugins. Behavior-preserving: normal-absence paths (streaming heartbeats, optional hooks, best-effort cleanup) keep their silent skips; only impossible-by-construction absences now fail loudly at the assumption site.
- Updated dependencies [ea24f82]
- Updated dependencies [d99087f]
- Updated dependencies [f360bf6]
  - @moxxy/plugin-provider-anthropic@0.29.0
  - @moxxy/sdk@0.29.0
  - @moxxy/plugin-oauth@0.29.0

## 0.28.1

### Patch Changes

- Updated dependencies [6c0af71]
  - @moxxy/sdk@0.28.1
  - @moxxy/plugin-oauth@0.28.1
  - @moxxy/plugin-provider-anthropic@0.28.1

## 0.28.0

### Patch Changes

- Updated dependencies [3e4b2b4]
- Updated dependencies [e4e2941]
  - @moxxy/sdk@0.28.0
  - @moxxy/plugin-oauth@0.28.0
  - @moxxy/plugin-provider-anthropic@0.28.0

## 0.27.0

### Patch Changes

- Updated dependencies [03e5f87]
- Updated dependencies [e791484]
- Updated dependencies [49b1d73]
- Updated dependencies [3b27404]
- Updated dependencies [0b6f40e]
- Updated dependencies [2cff46b]
- Updated dependencies [2cef8e1]
- Updated dependencies [98f545c]
- Updated dependencies [ee2967d]
- Updated dependencies [2a35357]
- Updated dependencies [67a3387]
- Updated dependencies [be28d55]
  - @moxxy/plugin-oauth@0.27.0
  - @moxxy/sdk@0.27.0
  - @moxxy/plugin-provider-anthropic@0.27.0

## 0.26.0

### Patch Changes

- Updated dependencies [8c70f3c]
- Updated dependencies [8c70f3c]
- Updated dependencies [ce56ef6]
- Updated dependencies [386e526]
  - @moxxy/sdk@0.26.0
  - @moxxy/plugin-oauth@0.26.0
  - @moxxy/plugin-provider-anthropic@0.26.0

## 0.25.0

### Patch Changes

- @moxxy/sdk@0.25.0
- @moxxy/plugin-provider-anthropic@0.25.0
- @moxxy/plugin-oauth@0.0.38

## 0.24.1

### Patch Changes

- @moxxy/sdk@0.24.1
- @moxxy/plugin-provider-anthropic@0.24.1
- @moxxy/plugin-oauth@0.0.37

## 0.24.0

### Patch Changes

- Updated dependencies [f71c8bd]
  - @moxxy/sdk@0.24.0
  - @moxxy/plugin-oauth@0.0.36
  - @moxxy/plugin-provider-anthropic@0.24.0

## 0.23.0

### Patch Changes

- Updated dependencies [aec6e0e]
  - @moxxy/sdk@0.23.0
  - @moxxy/plugin-oauth@0.0.35
  - @moxxy/plugin-provider-anthropic@0.23.0

## 0.22.0

### Patch Changes

- Updated dependencies [48542df]
- Updated dependencies [f980349]
- Updated dependencies [1dc1697]
- Updated dependencies [069cd0e]
  - @moxxy/sdk@0.22.0
  - @moxxy/plugin-oauth@0.0.34
  - @moxxy/plugin-provider-anthropic@0.22.0

## 0.21.1

### Patch Changes

- @moxxy/sdk@0.21.1
- @moxxy/plugin-provider-anthropic@0.21.1
- @moxxy/plugin-oauth@0.0.33

## 0.21.0

### Patch Changes

- Updated dependencies [074f845]
- Updated dependencies [3a4b604]
  - @moxxy/sdk@0.21.0
  - @moxxy/plugin-oauth@0.0.32
  - @moxxy/plugin-provider-anthropic@0.21.0

## 0.1.27

### Patch Changes

- Updated dependencies [2ccd62e]
- Updated dependencies [9bff8a1]
- Updated dependencies [bddaa83]
- Updated dependencies [5c1c334]
- Updated dependencies [2ccd62e]
  - @moxxy/sdk@0.20.0
  - @moxxy/plugin-oauth@0.0.31
  - @moxxy/plugin-provider-anthropic@0.2.8

## 0.1.26

### Patch Changes

- Updated dependencies [08f927a]
  - @moxxy/sdk@0.19.0
  - @moxxy/plugin-oauth@0.0.30
  - @moxxy/plugin-provider-anthropic@0.2.7

## 0.1.25

### Patch Changes

- Updated dependencies [e4fe785]
  - @moxxy/sdk@0.18.0
  - @moxxy/plugin-oauth@0.0.29
  - @moxxy/plugin-provider-anthropic@0.2.6

## 0.1.24

### Patch Changes

- Updated dependencies [0d6df6e]
  - @moxxy/sdk@0.17.0
  - @moxxy/plugin-oauth@0.0.28
  - @moxxy/plugin-provider-anthropic@0.2.5

## 0.1.23

### Patch Changes

- Updated dependencies [648c966]
  - @moxxy/sdk@0.16.1
  - @moxxy/plugin-oauth@0.0.27
  - @moxxy/plugin-provider-anthropic@0.2.4

## 0.1.22

### Patch Changes

- Updated dependencies [b19d401]
  - @moxxy/sdk@0.16.0
  - @moxxy/plugin-oauth@0.0.26
  - @moxxy/plugin-provider-anthropic@0.2.3

## 0.1.21

### Patch Changes

- Updated dependencies [92fecb8]
  - @moxxy/sdk@0.15.2
  - @moxxy/plugin-oauth@0.0.25
  - @moxxy/plugin-provider-anthropic@0.2.2

## 0.1.20

### Patch Changes

- Updated dependencies [e762d40]
  - @moxxy/sdk@0.15.1
  - @moxxy/plugin-oauth@0.0.24
  - @moxxy/plugin-provider-anthropic@0.2.1

## 0.1.19

### Patch Changes

- Updated dependencies [6c48c28]
  - @moxxy/plugin-provider-anthropic@0.2.0

## 0.1.18

### Patch Changes

- Updated dependencies [cbf115b]
  - @moxxy/sdk@0.15.0
  - @moxxy/plugin-oauth@0.0.23
  - @moxxy/plugin-provider-anthropic@0.1.17

## 0.1.17

### Patch Changes

- Updated dependencies [50a5b38]
- Updated dependencies [50a5b38]
- Updated dependencies [50a5b38]
  - @moxxy/sdk@0.14.5
  - @moxxy/plugin-oauth@0.0.22
  - @moxxy/plugin-provider-anthropic@0.1.16

## 0.1.16

### Patch Changes

- Updated dependencies [897a1fc]
- Updated dependencies [897a1fc]
  - @moxxy/plugin-oauth@0.0.21
  - @moxxy/sdk@0.14.4
  - @moxxy/plugin-provider-anthropic@0.1.15

## 0.1.15

### Patch Changes

- Updated dependencies [5f20dab]
  - @moxxy/sdk@0.14.3
  - @moxxy/plugin-oauth@0.0.20
  - @moxxy/plugin-provider-anthropic@0.1.14

## 0.1.14

### Patch Changes

- Updated dependencies [091ef41]
  - @moxxy/sdk@0.14.2
  - @moxxy/plugin-oauth@0.0.19
  - @moxxy/plugin-provider-anthropic@0.1.13

## 0.1.13

### Patch Changes

- Updated dependencies [640d036]
  - @moxxy/sdk@0.14.1
  - @moxxy/plugin-oauth@0.0.18
  - @moxxy/plugin-provider-anthropic@0.1.12

## 0.1.12

### Patch Changes

- Updated dependencies [e1fb6a6]
- Updated dependencies [e1fb6a6]
  - @moxxy/sdk@0.14.0
  - @moxxy/plugin-oauth@0.0.17
  - @moxxy/plugin-provider-anthropic@0.1.11

## 0.1.11

### Patch Changes

- Updated dependencies [89ad994]
  - @moxxy/sdk@0.13.0
  - @moxxy/plugin-oauth@0.0.16
  - @moxxy/plugin-provider-anthropic@0.1.10

## 0.1.10

### Patch Changes

- Updated dependencies [33e9640]
- Updated dependencies [143264a]
- Updated dependencies [7366a09]
- Updated dependencies [951f374]
  - @moxxy/sdk@0.12.0
  - @moxxy/plugin-provider-anthropic@0.1.9
  - @moxxy/plugin-oauth@0.0.15

## 0.1.9

### Patch Changes

- Updated dependencies [aacdf1d]
  - @moxxy/sdk@0.11.0
  - @moxxy/plugin-oauth@0.0.14
  - @moxxy/plugin-provider-anthropic@0.1.8

## 0.1.8

### Patch Changes

- Updated dependencies [2796066]
  - @moxxy/sdk@0.10.0
  - @moxxy/plugin-oauth@0.0.13
  - @moxxy/plugin-provider-anthropic@0.1.7

## 0.1.7

### Patch Changes

- 1e4ed09: chore(debt): unify tunnel spawning, finish MoxxyError adoption, retire stale casts

  Round-3 tech-debt drawdown:

  - **Tunnel unification (P2 #4).** New `spawnCliTunnel` + `isCliTunnelAvailable` exports on
    `@moxxy/sdk` own the spawn → parse-URL → resolve/reject lifecycle and no-orphan child
    cleanup for CLI tunnels. cloudflared/ngrok (channel-web) are now thin configs over it,
    and the webhooks plugin consumes registered `TunnelProviderDef`s instead of its own
    `startTunnel` (same URLs parsed, same teardown/pid/stop surface). channel-web's
    `child-cleanup.ts` is removed (folded into the SDK helper).
  - **MoxxyError adoption (P2 #5).** User-facing throws migrated to typed `MoxxyError`:
    oauth_authorize missing deviceUrl/authUrl (`TOOL_ERROR`), vault placeholder missing entry
    (`CONFIG_INVALID`), vault_get not-found (`TOOL_ERROR`), unsupported vault file
    (`VAULT_CORRUPT`). Internal invariant throws stay plain `Error`.
  - **Casts / hardcoded values (P3 #8).** Removed the `as unknown` exec-allowlist cast in
    plugin-security (CapabilitySpec.commands is now typed), tightened the Anthropic provider's
    `requestBody`/`countTokens` casts to the SDK's real param types (narrow, commented casts
    only where the SDK literal-narrows `media_type`), and corrected stale hardcoded model
    context windows (opus-4-7 / sonnet-4-6 are 1M, not 800k/200k) + maxOutputTokens.
  - **RemoteSession seam casts (P1 #1).** Dropped the redundant `as unknown as SessionLike`
    and command-handler casts in `desktop-host` (RemoteSession implements ClientSession →
    SessionLike; CommandContext.session is `unknown`).

- Updated dependencies [1e4ed09]
- Updated dependencies [4a8ec5d]
- Updated dependencies [6afc4c0]
  - @moxxy/sdk@0.9.0
  - @moxxy/plugin-oauth@0.0.12
  - @moxxy/plugin-provider-anthropic@0.1.6

## 0.1.6

### Patch Changes

- Updated dependencies [cf2f651]
- Updated dependencies [cf2f651]
- Updated dependencies [cf2f651]
- Updated dependencies [cf2f651]
  - @moxxy/sdk@0.8.1
  - @moxxy/plugin-provider-anthropic@0.1.5
  - @moxxy/plugin-oauth@0.0.11

## 0.1.5

### Patch Changes

- 05d643a: Serialize OAuth refreshes of single-use rotating refresh tokens (claude-code, openai-codex) and stop the vault from clobbering other writers. Refresh+persist now runs under a per-credential lock (new `withCredentialLock` in plugin-oauth: in-process mutex + best-effort O_EXCL lockfile with stale takeover under `<moxxy home>/locks`), so concurrent consumers — a second stream, the whisper-stt transcriber, or another moxxy process — coalesce into ONE IdP call and adopt the winner's rotated tokens instead of burning them; an invalid_grant after a concurrent rotation re-reads the vault and retries once with the fresher refresh token before declaring re-auth needed (CodexProvider gains a `reloadTokens` hook for this). `VaultStore` no longer persists a whole-file in-memory snapshot (last-writer-wins): every read/mutation folds the on-disk file back in (mtime-gated, newer-`updatedAt`-wins per key) before the atomic rename, so two processes writing different keys both survive.
- Updated dependencies [0326fb0]
- Updated dependencies [2e4bc37]
- Updated dependencies [05d643a]
- Updated dependencies [f3c798f]
- Updated dependencies [0326fb0]
  - @moxxy/sdk@0.8.0
  - @moxxy/plugin-oauth@0.0.10
  - @moxxy/plugin-provider-anthropic@0.1.4

## 0.1.4

### Patch Changes

- Updated dependencies [85f9b91]
  - @moxxy/sdk@0.7.0
  - @moxxy/plugin-oauth@0.0.9
  - @moxxy/plugin-provider-anthropic@0.1.3

## 0.1.3

### Patch Changes

- Updated dependencies [eac83e5]
  - @moxxy/sdk@0.6.0
  - @moxxy/plugin-oauth@0.0.8
  - @moxxy/plugin-provider-anthropic@0.1.2

## 0.1.2

### Patch Changes

- Updated dependencies [b928391]
  - @moxxy/sdk@0.5.1
  - @moxxy/plugin-oauth@0.0.7
  - @moxxy/plugin-provider-anthropic@0.1.1

## 0.1.1

### Patch Changes

- fad9d6b: Make `moxxy login claude-code` resilient to Anthropic's transient OAuth 500s.

  Anthropic's OAuth endpoints (`claude.ai/oauth/authorize` and the
  `console.anthropic.com/v1/oauth/token` exchange) intermittently return an
  `Internal server error` on the first hit — the identical request then succeeds
  on retry. The token-exchange 500 previously aborted the whole sign-in, forcing
  a full browser re-auth. `postClaudeToken` now retries transient failures
  (5xx / 429 / network errors) up to 3 attempts with a short backoff, while
  deterministic 4xx (bad/expired/already-used code, `invalid_grant`) still surface
  immediately. On exhaustion the error carries an actionable "wait and re-run"
  hint instead of a raw API dump. The browser sign-in instructions also note that
  the authorize page may need a "Try again" click on the first attempt.

## 0.1.0

### Minor Changes

- ad26425: Add a `claude-code` provider so Claude Pro/Max subscribers can use moxxy with
  their subscription instead of a pay-as-you-go API key.

  - New `@moxxy/plugin-provider-claude-code`: talks to the standard Anthropic
    Messages API with a Claude Code OAuth bearer token (`anthropic-beta:
oauth-2025-04-20` + the required "You are Claude Code…" system preamble).
  - Two ways to authenticate: paste a token from `claude setup-token` (or set
    `CLAUDE_CODE_OAUTH_TOKEN`), or run `moxxy login claude-code` for an
    interactive out-of-band OAuth sign-in. Access tokens refresh automatically.
  - `@moxxy/plugin-provider-anthropic`: `AnthropicProvider` gained an OAuth mode
    (bearer auth + system preamble + refresh-on-401); the API-key path is
    unchanged.
  - `@moxxy/sdk`: `ProviderAuthContext` gained an optional `prompt()` so auth
    flows can ask the user to paste a code/token (used by the out-of-band flow).

### Patch Changes

- Updated dependencies [ad26425]
- Updated dependencies [e64aa0e]
  - @moxxy/plugin-provider-anthropic@0.1.0
  - @moxxy/sdk@0.5.0
  - @moxxy/plugin-oauth@0.0.6
