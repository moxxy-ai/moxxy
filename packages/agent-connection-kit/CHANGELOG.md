# @moxxy/agent-connection-kit

## 0.5.2

### Patch Changes

- Updated dependencies [cd916ea]
- Updated dependencies [9712c69]
- Updated dependencies [a8eb123]
- Updated dependencies [07235a8]
  - @moxxy/sdk@0.56.0

## 0.5.1

### Patch Changes

- Updated dependencies [54efba6]
  - @moxxy/sdk@0.55.1

## 0.5.0

### Minor Changes

- a7af989: Your skills reach Claude Code, Codex, OpenCode and Antigravity from `~/.moxxy/skills`, the project, the folders in `skills.extraDirs` and the plugins you installed. A skill you save or change counts from your next message.

  For plugin authors: `Skill` says which `plugin` it came with, and `skillInstructions` gives the text of a skill with its folder. `discoverSkills` and `startSkillDiscovery` take `cwd`. `@moxxy/sdk/server` gains `projectFolder`, `repositoryRoot`, `isInsideFolder`, `leadsInto` and `staysInFolder`. An `McpToolHandler` can offer `skills` (`McpSkillSource`) to an agent that takes skills from an MCP server. `buildSynthesizeSkillPlugin` takes `rescanBeforeTurns` instead of `rescanBeforeAgentTurns`.

- a7af989: The Agents pane shows what the background commands of Claude, Codex and OpenCode 2 print while they run, and you can stop them there.

### Patch Changes

- a7af989: The app, its chats and the terminal open sooner. You can write while a chat starts, and the message goes out by itself when the chat is ready.

  For plugin authors: `loadOnce` from `@moxxy/sdk` loads a library on first use. `startSkillDiscovery` from `@moxxy/core` begins with the skill folders it knows and takes the plugins' folders later. Plugins stay separate packages, imports stay the same, and browser and mobile builds still get the separate files.

- 658f3ef: A chat with nothing to do for 15 minutes gives its memory back and stays in the list. Open it or write to it, and it goes on in the same mode, on the same connection and with what you allowed.

  For plugin authors: with the `onIdleCheck` hook of `@moxxy/sdk` a plugin says whether it still needs the process of its chat. A plugin with an `onShutdown` and without this hook keeps that process running.

- Updated dependencies [a7af989]
- Updated dependencies [a7af989]
- Updated dependencies [a7af989]
- Updated dependencies [a7af989]
- Updated dependencies [658f3ef]
- Updated dependencies [a7af989]
  - @moxxy/sdk@0.55.0

## 0.4.1

### Patch Changes

- Updated dependencies [a82e594]
  - @moxxy/sdk@0.54.1

## 0.4.0

### Minor Changes

- f5af1a3: An agent says in one short sentence what it is about to do before it uses its first tool, in the language of the request, so its own words soon replace "I'm working on your request.". API providers get the rule with Moxxy's conduct note, Claude Code, Codex and OpenCode through the instructions of Moxxy's MCP server. A question that needs no tool is still answered directly.

  Google Antigravity now follows Moxxy's two rules for agents, the feminine form and this first sentence. It never put the server's instructions in its prompt, so Moxxy sends them beside the first message of a session.

### Patch Changes

- Updated dependencies [f5af1a3]
- Updated dependencies [8210cb3]
  - @moxxy/sdk@0.54.0

## 0.3.1

### Patch Changes

- @moxxy/sdk@0.53.1

## 0.3.0

### Minor Changes

- fc849b4: Connect Google Antigravity with a Google account, see the active model and use Moxxy tools and parallel subagents in a resumable chat. Clear account models on sign-out, show when a subagent was stopped and offer Update only for supported installations. Keep the indicator at 100% when Google refuses a request before the usage report catches up.

### Patch Changes

- Updated dependencies [8040fdd]
  - @moxxy/sdk@0.53.0

## 0.2.10

### Patch Changes

- 7311945: Moxxy now asks Codex, Claude Code and OpenCode to use feminine forms such as “sprawdziłam” and “jestem gotowa” when speaking about themselves. The same rule in chat and voice now explicitly preserves quotes and text repeated verbatim.
- Updated dependencies [7311945]
- Updated dependencies [0c5189b]
- Updated dependencies [9769ca1]
  - @moxxy/sdk@0.52.0

## 0.2.9

### Patch Changes

- e7fe0d6: With OpenCode, the screenshots of Computer Use and Moxxy Browser are now temporary too. OpenCode runs Moxxy's tools inside its own `execute` tool and reports their pictures a second time; that copy was kept as an ordinary picture, so every screenshot file of the turn stayed on disk and in Media. A copy of a working screenshot is now working too, so after a finished turn only the newest one is left, as with Claude Code and Codex.
- Updated dependencies [31d5aa3]
- Updated dependencies [e3b63ab]
- Updated dependencies [f31e2fc]
  - @moxxy/sdk@0.51.0

## 0.2.8

### Patch Changes

- @moxxy/sdk@0.50.5

## 0.2.7

### Patch Changes

- Updated dependencies [f5fc936]
  - @moxxy/sdk@0.50.4

## 0.2.6

### Patch Changes

- 7705890: When Codex, Claude Code or OpenCode has its own MCP server with the same name as one in Moxxy, MCP settings can now pick which copy new chats use. The agent's own copy stays the default. If the agent reports that its copy failed or needs a sign-in, the chat uses Moxxy's copy (Codex and Claude Code report this; OpenCode does not). Moxxy now also reads OpenCode 2's own MCP servers, which it used to miss.

  Claude Code's spelling of its server names is kept across restarts, so a server moved to Moxxy's copy is hidden from Claude even when the two names differ only in case. While the agent is still being asked, the settings show a placeholder where the picker will be.

  Add MCP servers by pasting a configuration or endpoint into Settings. Assisted setup shows progress, approvals and the result in the dialog and leaves the chat history intact.

- Updated dependencies [7705890]
  - @moxxy/sdk@0.50.3

## 0.2.5

### Patch Changes

- @moxxy/sdk@0.50.2

## 0.2.4

### Patch Changes

- @moxxy/sdk@0.50.1

## 0.2.3

### Patch Changes

- Updated dependencies [13507cf]
  - @moxxy/sdk@0.50.0

## 0.2.2

### Patch Changes

- e1df0ea: Codex and OpenCode chats no longer hang when the agent's message holds a line separator. JSON allows the characters U+2028 and U+2029 raw inside a string, and Codex sends them that way, for example in a web page title kept in a thread's history. Moxxy read the agent's output with `node:readline`, which also ends a line at those characters, so such a message was cut in two and lost. A resumed thread whose history held one never answered, and the chat showed a turn running with nothing happening. Moxxy now ends a line only at a newline, and reports a line that is not JSON once per connection, by its size only, with `NODE_DEBUG=moxxy`.
  - @moxxy/sdk@0.49.2

## 0.2.1

### Patch Changes

- Updated dependencies [15bc6b1]
  - @moxxy/sdk@0.49.1

## 0.2.0

### Minor Changes

- ee0e285: Settings → Providers: one "Check for updates" button now sits on the "SDK · OAuth login" heading instead of hiding in each agent's menu, and the agents are checked again on their own when a sign-in from Settings ends and when you come back to the window (at most every 30 seconds), so a sign-in done in a terminal shows without a click. A signed-in agent's menu has "Sign out", which asks first and then signs Claude, Codex or OpenCode out the same way the terminal does (`provider.logout` runs `moxxy login logout <provider>`). In the chat list, a run that waits on you for an approval or a question says "Needs you" beside its name, with an amber dot on its avatar, so it no longer looks the same as a finished one.

  Signing out first ends the agent's live sessions on every runner (runner protocol v34, `provider.closeAgentSessions`, backed by the new `agentCli.closeSessions` hook and `AgentSessionPool.endAll`): a running `codex app-server` holds the account and wrote it back after `codex logout`, so the agent stayed signed in. A sign-out waits while a turn runs.

### Patch Changes

- Updated dependencies [ee0e285]
- Updated dependencies [2a163eb]
  - @moxxy/sdk@0.49.0

## 0.1.8

### Patch Changes

- 677ee41: Claude, Codex and OpenCode no longer inherit two settings meant only for Moxxy's own process. `ELECTRON_RUN_AS_NODE` made an Electron app the agent opened, such as VS Code, start as plain Node. The app's own module folders on `NODE_PATH` were searched by every `node` the agent ran. Folders you put on `NODE_PATH` yourself stay.
- 88d6e30: Claude and Codex no longer inherit Moxxy's own `MOXXY_*` variables. OpenCode already worked this way. The browser bridge token was readable by every command the agent ran. A `moxxy` command run by the agent joined the conversation's own runner instead of starting its own. `MOXXY_HOME` stays, so an isolated Moxxy keeps its own folder.
- 0116cb4: On Windows, Codex installed with npm whose `codex.exe` sits in a `node_modules` folder above the install no longer opens a console window. Before, every conversation with it kept a black window over the desktop. Moxxy now looks for `codex.exe` in every folder Codex's own `codex.js` looks in, and starts it directly.
  - @moxxy/sdk@0.48.4

## 0.1.7

### Patch Changes

- 15beb98: On Windows, Codex installed with pnpm no longer opens a console window. Before, every conversation with it kept a black window over the desktop, and short ones flashed at start-up. Moxxy now starts Codex's own `codex.exe` from pnpm's store, as it already did for npm, instead of its `codex.js`, which opened that window.
- Updated dependencies [757d4d0]
- Updated dependencies [98ecfa5]
  - @moxxy/sdk@0.48.3

## 0.1.6

### Patch Changes

- @moxxy/sdk@0.48.2

## 0.1.5

### Patch Changes

- @moxxy/sdk@0.48.1

## 0.1.4

### Patch Changes

- @moxxy/sdk@0.48.0

## 0.1.3

### Patch Changes

- Updated dependencies [89457c4]
  - @moxxy/sdk@0.47.1

## 0.1.2

### Patch Changes

- 53709f4: Move @hono/node-server to 2.1.3, the fix for GHSA-rmxm-3fg6-px4f (`serveStatic` decoded the request path twice, so a static path could slip past middleware). It reaches Moxxy through the MCP SDK's HTTP server.
- Updated dependencies [1e49040]
- Updated dependencies [5f83fb5]
- Updated dependencies [3879896]
- Updated dependencies [24bd7f3]
  - @moxxy/sdk@0.47.0

## 0.1.1

### Patch Changes

- Updated dependencies [546836d]
  - @moxxy/sdk@0.46.0

## 0.1.0

### Minor Changes

- 71e90e5: You can now see what Claude's and Codex's background work does. The desktop's work panel has an Agents pane listing the chat's helpers and the commands the agent left running. Picking one opens its mini chat (the helper's task, what it said and the tools it called, its answer) or what a command printed when it ended, with Stop while it runs. "Agent continued" in the chat opens the work that ended there instead of repeating its name in a box, the pane can point back at that entry, and a line above the message box says what runs in the background. A helper's steps now show as they happen, not at the agent's next turn, and work the person stopped on Codex opens no empty "Agent continued" turn. Every surface reads the same records: the list of what runs now is part of the session's info, so a restarted runner shows nothing stale running.

  The SDK adds the `subagent_message`, `background_work` and `background_work_ended` agent step events, `subagent_completed.stopped`, `AgentBackgroundWork`, `AgentWorkEnd`, `AgentActivity`, `agentActivityRecord`, `isAgentWorkEvent`, `isSubagentEvent` (also in the browser-safe `@moxxy/sdk/agent-work` entry), `LLMProvider.onAgentActivity` and `stopBackgroundWork`, `AgentTurnStart.workId`, `TriggerOrigin.workId`, `SessionInfo.backgroundWork` and `ClientSession.stopBackgroundWork`. Runner protocol v29 adds `session.stopBackgroundWork`. `@moxxy/agent-connection-kit`'s `AgentSessionPool` gains `onActivity`, `activity` and `running`.

- 436496c: Agent connections can lend Moxxy's tools as a catalog of three small tools (`find_tools`, `describe_tools`, `call_tool`) instead of every tool one by one (`moxxyToolsHandler` / `idleToolsHandler` option `{ catalog: true }`). The catalog names the tool groups (an MCP server, or tools sharing a prefix such as `browser`), sorted so it reads the same however the tools were registered and the agent's prompt cache keeps matching; the agent looks a tool up and reads its input only when it wants it, and `call_tool` runs the real tool in the turn, so the chat shows that tool and never the catalog steps.

  ChatGPT — Codex agent: Moxxy's tools now reach Codex as that catalog. Lent one by one, their full descriptions went with every request Codex made, tens of thousands of tokens once the person's MCP servers were set up. Codex's own tools, skills and MCP servers are unchanged.

  Claude Agent: Moxxy's tools now reach Claude as that catalog too. Claude listed every one of them by name in each request, hundreds once the person's MCP servers were set up. Claude's own tools, skills and MCP servers are unchanged.

- 6e54a6b: Claude Agent connection: the `claude-code` provider now hands each turn to Claude Code itself through the Claude Agent SDK (installed into `~/.moxxy` the first time the connection is used), on the Claude Pro/Max sign-in. Claude keeps its own prompt, tools, skills and settings; Moxxy shows what it does, asks before each of its tools with the permission rules applied, shows its questions, runs plan and goal mode through Claude's own, and lends it Moxxy's tools over a local MCP server. The text mode and its `<moxxy_tool_calls>` protocol are gone. The SDK adds `req.sessionId` to `agentStep`, a `goal` event, and `onAgentGoal`, through which goal mode ends when the agent says its goal is met. `@moxxy/agent-connection-kit` is now published, since the connection installs from npm.
- 8472068: ChatGPT — Codex agent connection: the new `codex-agent` provider (`@moxxy/plugin-provider-codex-agent`) hands each turn to Codex itself through `codex app-server`, on the ChatGPT sign-in of the person's installed Codex CLI. Codex keeps its own instructions, config, tools, skills and MCP servers; Moxxy shows what it does and its approvals, turns its plan-mode questions into Moxxy questions and its plan into the plan card, runs goal mode through Codex's own thread goal (ending when Codex says it is met), and lends it Moxxy's tools over a local MCP server. Auto-approve gives only the current conversation's Codex full access; `~/.codex/config.toml` is never edited. The SDK adds a `plan` agent event and `onAgentPlan`, through which plan mode shows an agent's own plan in its card. `@moxxy/agent-connection-kit` gains `Inbox`, `untilStopped` and `transcript`. The `openai-codex` provider is now labelled "ChatGPT — Moxxy".

### Patch Changes

- d2de3a1: Updating OpenCode 1 to OpenCode 2 works. OpenCode 1's own `opencode upgrade` stays on version 1 and still reports success, so the update seemed to finish while OpenCode stayed on 1.19. When the installed OpenCode is a major release behind the latest one, Moxxy now runs `opencode upgrade --major`. This is OpenCode's own command, and it replaces version 1 with version 2 the way it was installed, so the computer does not end up with two `opencode` programs. New OpenCode installs on macOS and Linux use OpenCode 2's installer (`opencode.ai/v2/install`), because `opencode.ai/install` still installs OpenCode 1.
- 332e4c2: Collaborative mode is gone. The desktop no longer has a Collaborate tab, the terminal no longer has `/collab`, and the CLI no longer has the internal `moxxy collab` and `moxxy agent` commands. The `@moxxy/mode-collaborative` and `@moxxy/plugin-collab` packages are no longer bundled and were removed from the repo and from the install catalog. The `collab.*` desktop IPC commands and events and the `CollabRunSummary` type were removed, along with `CollaborationBlock` and its views in `@moxxy/chat-model`. Collaboration events in old saved runs are no longer shown.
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
- Updated dependencies [2160501]
- Updated dependencies [2b9c87f]
- Updated dependencies [332e4c2]
- Updated dependencies [a06de31]
- Updated dependencies [066a949]
- Updated dependencies [fa44b8c]
  - @moxxy/sdk@0.45.0
