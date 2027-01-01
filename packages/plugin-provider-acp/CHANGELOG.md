# @moxxy/plugin-provider-acp

## 0.56.0

### Patch Changes

- Updated dependencies [cd916ea]
- Updated dependencies [9712c69]
- Updated dependencies [a8eb123]
- Updated dependencies [07235a8]
  - @moxxy/sdk@0.56.0
  - @moxxy/agent-connection-kit@0.5.2

## 0.55.1

### Patch Changes

- Updated dependencies [54efba6]
  - @moxxy/sdk@0.55.1
  - @moxxy/agent-connection-kit@0.5.1

## 0.55.0

### Minor Changes

- a7af989: The Agents pane shows what the background commands of Claude, Codex and OpenCode 2 print while they run, and you can stop them there.

### Patch Changes

- a7af989: Your skills reach Claude Code, Codex, OpenCode and Antigravity from `~/.moxxy/skills`, the project, the folders in `skills.extraDirs` and the plugins you installed. A skill you save or change counts from your next message.

  For plugin authors: `Skill` says which `plugin` it came with, and `skillInstructions` gives the text of a skill with its folder. `discoverSkills` and `startSkillDiscovery` take `cwd`. `@moxxy/sdk/server` gains `projectFolder`, `repositoryRoot`, `isInsideFolder`, `leadsInto` and `staysInFolder`. An `McpToolHandler` can offer `skills` (`McpSkillSource`) to an agent that takes skills from an MCP server. `buildSynthesizeSkillPlugin` takes `rescanBeforeTurns` instead of `rescanBeforeAgentTurns`.

- 658f3ef: A chat with nothing to do for 15 minutes gives its memory back and stays in the list. Open it or write to it, and it goes on in the same mode, on the same connection and with what you allowed.

  For plugin authors: with the `onIdleCheck` hook of `@moxxy/sdk` a plugin says whether it still needs the process of its chat. A plugin with an `onShutdown` and without this hook keeps that process running.

- a7af989: Auto-approve is one switch for a conversation, in the desktop, the terminal, Telegram and Discord. With it off, OpenCode asks before it runs a command, changes a file or opens a web page.

  For plugin authors: `waitUpTo` from `@moxxy/sdk` waits for a piece of work, but no longer than the time you give it.

- Updated dependencies [a7af989]
- Updated dependencies [a7af989]
- Updated dependencies [a7af989]
- Updated dependencies [a7af989]
- Updated dependencies [658f3ef]
- Updated dependencies [a7af989]
  - @moxxy/sdk@0.55.0
  - @moxxy/agent-connection-kit@0.5.0

## 0.54.1

### Patch Changes

- Updated dependencies [a82e594]
  - @moxxy/sdk@0.54.1
  - @moxxy/agent-connection-kit@0.4.1

## 0.54.0

### Minor Changes

- f5af1a3: An agent says in one short sentence what it is about to do before it uses its first tool, in the language of the request, so its own words soon replace "I'm working on your request.". API providers get the rule with Moxxy's conduct note, Claude Code, Codex and OpenCode through the instructions of Moxxy's MCP server. A question that needs no tool is still answered directly.

  Google Antigravity now follows Moxxy's two rules for agents, the feminine form and this first sentence. It never put the server's instructions in its prompt, so Moxxy sends them beside the first message of a session.

### Patch Changes

- Updated dependencies [f5af1a3]
- Updated dependencies [8210cb3]
  - @moxxy/sdk@0.54.0
  - @moxxy/agent-connection-kit@0.4.0

## 0.53.1

### Patch Changes

- @moxxy/sdk@0.53.1
- @moxxy/agent-connection-kit@0.3.1

## 0.53.0

### Minor Changes

- fc849b4: Connect Google Antigravity with a Google account, see the active model and use Moxxy tools and parallel subagents in a resumable chat. Clear account models on sign-out, show when a subagent was stopped and offer Update only for supported installations. Keep the indicator at 100% when Google refuses a request before the usage report catches up.

### Patch Changes

- Updated dependencies [fc849b4]
- Updated dependencies [8040fdd]
  - @moxxy/agent-connection-kit@0.3.0
  - @moxxy/sdk@0.53.0

## 0.52.0

### Patch Changes

- Updated dependencies [7311945]
- Updated dependencies [0c5189b]
- Updated dependencies [9769ca1]
  - @moxxy/agent-connection-kit@0.2.10
  - @moxxy/sdk@0.52.0

## 0.51.0

### Patch Changes

- e7fe0d6: With OpenCode, the screenshots of Computer Use and Moxxy Browser are now temporary too. OpenCode runs Moxxy's tools inside its own `execute` tool and reports their pictures a second time; that copy was kept as an ordinary picture, so every screenshot file of the turn stayed on disk and in Media. A copy of a working screenshot is now working too, so after a finished turn only the newest one is left, as with Claude Code and Codex.
- e3b63ab: Agent connections can see an earlier attached picture when they recall it after a conversation is summarized or reopened. Moxxy uses the saved attachment in the current conversation and reports when the image is unavailable.
- Updated dependencies [31d5aa3]
- Updated dependencies [e7fe0d6]
- Updated dependencies [e3b63ab]
- Updated dependencies [f31e2fc]
  - @moxxy/sdk@0.51.0
  - @moxxy/agent-connection-kit@0.2.9

## 0.50.5

### Patch Changes

- @moxxy/sdk@0.50.5
- @moxxy/agent-connection-kit@0.2.8

## 0.50.4

### Patch Changes

- Updated dependencies [f5fc936]
  - @moxxy/sdk@0.50.4
  - @moxxy/agent-connection-kit@0.2.7

## 0.50.3

### Patch Changes

- 7705890: When Codex, Claude Code or OpenCode has its own MCP server with the same name as one in Moxxy, MCP settings can now pick which copy new chats use. The agent's own copy stays the default. If the agent reports that its copy failed or needs a sign-in, the chat uses Moxxy's copy (Codex and Claude Code report this; OpenCode does not). Moxxy now also reads OpenCode 2's own MCP servers, which it used to miss.

  Claude Code's spelling of its server names is kept across restarts, so a server moved to Moxxy's copy is hidden from Claude even when the two names differ only in case. While the agent is still being asked, the settings show a placeholder where the picker will be.

  Add MCP servers by pasting a configuration or endpoint into Settings. Assisted setup shows progress, approvals and the result in the dialog and leaves the chat history intact.

- Updated dependencies [7705890]
  - @moxxy/sdk@0.50.3
  - @moxxy/agent-connection-kit@0.2.6

## 0.50.2

### Patch Changes

- @moxxy/sdk@0.50.2
- @moxxy/agent-connection-kit@0.2.5

## 0.50.1

### Patch Changes

- @moxxy/sdk@0.50.1
- @moxxy/agent-connection-kit@0.2.4

## 0.50.0

### Patch Changes

- Updated dependencies [13507cf]
  - @moxxy/sdk@0.50.0
  - @moxxy/agent-connection-kit@0.2.3

## 0.49.2

### Patch Changes

- e1df0ea: Codex and OpenCode chats no longer hang when the agent's message holds a line separator. JSON allows the characters U+2028 and U+2029 raw inside a string, and Codex sends them that way, for example in a web page title kept in a thread's history. Moxxy read the agent's output with `node:readline`, which also ends a line at those characters, so such a message was cut in two and lost. A resumed thread whose history held one never answered, and the chat showed a turn running with nothing happening. Moxxy now ends a line only at a newline, and reports a line that is not JSON once per connection, by its size only, with `NODE_DEBUG=moxxy`.
- Updated dependencies [e1df0ea]
  - @moxxy/agent-connection-kit@0.2.2
  - @moxxy/sdk@0.49.2

## 0.49.1

### Patch Changes

- Updated dependencies [15bc6b1]
  - @moxxy/sdk@0.49.1
  - @moxxy/agent-connection-kit@0.2.1

## 0.49.0

### Patch Changes

- ee0e285: Settings → Providers: one "Check for updates" button now sits on the "SDK · OAuth login" heading instead of hiding in each agent's menu, and the agents are checked again on their own when a sign-in from Settings ends and when you come back to the window (at most every 30 seconds), so a sign-in done in a terminal shows without a click. A signed-in agent's menu has "Sign out", which asks first and then signs Claude, Codex or OpenCode out the same way the terminal does (`provider.logout` runs `moxxy login logout <provider>`). In the chat list, a run that waits on you for an approval or a question says "Needs you" beside its name, with an amber dot on its avatar, so it no longer looks the same as a finished one.

  Signing out first ends the agent's live sessions on every runner (runner protocol v34, `provider.closeAgentSessions`, backed by the new `agentCli.closeSessions` hook and `AgentSessionPool.endAll`): a running `codex app-server` holds the account and wrote it back after `codex logout`, so the agent stayed signed in. A sign-out waits while a turn runs.

- Updated dependencies [ee0e285]
- Updated dependencies [2a163eb]
  - @moxxy/sdk@0.49.0
  - @moxxy/agent-connection-kit@0.2.0

## 0.48.4

### Patch Changes

- 677ee41: Claude, Codex and OpenCode no longer inherit two settings meant only for Moxxy's own process. `ELECTRON_RUN_AS_NODE` made an Electron app the agent opened, such as VS Code, start as plain Node. The app's own module folders on `NODE_PATH` were searched by every `node` the agent ran. Folders you put on `NODE_PATH` yourself stay.
- 88d6e30: Claude and Codex no longer inherit Moxxy's own `MOXXY_*` variables. OpenCode already worked this way. The browser bridge token was readable by every command the agent ran. A `moxxy` command run by the agent joined the conversation's own runner instead of starting its own. `MOXXY_HOME` stays, so an isolated Moxxy keeps its own folder.
- 5f17e17: OpenCode 2: Moxxy reads which model providers OpenCode is signed in to again, so status names them and logout runs. A key that only comes from an environment variable is not counted as a sign-in.
- 4cc7a48: On a very busy computer, Moxxy's OpenCode checks work again as they did before this release. When OpenCode's private server cannot start its plugins in time ("Location plugins did not finish activating"), Moxxy asks again through OpenCode's shared server.
- e919dd7: Moxxy no longer leaves OpenCode's shared background server running after you quit it. OpenCode 2 starts that server for commands such as its sign-in and model checks, and it stays until you stop it. When the server already runs, Moxxy's checks still use it. When it does not, they now run on a private server that ends with each check, which makes a check about a second slower.
- 6eb60dd: OpenCode 2 on a busy computer: when OpenCode's plugins take longer than the 5 seconds it allows them, Moxxy now asks OpenCode's shared server again, up to three times, until they are up. Before, a shared server it had just started timed out the same way and the check failed with "Location plugins did not finish activating".
- 3cc0640: OpenCode no longer keeps Moxxy's internal settings after Moxxy quits. OpenCode 2 runs one shared server in the background, which stays after Moxxy quits and is used by every OpenCode you open later, in a terminal too. When Moxxy started it, that server kept Moxxy's variables, such as the browser bridge token and `ELECTRON_RUN_AS_NODE`, and passed them to the commands OpenCode ran. Moxxy now starts every OpenCode command without them, including the sign-in and model checks, which are what start that server.
- Updated dependencies [677ee41]
- Updated dependencies [88d6e30]
- Updated dependencies [0116cb4]
  - @moxxy/agent-connection-kit@0.1.8
  - @moxxy/sdk@0.48.4

## 0.48.3

### Patch Changes

- Updated dependencies [757d4d0]
- Updated dependencies [98ecfa5]
- Updated dependencies [15beb98]
  - @moxxy/sdk@0.48.3
  - @moxxy/agent-connection-kit@0.1.7

## 0.48.2

### Patch Changes

- @moxxy/sdk@0.48.2
- @moxxy/agent-connection-kit@0.1.6

## 0.48.1

### Patch Changes

- @moxxy/sdk@0.48.1
- @moxxy/agent-connection-kit@0.1.5

## 0.48.0

### Patch Changes

- @moxxy/sdk@0.48.0
- @moxxy/agent-connection-kit@0.1.4

## 0.47.1

### Patch Changes

- Updated dependencies [89457c4]
  - @moxxy/sdk@0.47.1
  - @moxxy/agent-connection-kit@0.1.3

## 0.47.0

### Patch Changes

- Updated dependencies [53709f4]
- Updated dependencies [1e49040]
- Updated dependencies [5f83fb5]
- Updated dependencies [3879896]
- Updated dependencies [24bd7f3]
  - @moxxy/agent-connection-kit@0.1.2
  - @moxxy/sdk@0.47.0

## 0.46.0

### Patch Changes

- Updated dependencies [546836d]
  - @moxxy/sdk@0.46.0
  - @moxxy/agent-connection-kit@0.1.1

## 0.45.0

### Minor Changes

- d118b03: OpenCode agent connection: the new `opencode` provider (`@moxxy/plugin-provider-acp`, an Agent Client Protocol adapter with OpenCode as its first agent) hands each turn to OpenCode itself through `opencode acp`, with the person's own OpenCode setup, permission rules and models (the picker offers what `opencode models` lists). Moxxy shows what OpenCode does, answers its permission asks through the usual approval (by itself while auto-approve is on, standing deny rules still applying), shows its real approval state in auto-approve (on with OpenCode's defaults, which ask for nothing; turning it off restarts that conversation's OpenCode once with the person's rules made to ask, for that process only, denials kept), hands it the person's reason after a refusal, cancels its prompt on Stop, loads its session after a restart, and lends it Moxxy's tools over a local MCP server, which now tells an agent that read the tool list once (OpenCode reads it when its session opens) that a turn brought other tools; OpenCode's config is never edited. Providers now say through `agentOwns` whether their agent keeps its own plan and goal (Claude, Codex); for an agent without them, Moxxy's plan and goal modes lend `plan_complete` and the goal tools and nudge it like any model, and a round in which the agent ran its own tools counts as work.
- 2c3a14e: OpenCode's background helpers now show in Moxxy as Claude's and Codex's do. A subagent OpenCode starts with `background: true` is listed in the Agents pane and above the message box while it works, its steps show as they happen, Stop ends it, and when it finishes the turn OpenCode starts by itself to answer its result shows in the chat as "Agent continued". A helper the person stopped opens no such turn. A helper the turn waits for now shows its steps too. ACP reports none of this, so Moxxy starts `opencode acp` with background subagents on (unless the person set `OPENCODE_EXPERIMENTAL_BACKGROUND_SUBAGENTS` themselves) and with its HTTP API on a port Moxxy picked, behind a password only Moxxy knows, and reads OpenCode's event stream there. When OpenCode stops to wait for a used-up account limit (its free tier, its Go plan), the turn now ends with the "Limit" note instead of waiting, possibly for hours; OpenCode does not say how much of a limit is used, so nothing shows before that. The daily agent check now also starts OpenCode as Moxxy does and fails when its HTTP API stops asking for Moxxy's password or `task` stops offering to run in the background.

### Patch Changes

- 667a232: OpenCode 2's helpers show as helpers again. OpenCode 2 renamed its `task` tool to `subagent` and its `bash` tool to `shell`, so its helpers showed as a plain tool with OpenCode's instructions to the model as their result; now they show with their task, agent and answer, as OpenCode 1's do, and the helper's commands show as Bash. OpenCode 2's `acp` does not report what a helper started in the background does nor when it ends, and cannot stop it, so such a helper is closed at once with a note that it works on in the background; the live check records background work as not supported on OpenCode 2. OpenCode 1 is unchanged.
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
