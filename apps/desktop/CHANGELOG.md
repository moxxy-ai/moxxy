# @moxxy/desktop

## 0.56.2

### Patch Changes

- a8eb123: Updating an agent goes through the tool that installed it, in the folders that tool really uses, so the copy you work with is the one that changes. That holds for pnpm too, whose newer versions keep commands in another folder. After an update that ended with an error Moxxy looks at the agent and says whether the old version still works, the new one does, or it has to be installed again. A copy installed by hand, or with a tool Moxxy does not know, is left to you, and Moxxy says that this is why and what to do.

  An agent that is on this computer and does not start says so on its card, in Settings, in the first-run question, in `moxxy agents` and in `moxxy doctor`, each with what brings it back: an update, an install, or the step that is yours. OpenCode from bun is updated together with its install script.

  For plugin authors: `AgentCliReport` has `repair`, which says what brings back an agent that does not start.

- 752ffcd: A question stands apart from its first choice, the status beside it says that Moxxy waits for your answer, and a reply ends where its last line ends.
- 66ec2cb: On Windows Moxxy works with a Claude Code installed with npm, pnpm, yarn or Volta too: it starts the program that package brings.
- 80262a5: Dependencies with published advisories move to fixed releases: tar 8.2.3, ws 8.23.4, js-yaml 4.3.3, minimatch 11.0.31 and brace-expansion 5.1.6.
- a627d5d: The first screen and the voice settings say in plain words what each choice gives you, the dark theme is a shade deeper in every window, and Claude and OpenAI show their marks as their owners publish them.
- 9ee5f2e: On Windows Stop reaches a command an older OpenCode left running also when the computer has just started and is busy.
- 07235a8: On Windows Moxxy starts PowerShell, taskkill, Explorer, winget, ffmpeg, ffplay and the git behind "Files changed" by their whole path, so a file with such a name in a project is never run in their place.

  For plugin authors: `windowsPowerShell`, `windowsTaskkill` and `windowsExplorer` from `@moxxy/sdk/server` give those paths, and `installedProgram` the one of a program the person installed.

- Updated dependencies [a627d5d]
- Updated dependencies [cd916ea]
- Updated dependencies [9712c69]
- Updated dependencies [a8eb123]
- Updated dependencies [c07f54f]
- Updated dependencies [66ec2cb]
- Updated dependencies [2b7044c]
- Updated dependencies [9ee5f2e]
- Updated dependencies [07235a8]
  - @moxxy/cli@0.56.0
  - @moxxy/sdk@0.56.0
  - @moxxy/chat-model@0.5.26
  - @moxxy/client-core@0.18.2
  - @moxxy/client-platform-web@0.1.103
  - @moxxy/desktop-host@0.18.18
  - @moxxy/desktop-ipc-contract@0.18.18
  - @moxxy/plugin-vault@0.56.0
  - @moxxy/runner@0.2.88
  - @moxxy/workflows-builder@0.1.84

## 0.56.1

### Patch Changes

- 54efba6: Media opens at once, however many large pictures a chat has: small copies are made in the background, and a clicked picture shows right away and sharpens a moment later. Pictures a message shows from your computer appear in the chat, one on the web is a link that opens it, and chats with large pictures open faster.

  For plugin authors: `isWorkingScreenshot` and `WORKING_RETENTION` are now in `@moxxy/sdk/tool-display` too, for code that runs in a browser.

- 2bc1e4c: On a Mac, Moxxy keeps a single icon in the Dock during the first start after an update.
- Updated dependencies [54efba6]
- Updated dependencies [edb63b6]
- Updated dependencies [2bc1e4c]
  - @moxxy/desktop-host@0.18.17
  - @moxxy/sdk@0.55.1
  - @moxxy/client-core@0.18.1
  - @moxxy/desktop-ipc-contract@0.18.17
  - @moxxy/runner@0.2.87
  - @moxxy/cli@0.55.1
  - @moxxy/chat-model@0.5.25
  - @moxxy/client-platform-web@0.1.102
  - @moxxy/plugin-vault@0.55.1
  - @moxxy/workflows-builder@0.1.83

## 0.56.0

### Minor Changes

- a7af989: The Agents pane shows what the background commands of Claude, Codex and OpenCode 2 print while they run, and you can stop them there.
- a7af989: Unsent text and files stay with their chat, in the main window and in the Mini Chat. A message waiting in the queue can be edited together with its files.

### Patch Changes

- a7af989: The app, its chats and the terminal open sooner. You can write while a chat starts, and the message goes out by itself when the chat is ready.

  For plugin authors: `loadOnce` from `@moxxy/sdk` loads a library on first use. `startSkillDiscovery` from `@moxxy/core` begins with the skill folders it knows and takes the plugins' folders later. Plugins stay separate packages, imports stay the same, and browser and mobile builds still get the separate files.

- a7af989: In the terminal, `↑` opens a message waiting in the queue: Enter saves it in its place, Esc leaves it as it was. `/model` switches both the provider and the model.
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
- Updated dependencies [a7af989]
  - @moxxy/sdk@0.55.0
  - @moxxy/cli@0.55.0
  - @moxxy/chat-model@0.5.24
  - @moxxy/client-core@0.18.0
  - @moxxy/desktop-host@0.18.16
  - @moxxy/runner@0.2.86
  - @moxxy/desktop-ui@0.3.5
  - @moxxy/client-platform-web@0.1.101
  - @moxxy/desktop-ipc-contract@0.18.16
  - @moxxy/plugin-vault@0.55.0
  - @moxxy/workflows-builder@0.1.82

## 0.55.1

### Patch Changes

- a82e594: Dependencies move to newer releases, which closes the advisories in Baileys 6 (WhatsApp) and in the bundled Python's pypdf and soupsieve. The desktop app moves to Electron 43.10.1.

  - WhatsApp: messaging yourself keeps working when WhatsApp addresses that chat by your anonymous id instead of your number, and an allow-listed person is recognised by either one. The per-message secrets the new Baileys offers to store are not written to disk.
  - Anthropic: requests use the current API version, which no longer accepts `temperature`, so it is left out there. Anthropic-compatible servers (z.ai, company gateways) keep getting the key header, API version and `temperature` they got before.
  - Anonymizer: a copy that fails no longer shows "Copied".

- 7e6fc7b: Better dictation with Whisper turbo on this computer, for long recordings and long pauses.

  - It lost whatever came after the first 30 seconds, and the last words of a short sentence spoken fast in languages such as Polish, Ukrainian or Hindi.
  - It no longer has to listen to long quiet pauses, also at the end of a recording, so it is less likely to add or repeat words there.

- Updated dependencies [a82e594]
- Updated dependencies [7e6fc7b]
  - @moxxy/sdk@0.54.1
  - @moxxy/cli@0.54.1
  - @moxxy/chat-model@0.5.23
  - @moxxy/client-core@0.17.16
  - @moxxy/client-platform-web@0.1.100
  - @moxxy/desktop-host@0.18.15
  - @moxxy/desktop-ipc-contract@0.18.15
  - @moxxy/plugin-vault@0.54.1
  - @moxxy/runner@0.2.85
  - @moxxy/workflows-builder@0.1.81

## 0.55.0

### Minor Changes

- f5af1a3: An agent says in one short sentence what it is about to do before it uses its first tool, in the language of the request, so its own words soon replace "I'm working on your request.". API providers get the rule with Moxxy's conduct note, Claude Code, Codex and OpenCode through the instructions of Moxxy's MCP server. A question that needs no tool is still answered directly.

  Google Antigravity now follows Moxxy's two rules for agents, the feminine form and this first sentence. It never put the server's instructions in its prompt, so Moxxy sends them beside the first message of a session.

- 8210cb3: Show live running-task status and elapsed time in Moxxy Desktop during long model waits and tool-argument streaming:

  - Add ephemeral `TurnActivity` progress/heartbeat signals (`connecting`, `thinking`, `preparing_tool`, `searching`, `writing`, `waiting_approval`, `reconnecting`, `retrying`) outside the durable event log across `@moxxy/sdk`, `@moxxy/core`, `@moxxy/runner` (protocol v39, additive), `@moxxy/desktop-host`, `@moxxy/desktop-ipc-contract`, and `@moxxy/client-core`.
  - Emit live activity heartbeats across Claude Code (including `thinking: { type: 'adaptive', display: 'summarized' }` for adaptive-thinking models), Codex, OpenCode/Antigravity (ACP), Anthropic, and OpenAI providers. Whatever an agent sends counts as a sign of life, also what shows nothing in the chat. An agent always thinks at the Effort shown in Moxxy, so a Claude turn thinks even when `alwaysThinkingEnabled` is off in Claude Code's own settings.
  - Say when a request never reached the model (`No connection to the model. Retrying…`) or its service failed it (`Model request failed. Retrying…`) while Claude Code, Codex, OpenCode or Moxxy's own loop tries again.
  - Extend the compact `WorkGroupView` (shared by Main Chat and Mini Chat) with live phase captions, a tabular-nums elapsed clock, waiting-for-approval and disconnect/reconnecting states, and a calm `No update for Xm` notice after 60 seconds of stream silence that no running tool, helper or open approval explains. The clock counts from the start of the work, so it survives a window reload and matches the final `Worked for`. When the words of an answer stop coming, the row comes back under them.
  - Tell what the agent does in plain words while it works, the same for every agent and provider: `Running the tests` instead of `Running Bash`, with up to three things it has just done listed above (`Looked through 4 files`). Commands, paths and tool names stay in the opened details.
  - When a reply breaks off and the agent writes it again, show only the new one. The broken-off words used to stay in front of it, in the desktop, the terminal, Telegram and Discord, and when read out loud.
  - Name the file in the read, write and edit steps of OpenCode 2.

### Patch Changes

- 625be46: Stop works on Claude Code from the first moment. Pressed while Claude was still starting, or reading the turns it missed on another agent, it ended only that step: Claude then took up the message and ran it to the end, and pressing Stop again did nothing.
- 2a0c554: Dependencies with published advisories move to fixed releases: axios 1.22.0, hono 4.13.26, es-toolkit 1.53.1, parse5 8.1.1, plist 5.0.1, domutils 4.1.2 and postcss-selector-parser 7.1.8. The accepted glob advisory is dropped, because GitHub narrowed it to glob 14.
- Updated dependencies [f5af1a3]
- Updated dependencies [625be46]
- Updated dependencies [8210cb3]
  - @moxxy/sdk@0.54.0
  - @moxxy/cli@0.54.0
  - @moxxy/chat-model@0.5.22
  - @moxxy/client-core@0.17.15
  - @moxxy/client-platform-web@0.1.99
  - @moxxy/desktop-host@0.18.14
  - @moxxy/desktop-ipc-contract@0.18.14
  - @moxxy/plugin-vault@0.54.0
  - @moxxy/runner@0.2.84
  - @moxxy/workflows-builder@0.1.80

## 0.54.1

### Patch Changes

- fb9573d: Restore updates for native Claude Code on macOS and show consistent instructions when another app or package manager controls an agent update.
- 2e8d331: Update semver to 5.7.3, 6.3.2 and 7.8.6 across the desktop updater and build tools to address GHSA-rfgr-cjwv-66j6.
- Updated dependencies [fb9573d]
  - @moxxy/cli@0.53.1
  - @moxxy/sdk@0.53.1
  - @moxxy/plugin-vault@0.53.1
  - @moxxy/chat-model@0.5.21
  - @moxxy/client-core@0.17.14
  - @moxxy/client-platform-web@0.1.98
  - @moxxy/desktop-host@0.18.13
  - @moxxy/desktop-ipc-contract@0.18.13
  - @moxxy/runner@0.2.83
  - @moxxy/workflows-builder@0.1.79

## 0.54.0

### Minor Changes

- fc849b4: Connect Google Antigravity with a Google account, see the active model and use Moxxy tools and parallel subagents in a resumable chat. Clear account models on sign-out, show when a subagent was stopped and offer Update only for supported installations. Keep the indicator at 100% when Google refuses a request before the usage report catches up.

### Patch Changes

- f9e4bc5: WhatsApp is hidden for now, because its only link is an unofficial client that can get the linked number banned. The desktop Channels place no longer lists it, the plugin catalog and `moxxy onboard` no longer offer it, and new desktop installs no longer carry `@moxxy/plugin-channel-whatsapp`. The package itself stays, and conversations it recorded still read back. Moxxy now talks through Slack, Telegram and Discord.
- 2e38920: The channel chat and Setup now offer the same connected agents and API models. Telegram shows Connecting until the bot reports its pairing state. Cancelling a pending tool request keeps the tool card marked Cancelled.
- Updated dependencies [fc849b4]
- Updated dependencies [f9e4bc5]
- Updated dependencies [8040fdd]
  - @moxxy/cli@0.53.0
  - @moxxy/client-core@0.17.13
  - @moxxy/desktop-host@0.18.12
  - @moxxy/sdk@0.53.0
  - @moxxy/runner@0.2.82
  - @moxxy/client-platform-web@0.1.97
  - @moxxy/chat-model@0.5.20
  - @moxxy/desktop-ipc-contract@0.18.12
  - @moxxy/plugin-vault@0.53.0
  - @moxxy/workflows-builder@0.1.78

## 0.53.0

### Minor Changes

- 0c5189b: Moxxy's own harness now follows the project's `AGENTS.md` (or `CLAUDE.md`) and loads skills from `.agents/skills` and `.claude/skills` in the project (and, when turned on, in the home folder), like Claude Code, Codex and OpenCode. Instruction files are read from the repository root down to the chat's folder, plus `~/.moxxy/AGENTS.md`, up to 32 KiB, and picked up again when they change. The desktop Skills view shows any workspace's own skills in a box with a workspace picker, apart from the global ones, and shows the skills of the `.claude/skills` and `.agents/skills` folders read-only, with their folder. Agent connections are not sent these files twice; each agent is offered only the shared skills it does not read itself (Claude Code gets `.agents/skills`, Codex gets `.claude/skills`).
- 9769ca1: The home skill folders of Claude Code and Codex (`~/.claude/skills`, `~/.agents/skills`) are now loaded only when `skills.includeHomeFolders: true` is set, because each skill there is listed in every message. The project's `.claude/skills` and `.agents/skills` are still always read. The desktop Skills view has a switch for it, findable from the command palette, and the terminal has it in `/settings`; changing it restarts the open chats, which keep their conversation. The Skills view also lists a skill saved in several folders once, as the copy the agent loads, instead of showing it two or three times.

  Skill and memory frontmatter now reads YAML block values (`description: >-` or `|` followed by indented lines), the way Claude Code and Codex skills often write a long description; before, such a skill reached the agent with the description `>-`.

### Patch Changes

- a7bff0c: The local model's protobufjs moves to 7.6.6 (GHSA-vr58-973w-rrxh, GHSA-85hq-9rm8-3w8q). eslint's cross-spawn and minimatch move to 7.1.1 and 11.0.10. The glob in electron-builder and the css-what in the docs build are fixed only in majors their tools cannot load yet; they run only at build time, so SECURITY.md lists them as accepted.
- 988c876: Ignore macOS metadata files (`._*.md`) when scanning skills so they no longer inflate the desktop skill count or trigger false validation warnings.
- Updated dependencies [988c876]
- Updated dependencies [7311945]
- Updated dependencies [0c5189b]
- Updated dependencies [9769ca1]
  - @moxxy/cli@0.52.0
  - @moxxy/sdk@0.52.0
  - @moxxy/desktop-host@0.18.11
  - @moxxy/chat-model@0.5.19
  - @moxxy/client-core@0.17.12
  - @moxxy/client-platform-web@0.1.96
  - @moxxy/desktop-ipc-contract@0.18.11
  - @moxxy/plugin-vault@0.52.0
  - @moxxy/runner@0.2.81
  - @moxxy/workflows-builder@0.1.77

## 0.52.0

### Minor Changes

- 31d5aa3: Long conversations with many screenshots open with a fraction of the memory. A restored conversation no longer holds every picture: a screenshot is read from the disk when the chat, Media, the model or `recall` needs it, and each one is checked so a changed log shows no picture rather than a wrong one. New pictures, also in existing chats, are kept as files of their own under `~/.moxxy/sessions/<id>.media/` with their original bytes, so the transcript stops growing with every screenshot; existing transcripts are not changed. A chat opened before its runner is ready reads only the pictures of the page it shows, so that first page needs less time and memory. `MOXXY_SESSION_IMAGES=inline` keeps new pictures in the transcript as before. The Media pane no longer opens another picture under a tile after a transcript was rewritten. Runner protocol 38 sends older desktops through the full installer, so the app they can fall back to reads the new files too.
- f31e2fc: Screenshots that Computer Use and Moxxy Browser take while the agent works no longer pile up in a conversation. While a turn runs, the agent sees every screenshot. When a regular turn finishes or Goal mode reports success, the newest screenshot stays in the chat and in Media. The files of the other working screenshots are deleted, and the model sees a note in their place. An interrupted turn or a goal that still needs input keeps its screenshots so the agent can continue with them. Plan, Research and other modes leave cleanup to a later regular turn or completed goal in the same chat. Pictures you attach, pictures from other tools and existing chats keep their images. `MOXXY_WORKING_SCREENSHOTS=keep` keeps every screenshot.

### Patch Changes

- 2e9f88f: Update the archive library used to build the desktop app to a release that fixes a small archive exhausting memory or CPU (GHSA-7c32-79xj-j3jp).
- f08bd46: Media shows a message when a chat picture is unavailable. Restoring the file lets you reopen it on the next click.
- Updated dependencies [31d5aa3]
- Updated dependencies [e3b63ab]
- Updated dependencies [f31e2fc]
- Updated dependencies [f08bd46]
  - @moxxy/cli@0.51.0
  - @moxxy/sdk@0.51.0
  - @moxxy/chat-model@0.5.18
  - @moxxy/client-core@0.17.11
  - @moxxy/client-platform-web@0.1.95
  - @moxxy/desktop-host@0.18.10
  - @moxxy/desktop-ipc-contract@0.18.10
  - @moxxy/plugin-vault@0.51.0
  - @moxxy/runner@0.2.80
  - @moxxy/workflows-builder@0.1.76

## 0.51.8

### Patch Changes

- c499ecd: Apply security fixes to the WebSocket and build dependencies while preserving desktop native builds with the updated archive library.
- Updated dependencies [d889282]
- Updated dependencies [c499ecd]
  - @moxxy/cli@0.50.5
  - @moxxy/sdk@0.50.5
  - @moxxy/plugin-vault@0.50.5
  - @moxxy/chat-model@0.5.17
  - @moxxy/client-core@0.17.10
  - @moxxy/client-platform-web@0.1.94
  - @moxxy/desktop-host@0.18.9
  - @moxxy/desktop-ipc-contract@0.18.9
  - @moxxy/runner@0.2.79
  - @moxxy/workflows-builder@0.1.75

## 0.51.7

### Patch Changes

- f5fc936: Show the latest progress comment until the first words of the answer arrive, then keep all comments inside the work history. Stream the answer in place so finishing a turn does not move the text being read. Keep citation labels stable, hide the markers of unfinished bold text and code spans, and smooth incoming text while the answer is being written, including text that arrives with the end of the answer, which is all on screen within 150 ms.
- 2e01431: Show markup agents write for their own apps as its meaning on every surface, whichever agent wrote it: a file cited with `:codex-file-citation{…}` is a link named after the file in the desktop, its path in the terminal, messengers and Copy, and its name when read aloud; a finished browser task shows its title; an OpenAI web search citation marker is dropped. A chat link to a line in a file opens the file. Older history starts loading four screens before the top, and pages start at a turn boundary when possible. Image attachments reserve their thumbnail space while loading. Plan cards keep their identity as earlier updates load. Completed commentary stays in the work details across plan cards. A window reloaded while an answer is written shows the whole answer instead of only what arrives after the reload.
- Updated dependencies [f5fc936]
- Updated dependencies [2e01431]
  - @moxxy/cli@0.50.4
  - @moxxy/sdk@0.50.4
  - @moxxy/chat-model@0.5.16
  - @moxxy/client-core@0.17.9
  - @moxxy/client-platform-web@0.1.93
  - @moxxy/desktop-host@0.18.8
  - @moxxy/desktop-ipc-contract@0.18.8
  - @moxxy/plugin-vault@0.50.4
  - @moxxy/runner@0.2.78
  - @moxxy/workflows-builder@0.1.74

## 0.51.6

### Patch Changes

- 060a20f: Keep the current message in view as earlier history loads in chat and Mini Chat, and show progress during slower reads.

## 0.51.5

### Patch Changes

- c7b2daa: Fix chat scrolling since the activity row change:

  - Scrolling up loads the whole history again. A page of older history landing inside one long turn only grew its folded row, so the chat stopped asking for more; it now keeps loading while you are at the top.
  - While an agent works, what it writes stays in view in order instead of jumping into the folded activity row; the steps between its words still fold.
  - The chat follows the newest text until you scroll up, however much arrives at once, and stays put while you read. The jump-to-latest arrow, sending a message or scrolling back to the end follows again, and a reopened chat starts at the end of its last message.

- Updated dependencies [c7b2daa]
  - @moxxy/client-core@0.17.8
  - @moxxy/client-platform-web@0.1.92

## 0.51.4

### Patch Changes

- 3637344: Collapse consecutive tool calls in the Agents pane so helper messages and answers are easier to read.
- e98c77c: Group background commands by status in the Agents pane so helpers stay visible. Expand a group to inspect a command or stop it.
- 0733065: Keep a running turn’s activity in one expandable row as the agent thinks and uses tools. Name the current action and its target, and keep the last step visible while the agent thinks. Show activity in the chat and subagent panel. Show a gently animated Moxxy face while the turn runs. Reveal step counts and unsuccessful attempts when the person opens the activity history. Keep any open details in place when the answer arrives in the main chat or Mini Chat.

  Guide people from the chat microphone to Voice settings when dictation needs a local model or an OpenAI API key.

- 7705890: When Codex, Claude Code or OpenCode has its own MCP server with the same name as one in Moxxy, MCP settings can now pick which copy new chats use. The agent's own copy stays the default. If the agent reports that its copy failed or needs a sign-in, the chat uses Moxxy's copy (Codex and Claude Code report this; OpenCode does not). Moxxy now also reads OpenCode 2's own MCP servers, which it used to miss.

  Claude Code's spelling of its server names is kept across restarts, so a server moved to Moxxy's copy is hidden from Claude even when the two names differ only in case. While the agent is still being asked, the settings show a placeholder where the picker will be.

  Add MCP servers by pasting a configuration or endpoint into Settings. Assisted setup shows progress, approvals and the result in the dialog and leaves the chat history intact.

- Updated dependencies [7705890]
  - @moxxy/cli@0.50.3
  - @moxxy/sdk@0.50.3
  - @moxxy/chat-model@0.5.15
  - @moxxy/client-core@0.17.7
  - @moxxy/client-platform-web@0.1.91
  - @moxxy/desktop-host@0.18.7
  - @moxxy/desktop-ipc-contract@0.18.7
  - @moxxy/plugin-vault@0.50.3
  - @moxxy/runner@0.2.77
  - @moxxy/workflows-builder@0.1.73

## 0.51.3

### Patch Changes

- d220b82: An agent install (Claude Code, Codex, OpenCode) that ends without the program on the computer now says so and offers Try again, instead of quietly showing Install again. A failed install keeps the installer's own message, adds what to check for a few failures Moxxy can tell for certain (no internet, certificate, full disk, permissions), and every install or update keeps its full output in `~/.moxxy/logs/agent-<command>.log`.

  On first launch, Start free waits for the bundled tools before installing OpenCode, so one click is enough even while Moxxy is still setting up.

- c3eb12c: An agent's row in Settings → Providers no longer shows the installer's raw output while it installs: it shows a progress bar with the percentage, or the time so far when the installer gives none, and a word that a slow connection can take a few minutes. After a failed install, Show details gives one diagnostic, such as the name of a missing command. The local log keeps the full output, including for long installs.
- Updated dependencies [d220b82]
- Updated dependencies [c3eb12c]
  - @moxxy/cli@0.50.2
  - @moxxy/sdk@0.50.2
  - @moxxy/plugin-vault@0.50.2
  - @moxxy/chat-model@0.5.14
  - @moxxy/client-core@0.17.6
  - @moxxy/client-platform-web@0.1.90
  - @moxxy/desktop-host@0.18.6
  - @moxxy/desktop-ipc-contract@0.18.6
  - @moxxy/runner@0.2.76
  - @moxxy/workflows-builder@0.1.72

## 0.51.2

### Patch Changes

- 98d9098: Closing a browser tab keeps the other pages open when tabs are opening at the same time. Closing the active tab selects a surviving page even after the desktop renderer reloads. Moving between chat and other desktop views keeps the same browser tabs and unsaved form entries.
- 93e49e7: Sign-in popups (Google, Apple, Microsoft) in the Moxxy browser open as real popups over the app when the page opens them right after a click or key press, so the sign-in returns to the tab that started it instead of ending in a new tab; the agent is told a popup opened.
- Updated dependencies [98d9098]
- Updated dependencies [93e49e7]
  - @moxxy/cli@0.50.1
  - @moxxy/sdk@0.50.1
  - @moxxy/plugin-vault@0.50.1
  - @moxxy/chat-model@0.5.13
  - @moxxy/client-core@0.17.5
  - @moxxy/client-platform-web@0.1.89
  - @moxxy/desktop-host@0.18.5
  - @moxxy/desktop-ipc-contract@0.18.5
  - @moxxy/runner@0.2.75
  - @moxxy/workflows-builder@0.1.71

## 0.51.1

### Patch Changes

- b9c028e: Keep desktop composer drafts separate by session and allow queued turns to be prioritized.

## 0.51.0

### Minor Changes

- e41b287: Manage personal accounts and subscriptions from the desktop profile and show the signed-in user's Clerk Billing plan.

### Patch Changes

- 43fd195: Check personal Clerk Billing features in the desktop and account-sync service and keep backup removal available after plan changes.
- 63cab9e: Update the desktop sign-in SDK so Clerk accepts sign-in requests from current production instances.
- 32de927: Open social sign-in in the system browser and return to the original Moxxy window using the native Clerk callback. This update requires the full desktop installer.
- Updated dependencies [43fd195]
- Updated dependencies [32de927]
- Updated dependencies [e41b287]
  - @moxxy/desktop-host@0.18.4
  - @moxxy/desktop-ipc-contract@0.18.4
  - @moxxy/runner@0.2.74
  - @moxxy/client-core@0.17.4
  - @moxxy/cli@0.50.0
  - @moxxy/client-platform-web@0.1.88

## 0.50.0

### Minor Changes

- 9b4852c: Automatically sync API keys entered in Moxxy Desktop to the signed-in account, with an account-wide opt-out. Restore keys and backed-up preferences on another device.
- 13507cf: Request credentials with Env Share in desktop and terminal conversations, or use the private `moxxy env share NAME` prompt. Shared values go directly to the encrypted vault and integrations use their references.

### Patch Changes

- Updated dependencies [13507cf]
  - @moxxy/cli@0.50.0
  - @moxxy/sdk@0.50.0
  - @moxxy/chat-model@0.5.12
  - @moxxy/client-core@0.17.3
  - @moxxy/client-platform-web@0.1.87
  - @moxxy/desktop-host@0.18.3
  - @moxxy/desktop-ipc-contract@0.18.3
  - @moxxy/plugin-vault@0.50.0
  - @moxxy/runner@0.2.73
  - @moxxy/workflows-builder@0.1.70

## 0.49.2

### Patch Changes

- Updated dependencies [e1df0ea]
  - @moxxy/cli@0.49.2
  - @moxxy/desktop-host@0.18.2
  - @moxxy/sdk@0.49.2
  - @moxxy/plugin-vault@0.49.2
  - @moxxy/chat-model@0.5.11
  - @moxxy/client-core@0.17.2
  - @moxxy/client-platform-web@0.1.86
  - @moxxy/desktop-ipc-contract@0.18.2
  - @moxxy/runner@0.2.72
  - @moxxy/workflows-builder@0.1.69

## 0.49.1

### Patch Changes

- Updated dependencies [56e6a1e]
- Updated dependencies [15bc6b1]
- Updated dependencies [fa62183]
  - @moxxy/cli@0.49.1
  - @moxxy/sdk@0.49.1
  - @moxxy/desktop-host@0.18.1
  - @moxxy/runner@0.2.71
  - @moxxy/chat-model@0.5.10
  - @moxxy/client-core@0.17.1
  - @moxxy/client-platform-web@0.1.85
  - @moxxy/desktop-ipc-contract@0.18.1
  - @moxxy/plugin-vault@0.49.1
  - @moxxy/workflows-builder@0.1.68

## 0.49.0

### Minor Changes

- ee0e285: Settings → Providers: one "Check for updates" button now sits on the "SDK · OAuth login" heading instead of hiding in each agent's menu, and the agents are checked again on their own when a sign-in from Settings ends and when you come back to the window (at most every 30 seconds), so a sign-in done in a terminal shows without a click. A signed-in agent's menu has "Sign out", which asks first and then signs Claude, Codex or OpenCode out the same way the terminal does (`provider.logout` runs `moxxy login logout <provider>`). In the chat list, a run that waits on you for an approval or a question says "Needs you" beside its name, with an amber dot on its avatar, so it no longer looks the same as a finished one.

  Signing out first ends the agent's live sessions on every runner (runner protocol v34, `provider.closeAgentSessions`, backed by the new `agentCli.closeSessions` hook and `AgentSessionPool.endAll`): a running `codex app-server` holds the account and wrote it back after `codex logout`, so the agent stayed signed in. A sign-out waits while a turn runs.

- b026f95: First run now asks one question in plain words: use your Claude or ChatGPT plan, start free, or use an API key. One press installs and signs in what is needed and opens the chat. A plan already signed in on this computer is offered first. The welcome, folder and "You're all set" screens are gone, and the install screens show only when something is really missing, with their output folded under "Show details".

### Patch Changes

- 2a163eb: A met goal shows its list of steps as done. An agent can end its goal before it ticks the last step of its list, which left "Goal complete" next to "2 of 3 done" with a step still in progress. Once the goal is met, every step it left in progress or waiting shows as done, on the desktop, in the terminal and in Discord and Telegram; a step it cancelled stays cancelled, and a paused goal leaves the list as it was.
- 69b8c5f: First run no longer flashes a "Step 2 of 2" line while the runtime is set up in the background. A step that starts to apply behind the one a person is on is not counted, so the form stays still and a click lands where it was aimed.
- 27a166b: "Skip for now" on first run now opens the app. Before, the same question came straight back because no model was connected yet; it is asked again on the next start.
- Updated dependencies [ee0e285]
- Updated dependencies [2a163eb]
- Updated dependencies [69b8c5f]
  - @moxxy/desktop-host@0.18.0
  - @moxxy/client-core@0.17.0
  - @moxxy/desktop-ipc-contract@0.18.0
  - @moxxy/desktop-ui@0.3.4
  - @moxxy/cli@0.49.0
  - @moxxy/sdk@0.49.0
  - @moxxy/chat-model@0.5.9
  - @moxxy/client-platform-web@0.1.84
  - @moxxy/plugin-vault@0.49.0
  - @moxxy/runner@0.2.70
  - @moxxy/workflows-builder@0.1.67

## 0.48.4

### Patch Changes

- 0116cb4: On Windows, Codex installed with npm whose `codex.exe` sits in a `node_modules` folder above the install no longer opens a console window. Before, every conversation with it kept a black window over the desktop. Moxxy now looks for `codex.exe` in every folder Codex's own `codex.js` looks in, and starts it directly.
- Updated dependencies [0116cb4]
  - @moxxy/cli@0.48.4
  - @moxxy/desktop-host@0.17.4
  - @moxxy/sdk@0.48.4
  - @moxxy/plugin-vault@0.48.4
  - @moxxy/chat-model@0.5.8
  - @moxxy/client-core@0.16.4
  - @moxxy/client-platform-web@0.1.83
  - @moxxy/desktop-ipc-contract@0.17.4
  - @moxxy/runner@0.2.69
  - @moxxy/workflows-builder@0.1.66

## 0.48.3

### Patch Changes

- 757d4d0: Agent updates no longer come back after Update, in the CLI and in the desktop. Moxxy now offers only a version the copy's own way of updating has, updates a Claude installed with winget through winget, and takes an old OpenCode through its plain upgrade before moving it to OpenCode 2. An update that asks a question or goes silent for ten minutes now stops with a clear message instead of spinning.

  Updates now go through whatever owns the copy, including bun, pnpm, yarn, Volta, Vite+ and npm with its own prefix. A copy Moxxy must not touch, such as one from mise, says what to do instead. Agent install and update notices are now cards in the toast corner with the agent's mark, the versions and progress in place, one card for each agent with an update.

  Codex installed with pnpm, yarn or Volta on Windows is now found and offered its update. After every update Moxxy reads the version again: only a new version counts as done. A copy that stayed the same or stopped saying its version gets a calm note on the card, and one that no longer runs gets a failure with an install button. The desktop waits longer for a slow agent runner to start.

  How an update ended stays on its card until you close it, also when the next check no longer offers that version, and Settings shows the same result. On Windows the Update button now works for pnpm, bun, yarn and Volta copies, without a terminal. A prompt Moxxy cannot answer is shown on the card with the command to run.

  The "<agent> is ready" note after an update now stays 15 seconds instead of 6, long enough to be seen when you look back.

- 98ecfa5: Moxxy can now hold back a Claude Code, Codex or OpenCode version known to break with it. Such a version is simply not offered as an update, with nothing shown, since the installed version works; `moxxy agents update` refuses and says why. If that version is already installed, one card that can be closed says it may not work well with Moxxy and that a fixed version is on the way; the fixed version is then offered as a plain update. `moxxy agents` and `moxxy doctor` say the same. The list is read from the repository at most once an hour, so a new entry reaches every install without a release.

  Checking several agents at once, as `moxxy agents` does, or from several runners at the same moment, no longer loses one agent's newest version in the shared cache, so the next update and its checks see the right version.

  On Windows, an agent installed with npm into its own folder is updated in that folder (`npm install -g --prefix <folder>`), no longer by the agent's own update, which put the new version into npm's default folder and left the copy in use as it was. An npm copy whose folder Moxxy cannot prove gets the npm command to run instead of an Update button.

  On Windows a Codex or other agent installed with pnpm, yarn or Volta into folders of its own (`PNPM_HOME`, `yarn --global-folder`, `VOLTA_HOME`) is now updated in those folders: Moxxy reads what the shim runs instead of judging by the folder's name. Before, such a copy got the agent's own update, which for yarn and Volta reinstalled npm's global copy and left the one in use as it was.

  Reading an agent's version on Windows no longer flashes a console window, which a native agent such as Codex from pnpm showed after an update. A package tool now updates from the copy's own folder, so an app started inside a project with `packageManager` no longer hands yarn to Corepack.

- 15beb98: On Windows, Codex installed with pnpm no longer opens a console window. Before, every conversation with it kept a black window over the desktop, and short ones flashed at start-up. Moxxy now starts Codex's own `codex.exe` from pnpm's store, as it already did for npm, instead of its `codex.js`, which opened that window.
- 2890e20: Computer Use works again on macOS and Linux after the desktop updates itself without a new installer. The `@moxxy/plugin-computer-control` package on npm carries only the Windows helper, so a copy the desktop updated from npm offered `computer_status` alone until the next installer. The desktop now adds the helpers its installer carries to such a copy, at every launch and right after an update, without touching a helper the copy already has.
- Updated dependencies [757d4d0]
- Updated dependencies [98ecfa5]
- Updated dependencies [15beb98]
  - @moxxy/cli@0.48.3
  - @moxxy/sdk@0.48.3
  - @moxxy/chat-model@0.5.7
  - @moxxy/client-core@0.16.3
  - @moxxy/client-platform-web@0.1.82
  - @moxxy/desktop-host@0.17.3
  - @moxxy/desktop-ipc-contract@0.17.3
  - @moxxy/plugin-vault@0.48.3
  - @moxxy/runner@0.2.68
  - @moxxy/workflows-builder@0.1.65

## 0.48.2

### Patch Changes

- c721cdc: Dependency updates. The Python the desktop installer carries now has Pillow 13.0.0, which fixes several image-handling security issues (one critical), pypdf 6.21.4 and certifi 2026.10.18. The JavaScript side moves to the latest minor and patch releases, among them openai 7.45, the MCP SDK 1.32, discord.js 14.28, officeparser 8.4, electron-updater 6.8.11, electron-builder 26.18, electron-vite 6 and tsup 9. React stays on 18.
- 504a509: A link to a file on Windows written as `/D:/folder/file` opens instead of saying "This file is not there". Agents often write Windows links this way, and the earlier fix only covered `D:\…`, `D:/…` and `file:///D:/…`.
- Updated dependencies [c721cdc]
  - @moxxy/cli@0.48.2
  - @moxxy/sdk@0.48.2
  - @moxxy/plugin-vault@0.48.2
  - @moxxy/chat-model@0.5.6
  - @moxxy/client-core@0.16.2
  - @moxxy/client-platform-web@0.1.81
  - @moxxy/desktop-host@0.17.2
  - @moxxy/desktop-ipc-contract@0.17.2
  - @moxxy/runner@0.2.67
  - @moxxy/workflows-builder@0.1.64

## 0.48.1

### Patch Changes

- 56c1c6f: Telegram and Discord voice replies, Discord voice calls and the terminal's read aloud now speak a reply the way the desktop does: a table row by row, an address as a link to its site, and a code block as "(code block)" (left out entirely in a Discord voice call, as in Voice Mode). The text cleanup now lives in one place, `@moxxy/chat-model`, for every surface.
- 72c7d1b: A click on a link in the chat, the mini chat or the media library opens a small menu. For a page: open it in the Moxxy browser, open it in the default browser, or copy it; the mini chat offers only the default browser, since the Moxxy browser is in the main window. A page opened in a Moxxy browser that was not open yet is the tab in front, not Google's start page, and the browser's + for a new tab sits right after the last tab instead of past an empty gap. For a file: open it, show it in Finder (File Explorer on Windows), add it to the agent, or copy its path. Cmd-click (Ctrl-click off a Mac) opens the link at once, as before. A link to GitHub or a Google page no longer opens in a sign-in window of the app but in the default browser, and links in the mini chat open at all. Links to files on Windows (`C:\…`, `file:///C:/…`) open instead of saying the file does not exist, and a missing file now says "This file is not there". A Windows path with a dot or an underscore after a backslash (`C:\Users\Jan\.config`) keeps it.
- b09c7b3: Read aloud and Voice Mode read a table row by row, each value with the name of its column ("Claude: Wynik 9 z 9."), instead of all its cells in one run. A web address is no longer read out or broken into pieces at its dots: a link is said as a link to its site ("link do strony github"), a bare domain as the site's name, and a link with its own text by that text.
- a12f70b: Read aloud, Voice Mode and the channel voice replies also read a table written without the pipes at its edges (`Agent | Wynik` over `--- | ---`) row by row. A line of dashes under every column is what makes a table, so a sentence with a pipe in it is still read as a sentence.
- 0ce1f19: The local voice reads a version of three parts after the word "version" ("Wersja 2.1.316", "Version 2.1.316") as one number with every dot said, instead of "dwa kropka jeden" followed by a bare dot.
- e7854f6: Read aloud no longer stalls for seconds on a reply built to be slow, such as a long run of spaces in a table, commas after a link, unclosed brackets or a long path. Every check that prepares text for speech now takes time in step with the length of the text.
- Updated dependencies [56c1c6f]
- Updated dependencies [b09c7b3]
- Updated dependencies [a12f70b]
- Updated dependencies [0ce1f19]
- Updated dependencies [e7854f6]
  - @moxxy/cli@0.48.1
  - @moxxy/client-core@0.16.1
  - @moxxy/chat-model@0.5.5
  - @moxxy/client-platform-web@0.1.80
  - @moxxy/sdk@0.48.1
  - @moxxy/plugin-vault@0.48.1
  - @moxxy/desktop-host@0.17.1
  - @moxxy/desktop-ipc-contract@0.17.1
  - @moxxy/runner@0.2.66
  - @moxxy/workflows-builder@0.1.63

## 0.48.0

### Minor Changes

- 36a5938: Local transcription can now run on Parakeet TDT 0.6B v3 as well as Whisper turbo, as the `local-parakeet` transcriber: it works out the spoken language itself, reads long recordings piece by piece and gives its memory back after five idle minutes.
- d184e4a: The offline voice now says numbers, amounts, dates, times, units, abbreviations, acronyms and Roman numerals the way a Polish or English speaker does, and "m.in." and the degree sign no longer disappear before a reply is read aloud.
- 0469db3: The offline voice is now Supertonic 3 instead of Piper: one voice that reads Polish and English, with the old `local-piper` name still working for saved settings.
- c4949e3: Moving to Supertonic goes through the full installer, because its model and native plugin ship only with the app: runner protocol v33 changes nothing on the wire and refuses a JS-only update. The launch after the one that copied Supertonic removes the three Piper voices. Supertonic's Open RAIL-M licence now ships with the plugin, and a desktop build without it fails.
- 725ad81: Settings → Voice is now one page: the Voice Mode engine, the dictation models (Parakeet, Whisper turbo, OpenAI) and the voices that read replies aloud, each with a line on what sets it apart. Parakeet and Whisper turbo download from their row only when someone asks for them. A saved `local-piper` choice moves to `local-supertonic` on its own, and the local-voice names in the IPC and client APIs no longer mention an engine.

### Patch Changes

- 1958c33: The offline voice no longer reads out a tag that only forms once a tag inside it is dropped, such as `<scr<b>ipt>`.
- 824c9e6: The offline voice reads at about 140 words a minute instead of 100, and sentences follow each other after about a quarter of a second instead of a second: Supertonic's silence around every sentence is cut, and a clock time such as 10:10 or the number of a list item no longer breaks a sentence into pieces. A reply of one or two words stays at natural speed so it remains clear.
- 3e2c1c0: The local voice now says Moxxy, ChatGPT, OAuth, the MIT licence, Docker Compose, code review and Coolify clearly inside Polish sentences, and OpenAI at the start of one.
- c3270fa: The local voice now says VS Code, Node.js, file names such as `tsconfig.json`, and pairs such as CI/CD the way people do. It no longer reads CI or CV after a capitalized word as Roman numerals. CI/CD, TCP/IP, and/or and i/lub no longer vanish before speech as if they were file paths.
- 7bb9953: Read aloud keeps fractions, slashed dates, speeds like km/h and e-mail addresses instead of dropping them as paths and domains.
- Updated dependencies [36a5938]
- Updated dependencies [1958c33]
- Updated dependencies [824c9e6]
- Updated dependencies [3e2c1c0]
- Updated dependencies [c3270fa]
- Updated dependencies [d184e4a]
- Updated dependencies [0469db3]
- Updated dependencies [c4949e3]
- Updated dependencies [725ad81]
  - @moxxy/cli@0.48.0
  - @moxxy/client-core@0.16.0
  - @moxxy/desktop-host@0.17.0
  - @moxxy/desktop-ipc-contract@0.17.0
  - @moxxy/client-platform-web@0.1.79
  - @moxxy/chat-model@0.5.4
  - @moxxy/sdk@0.48.0
  - @moxxy/plugin-vault@0.48.0
  - @moxxy/runner@0.2.65
  - @moxxy/workflows-builder@0.1.62

## 0.47.1

### Patch Changes

- a927b2f: Moxxy finds Codex where its Windows installer puts it, `%LOCALAPPDATA%\Programs\OpenAI\Codex\bin`. After **Install Codex** the row said "Not installed" again: Moxxy looked only on its own `PATH`, which the installer changes for new windows only, and in `~/.local/bin`.

  First run on the desktop no longer waits minutes in silence while setup runs behind it:

  - The provider step starts on a coding agent instead of an API key, and lists the agents with their **Install** button straight away. Before, the rows came only from the agent runtime, which starts after setup.
  - An install, an update or a check refreshes the rows even before the runtime is up.
  - Under the form, onboarding says which setup step runs and that signing in and starting the agent wait for it.
  - **Create workspace** goes on as soon as the workspace exists, instead of waiting for its agent to start.
  - A workspace that could not be created says why and stays on the step.
  - A workspace picked on Windows is named after its folder (`moxxy`), not its whole path, in onboarding and in the sidebar's **New workspace**.

- Updated dependencies [2af11f0]
- Updated dependencies [a927b2f]
- Updated dependencies [89457c4]
  - @moxxy/cli@0.47.1
  - @moxxy/sdk@0.47.1
  - @moxxy/chat-model@0.5.3
  - @moxxy/client-core@0.15.1
  - @moxxy/client-platform-web@0.1.78
  - @moxxy/desktop-host@0.16.1
  - @moxxy/desktop-ipc-contract@0.16.1
  - @moxxy/plugin-vault@0.47.1
  - @moxxy/runner@0.2.64
  - @moxxy/workflows-builder@0.1.61

## 0.47.0

### Minor Changes

- ded9828: Show and set a schedule's time window outside the chat. `moxxy schedule add` takes `--from` and `--until` next to `--cron`, refused by the same rules as the `schedule_create` tool. `moxxy schedule list` prints the window and its next fire now comes from the scheduler itself, so it no longer says "in a few minutes" for a window that opens at 23:00. The desktop Schedules list shows the window under the cron ("29.10, 23:00 → 30.10, 07:00", or "ended …" once it is over, which is why the schedule is off), and its "When" cell no longer cuts the next fire short. The "Runs in" session picker (schedules, workflows, webhooks) no longer grows past its column over the State toggle when session titles are long.
- 3879896: Create schedules from the desktop. Automations → Schedules has a New schedule button that opens a form: what Moxxy should do, how often (every few minutes or hours, every day, weekdays, every week, once, or a cron), optionally between two dates, a name filled in from the prompt and the chat it runs in. It says in one sentence what will happen, points at what is missing under each field, and never saves a schedule that could not run. The screen itself is redrawn as cards in the Settings look instead of a table: each schedule says its repeat in words ("Every 30 minutes"), then its window, next and last run; a schedule can be deleted (after a confirmation), and the list refreshes itself every 30 seconds.

  Behind it: the new `scheduler.create` IPC command, checked in the host by `scheduleDraftProblem`, the scheduler's shared rules for a new schedule (`@moxxy/plugin-scheduler`); `useScheduler` gains `create` and an optional `refreshEveryMs`, and keeps one list for the whole window, so the Automations sidebar no longer misses a schedule created, paused or deleted on the screen; `Modal` takes a `className`.

  Fixed: a running Moxxy no longer misses schedules created, paused or deleted by the desktop or `moxxy schedule`, and no longer writes its old copy back over them. Each process kept its first read of `schedules.json` for good; the store now reads the file again before every read and every change (`sharedWithOtherProcesses` in `createJsonFileStore`).

### Patch Changes

- 1e49040: A time window no run falls inside is refused instead of saved. "Every 5 minutes from 03:47 to 03:49" would never run, because the next run is 03:50: the `schedule_create` tool, `moxxy schedule add` and the desktop's New schedule form now say so, and the form's sentence no longer promises runs. `firstFireBetween` in `@moxxy/sdk/cron` finds the first fire inside a window.

  An idle scheduler no longer touches `schedules.json`. Every running Moxxy rewrote the file on each 30-second tick while syncing skill schedules, even with nothing to change. It now compares first, and takes the file lock and writes only when something changed.

- 24bd7f3: One set of rules for a new schedule, wherever it comes from. The `schedule_create` tool, `moxxy schedule add` and the desktop's New schedule form now check a draft with the same `scheduleDraftProblem` (split into `scheduleShapeProblem` and `scheduleTimingProblem`). A one-shot time more than a minute in the past is refused everywhere: the tool tells the model to ask the user for a new time, and the CLI exits with code 2 instead of only warning. A time set for the current minute still runs.

  Two processes changing the schedules file at the same moment no longer lose each other's change: a store created with `sharedWithOtherProcesses` takes a short-lived `<file>.lock` around each change, and takes over a lock left behind for more than 10 seconds by a process that died.

  The New schedule form starts with "Runs in" set to the chat you are in. It checks a custom cron as you type and shows an example when it is wrong. When the host refuses a save, the reason appears under the field it is about, in the form's own words; anything else shows as a sentence at the bottom of the form. The Schedules screen says "Next run: starting now" instead of "due now", and reads the list again a few seconds after the soonest run starts instead of waiting for the next 30-second refresh.

- 59e2daa: Move the desktop's dev-time `vite` to 6.4.5, the fix for GHSA-8g5g-mxqh-grgj (`server.fs.deny` could be bypassed with query strings on the dev server). Only the development server was affected; the packaged app does not ship Vite's server.
- Updated dependencies [1e49040]
- Updated dependencies [5f83fb5]
- Updated dependencies [ded9828]
- Updated dependencies [3879896]
- Updated dependencies [24bd7f3]
  - @moxxy/sdk@0.47.0
  - @moxxy/cli@0.47.0
  - @moxxy/desktop-ipc-contract@0.16.0
  - @moxxy/desktop-host@0.16.0
  - @moxxy/client-core@0.15.0
  - @moxxy/desktop-ui@0.3.3
  - @moxxy/chat-model@0.5.2
  - @moxxy/client-platform-web@0.1.77
  - @moxxy/plugin-vault@0.47.0
  - @moxxy/runner@0.2.63
  - @moxxy/workflows-builder@0.1.60

## 0.46.0

### Minor Changes

- 546836d: Replace the retired ChatGPT-token connection and transcription with official OpenAI API-key voice and Codex agent migration. Add shared Voice settings sections, concrete agent progress, and the stateless Responses API: always on OpenAI's own API; every other OpenAI-compatible server tries it first and falls back to Chat Completions when the server has no Responses route (Z.ai stays on Chat Completions; `api` in a provider's config pins either protocol). No paid-use confirmation dialog.

  A config that still names the retired ChatGPT sign-in is saved as "ChatGPT — Codex agent" once the Codex agent starts, so the move and its notice happen once; without Codex the config is left alone and provider recovery explains the removal with the real reason. Startup no longer stops when installing the Codex agent fails offline for a profile that had the sign-in only as a fallback.

  Expose the existing shared secret redactor at `@moxxy/sdk/redact` for browser consumers; voice progress masks credentials in commands, task descriptions and plan steps before shortening them.

  Wait for the first plugin preparation before provisioning a provider, so saving an OpenAI key on first launch cannot race the installer's writes.

### Patch Changes

- 2a266cc: Split providers by how the person signs in, named the same everywhere: "SDK · OAuth login" (agent apps such as Claude Code, Codex and OpenCode) and "API · API key login" (models Moxxy calls with an API key), in the model picker, Settings → Providers and the first-run provider step. The model picker's headings stand apart from the providers under them, with a hairline between the kinds. The first place in the app is called "Workspaces" instead of "Runs"; ⌘K still finds it by "runs".
- 546836d: One hook saves any API key to the vault without reading it back; the Gemini key in Settings → Voice now uses it, with no visible change.
- 6833c5c: Coming back to a chat while its agent still works keeps showing it at work. The app read a reply marked as the end of the turn as the end, even with the turn's tool calls after it in the log; a turn now ends on a reply only when no work of the turn follows it.
- Updated dependencies [546836d]
  - @moxxy/cli@0.46.0
  - @moxxy/sdk@0.46.0
  - @moxxy/chat-model@0.5.1
  - @moxxy/client-core@0.14.1
  - @moxxy/client-platform-web@0.1.76
  - @moxxy/desktop-host@0.15.1
  - @moxxy/desktop-ipc-contract@0.15.1
  - @moxxy/plugin-vault@0.46.0
  - @moxxy/runner@0.2.62
  - @moxxy/workflows-builder@0.1.59

## 0.45.0

### Minor Changes

- db33b95: The agent can ask you a Question when a decision is genuinely yours (`ask_user`): one to four questions, each with two to four suggested answers and room for an answer of your own. The Question is part of the conversation, so every place you talk to it shows the same one: a card above the composer in the desktop, a dialog in the terminal UI, a message with answer buttons in Telegram and Discord (a plain reply counts as your own answer), and a card on the phone. The first answer, from any of them, closes it everywhere, and the conversation keeps it: the transcript shows each question and what you chose ("You answered") in the desktop, the terminal UI and on the phone, and the bot's message is edited to say it. The focus window shows the Question too, beside the mark and in the Mini Chat. A Question never asks leave to act and auto-approve never answers it; with nobody to answer (a headless run) the agent is told to decide on its own and say what it chose. Goal mode runs unattended, so it does not offer the Question at all: the agent picks the sensible default and lists those choices in its final summary. A Question left open by a run that stopped is closed when the conversation resumes, so none is offered for an answer nobody waits on.

  For plugin authors, `@moxxy/sdk` adds the Question types and helpers (`QuestionItem`, `QuestionOutcome`, `openQuestionsFromEvents`, `questionAnswersProblem`, the draft helpers) and `ToolContext.ask`, `ToolDef.notInModes` (the opposite of `modes`), plus a `question-answer` tool display (`QuestionAnswerDisplay`, `isQuestionAnswerDisplay`, `questionAnswerLines`) for showing what the person chose. Runner protocol 26 adds `question.answer`; a newer client on an older runner gets an "update the CLI" error.

- 71e90e5: You can now see what Claude's and Codex's background work does. The desktop's work panel has an Agents pane listing the chat's helpers and the commands the agent left running. Picking one opens its mini chat (the helper's task, what it said and the tools it called, its answer) or what a command printed when it ended, with Stop while it runs. "Agent continued" in the chat opens the work that ended there instead of repeating its name in a box, the pane can point back at that entry, and a line above the message box says what runs in the background. A helper's steps now show as they happen, not at the agent's next turn, and work the person stopped on Codex opens no empty "Agent continued" turn. Every surface reads the same records: the list of what runs now is part of the session's info, so a restarted runner shows nothing stale running.

  The SDK adds the `subagent_message`, `background_work` and `background_work_ended` agent step events, `subagent_completed.stopped`, `AgentBackgroundWork`, `AgentWorkEnd`, `AgentActivity`, `agentActivityRecord`, `isAgentWorkEvent`, `isSubagentEvent` (also in the browser-safe `@moxxy/sdk/agent-work` entry), `LLMProvider.onAgentActivity` and `stopBackgroundWork`, `AgentTurnStart.workId`, `TriggerOrigin.workId`, `SessionInfo.backgroundWork` and `ClientSession.stopBackgroundWork`. Runner protocol v29 adds `session.stopBackgroundWork`. `@moxxy/agent-connection-kit`'s `AgentSessionPool` gains `onActivity`, `activity` and `running`.

- b6c11c4: Keep the Claude, Codex and OpenCode CLIs installed and up to date. Moxxy checks them at start and every hour (installed, signed in, and against the vendor's latest on npm) and keeps the answer in the session, so every surface says the same: a line above the prompt in the TUI, a line above the message box in the desktop (closable for an optional update until the next version), connection rows in Settings → Providers and in first-run setup with install and update and a progress bar, `moxxy doctor`, and the new `moxxy agents status|install|update`. Installs use the vendor's installer and updates the agent's own command; a CLI older than the versions Moxxy was checked against must be updated first, and the desktop never updates one during a turn. The SDK adds `ProviderDef.agentCli`, `AgentCliReport`, `fetchNpmLatest` and `killTree`; runner protocol 28 adds `provider.checkAgents`.
- 99d12b2: Add a searchable media library for each chat in the work panel, with photos, files and shared links, sender filters, duplicate detection and image navigation. Index the full conversation incrementally and load thumbnails as they enter view.
- a3fbd14: Settings → Voice gets a Transcription choice: Cloud (OpenAI over the ChatGPT login, as before) or Local (Whisper turbo on this computer, offline once its model is on disk). The first switch to Local asks before it downloads the model (about 1 GB), then shows a progress bar with Cancel; the download runs in the background, so the app stays usable and the bar shows again when you come back to the tab. A toast says when Local is ready or why it could not start, and if it cannot start Moxxy stays on Cloud. The installer now ships the local Whisper plugin.

  Whisper turbo now downloads as its three files from Hugging Face, in parallel, pinned by size and sha256, instead of a `.tar.bz2` that had to be unpacked; that unpacking took about 67 s against 9 s for the download. Local Whisper offers only the multilingual turbo model: `tiny`, `base` and `small` are gone, and a config still naming one of them is rejected with a message listing `turbo`.

  The desktop shows toasts: a chat that finishes or asks while you are elsewhere in the app, and work the host finishes in the background (`app.notice`), shown as a toast while the window is in front and a system notification otherwise. Settings → Preferences → Notifications switches each kind on its own: "In-app toasts" for the notes inside Moxxy, and "System notification" for the macOS, Windows or Linux notification while Moxxy is in the background.

  `@moxxy/model-fetch` adds `ensureModelFiles` and `modelFilesReady` (also at `@moxxy/model-fetch/files`); `@moxxy/config` adds `clearCategoryDefault`.

- 332e4c2: Collaborative mode is gone. The desktop no longer has a Collaborate tab, the terminal no longer has `/collab`, and the CLI no longer has the internal `moxxy collab` and `moxxy agent` commands. The `@moxxy/mode-collaborative` and `@moxxy/plugin-collab` packages are no longer bundled and were removed from the repo and from the install catalog. The `collab.*` desktop IPC commands and events and the `CollabRunSummary` type were removed, along with `CollaborationBlock` and its views in `@moxxy/chat-model`. Collaboration events in old saved runs are no longer shown.

### Patch Changes

- 71f8aa8: Claude and Codex now say how much of the person's plan is left. From three quarters of a window used, a line above the message box says so ("Claude has used 94% of its weekly limit · resets Sat at 08:00"); once the limit is used up, the turn ends with a note saying which limit and when it resets, instead of the agent's raw error, and the line turns red until then. The terminal shows the same line and note, and the phone app, Telegram and Discord the note, all from the same record in the conversation. The SDK adds the `account_limit` agent step event, `AgentAccountLimit`, `recordedAccountLimit`, `accountLimitOfEvent`, `accountLimitInForce`, `sameAccountLimit`, the `@moxxy/sdk/agent-account-limit` entry and `LLMProvider.agentName`.
- 072b8b5: Auto-approve follows the person across connections: a switch they set stays as they set it on every agent the conversation goes to, both ways. Until they set it, each agent runs as it is set up on its own and that no longer carries over: a conversation that came back from a Codex set never to ask to Claude (whose settings ask, or name no mode), or to a model provider of Moxxy's own, asks again instead of acting without asking.
- df6396c: Claude, Codex and OpenCode are told, as they connect to Moxxy's tools, what those tools are, and that Moxxy's browser opens its pages in the panel next to the chat, where the person watches and can take over; using it is the agent's choice. When Codex's helper or a command it left running in the background ends between messages, Moxxy opens an "Agent continued" turn to show it, as it does for Claude, instead of marking the command as failed and losing the helper's answer; Telegram, Discord, Slack, Signal, WhatsApp and iMessage show such turns too. Codex's generated pictures show under the call, and anything Codex reports that Moxxy does not know shows as a plain tool call instead of disappearing. A group of an agent's helpers is now described in the same words in the desktop, the terminal and the phone ("2 agents finished, 1 failed"); Codex's helpers no longer read "1 subagent agent".
- 27c6e0a: On Windows, the version check and update of an agent CLI installed with npm (Claude Code, Codex, OpenCode) now run what the npm `.cmd` shim points at, instead of reporting the version as unknown and failing the update. The tests of `moxxy agents` and the desktop's install and update stand in for the CLIs with Node scripts, so they run on Windows too.
- 84ff880: The desktop finds the agent CLI the terminal runs even when the login shell does not answer: folders added only as a fallback (`/opt/homebrew/bin`, ...) come after the vendor installer's copy, so an old Homebrew `claude` no longer wins over a current `~/.local/bin/claude`. The version check, a conversation and Update now use the same copy, also one named by `CLAUDE_CODE_EXECUTABLE`, `CODEX_EXECUTABLE` or `OPENCODE_EXECUTABLE`. Of nvm's node versions the default one is searched first and the rest newest first (not by name), so an OpenCode under an old node no longer wins. A login shell that does not answer in time is stopped together with whatever its profile started. A failing shell makes way for the account's own shell and then launchd's PATH on macOS. Notices, `moxxy agents status` and `moxxy doctor` name the file checked and where it came from; a Homebrew copy updates with `brew upgrade`, and a copy inside an app (the Codex in ChatGPT.app) is left to that app.
- 025642a: The "Agent continued" marker in the chat stays one line. When the agent's background work was named by a long shell command, the name wrapped and turned the pill-shaped marker into a large oval with text spilling past its edge. The name is now cut with an ellipsis, and hovering it shows the whole command.
- 29841af: Show a completion note when an agent-initiated turn finishes without a reply or tool activity, consistently across desktop, terminal, mobile and messaging channels.
- a41b0f5: Agent connections run at Low effort until the person picks one, and the desktop's effort menu offers them Low to XHigh without "Off". The agent's account limit moved from the line above the message box into the Model & usage window, where it also says how much is used while there is room. OpenCode offers its free `opencode/space-bunny-free` model next to `opencode/big-pickle` before it is switched on. Many thoughts one after another fold into one "Thinking" line with their count.
- 90ab0bb: The images a tool returned now show in the conversation: in the desktop as thumbnails under the tool's line, every image of the call, each opening in the image preview; in the terminal as a line naming how many came back, their kind and size. An image sent twice shows once. That covers Moxxy's own screenshot tools and what Claude, Codex and OpenCode look at while they work: a screenshot taken while controlling the computer, an image file read, the file Codex's `view_image` names. Before, the agent connections dropped the image, and the desktop showed the image of a Moxxy tool as base64 text. Every image is also handed to the model after a switch to an API connection. The SDK exports `toolImagesOf` and `imageToolOutput`.
- cb494ef: The Claude, Codex and OpenCode agent connections offer the models the agent itself offers: with the hourly CLI check Moxxy asks Claude (`supportedModels()`), Codex (`model/list`) and OpenCode (`opencode models`), so GPT-6.1 Sol, Haiku 5.5 and every OpenCode model show as they do in the CLIs, also while another connection runs the conversation. The usage bar shows the context window the agent reports it runs the model with (Codex `modelContextWindow`, Claude `modelUsage`, OpenCode `usage_update`), recorded in the log as a new `context_window` agent step event. The built-in lists, used until the agent answers, add `gpt-6.1-sol` (500k), start the other GPT-6 models at Codex's 272k, and replace Claude Haiku 4.5 with 5.5 (1M window, 128k output); an unknown Claude or Codex model starts at 400k, an OpenCode model at 200k. The desktop's context bar on an agent connection shows how full the agent's context is (Claude's last call, OpenCode's `usage_update.used`, Codex's last call, as a new `context_used` agent step event and `provider_response.contextTokens`) instead of the usage the whole turn added up, which showed 100% after a few tool steps.
- b6c11c4: Auto-approve on an agent connection is the truth from the first moment and the person's switch always wins. A conversation on the Claude connection reads how the person's Claude runs on its own (its settings, merged and trust-filtered the way Claude does) as it starts, so the switch shows on for a Claude that defaults to bypass permissions before the first message; once the person turns it off, Claude starts asking even over that default, also after a restart. Codex and OpenCode no longer turn on auto-approve the person turned off before their first message. The SDK adds `ProviderDef.ownAutoApprove`, `AgentStepRequest.autoApproveRecorded` and `autoApproveRecorded`.
- 603c08a: On Windows, closing a conversation ends the whole process tree of its Codex or OpenCode, so a Codex installed with npm (a Node launcher with the native agent as its child) no longer keeps running after the conversation closes.
- 887b8b7: Claude, Codex and OpenCode can now use the person's Moxxy skills. Moxxy lends them one more tool, `load_skill`, whose description lists the person's skills (project, user and synthesized) and the skill of a Moxxy feature whose tools the agent is lent (Moxxy Browser, Computer Use); the agent reads a skill's instructions by name. Claude and Codex see the tool upfront instead of behind their tool search (Codex sees all of Moxxy's tools upfront). A skill the agent has itself under the same name is left to the agent, and a skill saved during the conversation reaches the agent at its next message. Reading a skill no longer asks the person for permission, also in API conversations. When an agent says again that its limit is used up without saying when it resets, the reset it gave before still shows. The SDK adds `AgentStepRequest.skills` and `withKnownReset`.
- 072b8b5: An agent that comes back to a conversation, or goes on in a new session of its own, acts on the person's new message again instead of taking it for part of the earlier turns Moxxy hands it. Moxxy's record of the conversation now ends by saying that the person's newest message comes next, and Claude gets the record in a message of its own before the person's message, as it already did before a goal; on the first message after a switch Claude answers a few seconds later.
- f42167d: First-run setup offers the Codex and OpenCode agents next to Claude, and an agent connection's state chip sits beside its name so the account and version line under it stays on one line.
- a8e8418: Claude Agent: the times Claude sets itself to come back (ScheduleWakeup, `/loop`, CronCreate) show above the message box ("Back at 22:59 · in 3 min") and under "Scheduled" in the Agents pane, read from Claude's own list (`SessionInfo.scheduledWakeups`, runner protocol 31); the turn it comes back in reads "Scheduled check-in". The Agents pane and the background line are drawn with the app's own pieces, and the desktop's close, warning, check, fit and broadcast marks are icons rather than text glyphs. The cron parser moved to `@moxxy/sdk/cron`.
- 322f2ce: An agent's list of steps now shows as one list per turn, updated in place as it works: done, in progress, waiting. Claude's task tools (`TaskCreate`, `TaskUpdate`, `TaskList`, or `TodoWrite` on older Claude Code), Codex's plan updates and OpenCode's `todowrite` (or an ACP plan) all feed it. Codex's checklist tool, off by default since Codex 0.152, is turned on for the conversations Moxxy starts unless the person's Codex config sets it either way. In the desktop it is a card in the conversation and, while the turn runs, a bar above the message field saying which step the agent is on; in the terminal it is a list of lines marked ✓, ● and ○. Before, every change to the list showed as a separate tool line with raw text. The SDK exports the `step-list` display and `stepsFromTodos`, `stepListOutput`, `stepListProgress`.
- fdc0102: Stop on a Codex agent conversation now also ends the commands the stopped turn started, which Codex otherwise leaves running; a command an earlier turn left running (a dev server) keeps running. The Codex connection knows the kinds Codex 0.163 sends, and the OpenCode agent offers only `opencode/big-pickle` before it is switched on, since `opencode/space-bunny-free` is no longer offered.
- 4af5560: Helpers an agent starts itself now show as sub-agents, the same row as Moxxy's own: Claude's `Agent` tool (with the helper's tool calls and answer), Codex's subagents (their tool calls, answer and tokens from their own thread) and OpenCode's `task` (its answer; OpenCode does not report the helper's tool calls, so the row does not count them). A helper still working when its turn ends says "in the background" on its row, and what it does later shows in a row of its own where it happened. Before, Claude's helper's tool calls showed as the main agent's, and a Codex subagent finishing its turn ended the Moxxy turn before Codex answered. The SDK adds the `subagent_started`, `subagent_tool_call` and `subagent_completed` agent step events and `SUBAGENTS_PLUGIN_ID`.
- 072b8b5: A Claude or Codex conversation that went to another connection and came back shows again the turn the agent takes up by itself when work it left running in the background ends ("Agent continued"). Switching connections gives the conversation a new provider client, while the agent it started keeps running; the agent's own turns now reach whichever client the conversation has, through the pool that keeps the agents running (`AgentSessionPool.onAgentTurn` / `agentTurn` in `@moxxy/agent-connection-kit`).
- 3c1527c: When Claude's background helper finishes between the person's messages, Moxxy now opens a turn for Claude at once, marked "Agent continued", with the helper's work and Claude's report. Before, that report waited for the person's next message and mixed into its answer. Moxxy's rules now apply to a helper's commands between turns as well (before, only Claude's own approvals did). The phone app folds helpers the same way as the desktop, including "in the background", and shows these turn notes. The runner no longer treats a turn started later from within a client's finished turn as that client's. The SDK adds the `'agent'` trigger origin, `LLMProvider.onAgentTurn`, `AgentTurnStart` and `AgentStepRequest.continuesAgentTurn`.
- 46b20d3: **Update** on an agent connection in the desktop no longer fails for an OpenCode installed with npm. The desktop puts the Node it installs for you first on its own `PATH`, and the agent's update inherited it: `opencode upgrade` asked that Node's npm how OpenCode was installed, found nothing and stopped with "Could not detect the installation method". The agent's own update command now runs with the desktop's Node folder last, so it reaches the npm that installed the agent, on Windows (where the variable is named `Path`), macOS and Linux alike. An agent installed inside that Node folder keeps it first. Install, conversations and every other program are unchanged.
- 178a215: When Claude, Codex or OpenCode uses the person's computer with its own tools, Moxxy now says so: the desktop shows the Computer Use strip at the top of the conversation ("Codex is using your computer", the app it last named, Stop to stop the turn), and the terminal a line above the prompt (Esc stops it). It shows from the agent's first computer call in the turn until the turn ends. The SDK exports `agentComputerUseOf`, and a provider can name its agent (`agentName`), which session info reports.
- 290cba7: A finished turn's work folds into one line over the answer in the desktop conversation: "Worked for 4m 12s · 12 steps", opening to every step as it was drawn. The agent's comments along the way, its thoughts, tool runs and diffs no longer stretch the conversation; the person's messages, errors, "Stopped", notes, answered questions, the list of steps, a mode's card and the turn's last message stay in view, and the turn still going stays open. The grouping is `groupWorkNodes` in `@moxxy/client-core` (with the `WorkNode` row and `keyOfNode`), so other surfaces can draw the same.
- 7cc93a2: "Always allow" on a request for access to an app now saves just that request: full access to Safari is let through later, also in a new conversation, but a request for Terminal or for more control still asks. Before, the answer was saved for the whole tool and every later request passed unasked. Within the conversation the answer covers the same request only, and Telegram and Discord now keep "Allow session" to the same request too for such a tool.

  For tool authors: the permission file takes `inputEquals` (exact values per input field), the SDK adds `alwaysAllowRule` and `createSessionGrants`, and runner protocol 32 carries `inputEquals` in `permission.addAllow` (a client never sends it to an older runner).

- e5dfc56: Claude Agent: a turn Claude wakes itself up for (ScheduleWakeup, `/loop`) shows in the chat when it happens. Its result carries no origin, so Moxxy took it for the person's: from the second one on, each reply waited for the person's next message and answered it with the stale one.
- e2fa1be: With auto-approve off, Codex asks before it changes anything again. Moxxy ran it with approval policy `on-request` and a read-only sandbox, which left asking to the model; at the low effort Moxxy gives an agent by default it mostly tried the write, was blocked and replied that it could only read. Codex now runs with `untrusted`, so Codex itself holds every command but a known-safe read, and every edit, until the person answers. Its sandbox is the workspace rather than read-only, as a model told it may only read at times declined a change before Codex could ask. A Codex that no longer takes `untrusted` falls back to `on-request` with a read-only sandbox. `pnpm test:agents:live` checks that Claude and Codex ask before a change when auto-approve is off.
- 46b20d3: On Windows, a conversation with Codex no longer opens an empty console window beside Moxxy. Behind an npm install's `codex.cmd`, Moxxy ran Codex's `codex.js` with Node, and that script starts Codex's own `codex.exe` without hiding its window, so Windows gave it a console of its own for as long as the conversation ran. Moxxy now starts that `codex.exe` itself, hidden, with the environment `codex.js` would give it (`CODEX_MANAGED_BY_NPM`, `CODEX_MANAGED_PACKAGE_ROOT`), and falls back to `codex.js` only when the program is not where npm puts it. An `ExecutableTarget` that runs a program directly can now carry environment for it.
- 9bfe644: Codex and OpenCode show their real auto-approve from the moment a conversation opens, not from the first message. Codex is asked for the folder's config by a short-lived `codex app-server` (no thread is started) and OpenCode for its build agent's rules. Work outside the project still asks the person while auto-approve is the one OpenCode's own rules turned on, also after a new OpenCode loads the session; once the person chose auto-approve it no longer asks. The SDK adds `AgentStepRequest.autoApproveFromAgent` and `autoApproveFromAgent`.
- a06de31: Desktop permission sheet: the answers now do what they say. "Allow once" lets one call run and the next call of the tool asks again; the new "Allow for session" lets the tool run without asking for the rest of the conversation (also across turns), and a new conversation (`/new`) starts with no such grant; "Always allow" still persists a rule. Before, the desktop never remembered a session answer, so the sheet came back for every call. The phone app's "Allow session" goes through the same path and now works too. The four answers carry hints naming the tool and fit the focus window's toast without being cut.
- f0422dd: The desktop installer carries the Codex and OpenCode agent connections beside Claude, so Settings → Providers → Coding agents lists all three after installing. Neither is on npm, so before this they could not be added at all; the resource check now fails a build without them.
- 76e9010: On macOS and Linux the desktop reads the PATH the person's terminal has, once at start, and puts it first. Started from Finder or the Dock it used a short system PATH instead, so it could pick an old Homebrew Claude Code over the current one in `~/.local/bin` (and report "Update required" for an up-to-date install), or not find a CLI that only the shell profile points at.
- a5d4b3a: Move to Electron 43.8, the fix for GHSA-jr5w-w6x2-84p9 (Electron no longer trusts the compromised eMudhra intermediate certificates), and pick up body-parser 2.4.0, the fix for GHSA-27r3-jxmh-p828 (trailing bytes after a compressed request body could tie up the server); body-parser reaches Moxxy through the MCP SDK's HTTP server. The zod copy pulled in by eslint-plugin-react-hooks moves to 4.6.6, the fix for GHSA-mrhx-c7xc-m3w5.
- e5fdbbf: The model name in the desktop header says "fast" only when the model in use really runs on a faster tier. Before, fast left on from an earlier model (a Codex model) still showed next to a Claude Code model, which has no fast tier and where the switch to turn it off is hidden.
- 204c659: The read-aloud button under an answer now sends the whole message to Gemini TTS in one request instead of one request per sentence, so it no longer runs into Gemini's rate limit. A message longer than about 3,000 characters goes in a few large parts, cut between sentences. The speech is kept on disk in `$MOXXY_HOME/cache/speech` (up to 500 MB, the clips heard longest ago are deleted first), so hearing a message again plays at once and costs nothing. Piper and other voices, and Voice Mode, read sentence by sentence as before and keep nothing. `@moxxy/plugin-tts-gemini` exports `GEMINI_TTS_READ_ALOUD_PART_CHARS`.
- 74ce7c5: Pick up ip-address 10.7.4, the fix for GHSA-rxp7-6hxx-x8q5 (a long IPv6 zone identifier matched in quadratic time); it reaches Moxxy through the MCP SDK's rate limiter. The dependency audit drops its acceptance of sprintf-js GHSA-hp3w-g68c-fv3c, which GitHub has withdrawn.
- d0cdd52: A link in the chat to a file whose path has a space in it (a folder like "Propozycje YouTube") opens the file again, in the chat and in the Media pane, and a link that cannot be opened now says so beside it instead of doing nothing.
- d0cdd52: The Media tab is in view at the work panel's default width (inactive tabs show their icon with a tooltip when the strip is narrow), and the Media pane reads the first chat of a new install instead of showing an error.
- de69828: The model picker (Model & usage, and a channel's model) now lists only the providers Settings → Providers shows as connected, split the same way: coding agents (Claude, Codex, OpenCode) above model providers. A provider with no key, a signed-out agent or a local server that does not answer is no longer offered. The running provider always stays.
- 6f4d652: A new conversation no longer starts on the provider's biggest model when no default model is chosen. It starts on the provider's light starter model instead: Haiku 5.5 for Claude, GPT-6 Luna for Codex (both the agent connection and the ChatGPT sign-in). A default model chosen in Settings → Default model still comes first, and a conversation keeps the model it last ran on. Settings → Default model, the chat's effort and fast controls, a bot's "Default" model and the terminal's header now show the model that really runs, not the first one listed. The helper calls Moxxy makes by itself, outside the conversation, run on the starter model too instead of the biggest one: merging memories (`memory_consolidate`), drafting a workflow (`workflow_create`, unless the host sets a draft model) and the post-turn reflection.

  The SDK adds `LLMProvider.starterModel`, `ProviderDef.starterModel`, `ProviderInfo.starterModel` and `startingModel()`. The runner protocol goes to v30 (`ProviderInfo.starterModel`, additive); an older runner leaves it out and surfaces fall back to the first listed model.

- 9298c87: Saving a theme preference outside Electron no longer initializes its npm binary package, which could download Electron and time out the Windows test suite. The desktop still synchronizes its native theme when running inside Electron.
- 05fc1e7: First run is clearer about providers and never leaves the agent in a random folder. The provider picker now groups "Coding agents · SDK" (Claude Code, Codex, OpenCode) apart from "Model APIs" (Anthropic, OpenAI, …), and `settings.providerCatalog` returns `{ name, kind: 'agent' | 'api' }` entries instead of bare names. Skipping the workspace step now keeps a real workspace: the built-in Moxxy workspace is saved, brought to front and given the folder `~/Moxxy` (inside `MOXXY_HOME` when that is set), and the app starts its first runner there instead of in whatever folder the app process started in. The workspace step says where a skip keeps working. Workspaces that are already saved keep their folder.
- 46b20d3: OpenCode 2 works with the OpenCode agent connection. OpenCode 2 is published on npm as `@opencode/cli` instead of `opencode-ai`, so on Windows Moxxy looked for `node_modules\opencode-ai\bin\opencode.exe` behind the `opencode.cmd` shim, did not find it and showed OpenCode as "installed, but Moxxy could not read its version". Moxxy now runs `node_modules\@opencode\cli\bin\opencode.exe` when it is there and OpenCode 1's program otherwise, checks for updates against `@opencode/cli`, and installs that on Windows. OpenCode 2's `opencode acp` runs a private server with no port and refuses `--port` / `--hostname`, so Moxxy starts it with `acp` alone, as it does when it cannot read the version; its background helpers are not listed yet, since ACP does not report them. OpenCode 1 keeps its HTTP API on the port and password Moxxy picks. `pnpm test:agents:live` reads each agent's version as the connection finds and starts it, so it also runs on Windows with agents installed through npm.
- 836a379: Update hono to 4.13.13 and follow-redirects to 1.16.1, which fix newly published advisories (a middleware bypass in hono's static serving, and credential headers kept across redirects in follow-redirects).
- a41b0f5: The plan card offers Rewrite (say what does not fit; it is sent in plan mode) and Dismiss next to Implement and Run as goal, and every newest plan keeps all four even when the agent says more after it. Claude's plan in plan mode now arrives on the same card as Codex's and OpenCode's instead of an Allow/Deny prompt, also when Claude only rewrote its plan file without handing the plan over again, and an agent that writes its plan as a plain message is asked once to hand it over.
- 11b54d4: Settings → Providers splits the list in two: "Coding agents" (the agent on this computer does the work, on its own sign-in) above "Model providers" (Moxxy calls the model with an API key or a sign-in), each with its own heading, count and one line on what sets it apart.
- 191a5b4: The mobile app is gone, and with it everything that existed only to pair a phone. The desktop no longer has a Mobile place in its menu or search, and no longer starts a WebSocket bridge (the `MOXXY_WS_*` variables do nothing now). The CLI no longer has `moxxy mobile`, the `MOXXY_MOBILE_*` variables or the enterprise profile's `channels.mobile` lock. The `@moxxy/plugin-channel-mobile`, `@moxxy/ipc-server-ws` and `@moxxy/client-transport-ws` packages, the `mobileGateway.*` desktop IPC commands and event, the `mobileGatewayEnabled` preference and `useMobileGateway` were removed. Conversations started from the phone still show in the desktop history, and a preferences file that still names the gateway still loads.
- b671c11: Stopping a runner whose start failed (a missing workspace folder, no `node`) no longer signals it. The process never started, and on Node 22 the signal could reach `kill(0, SIGTERM)`, the app's whole process group.
- 066a949: Skills installed with `npx skills` now load: a skill description may be up to 1024 characters (was 240, which silently dropped most third-party skills). The desktop Skills view lists folder skills (`<name>/SKILL.md`) and shows why a skill cannot load, and a new built-in `install-skill` skill tells the agent to copy installed skills into `~/.moxxy/skills` and check them before reporting success.
- 8a8a7f3: Voice Mode's microphone now turns off and on with ⌘D (Ctrl+D on Windows and Linux), in the main window and in Focus Mode, also while typing in the message box. The shortcut is listed under Voice in the keyboard shortcuts sheet (⌘/). Outside a call it does nothing.
- 72395d8: Voice Mode's microphone button now sits in the closed voice card, beside what Moxxy is doing ("Listening", "Speaking", "Thinking"…): in the accent while it listens, cut and red while it is off. Before, it was hidden on the right of the card until the card opened, so with the card closed you could tell the microphone was off only while Moxxy was idle. It stays in that one place whether the microphone is on or off and as the card opens; the right of the card keeps only End. A screen reader hears "…, microphone off" after the state.
- fa44b8c: Move to zod 4.6.6, the fix for GHSA-mrhx-c7xc-m3w5 (a crafted value could make validation use up memory). Moxxy keeps zod 3's API from it: every import is now `zod/v3`, and `z` from `@moxxy/sdk` is zod 3's API as before, so schemas, validation and the tool schemas models see are unchanged. The SDK's `zod` peer range is now `^4.6.6`. A plugin should build its tool schemas with `z` from `@moxxy/sdk` or `zod/v3`: one built with zod 4's API reaches the model with no fields. Also pick up undici 8.12.3, 7.30.1 and 6.29.1 (GHSA-xjj6-f33q-929c, GHSA-4qv8-2p9j-2685, GHSA-f72v-6w45-q472) and fast-uri 3.1.9 (GHSA-w74x-v6f9-j3xg and three more).
- Updated dependencies [71f8aa8]
- Updated dependencies [db33b95]
- Updated dependencies [072b8b5]
- Updated dependencies [a491acf]
- Updated dependencies [b69e40f]
- Updated dependencies [71e90e5]
- Updated dependencies [df6396c]
- Updated dependencies [27c6e0a]
- Updated dependencies [84ff880]
- Updated dependencies [b6c11c4]
- Updated dependencies [02119e8]
- Updated dependencies [29841af]
- Updated dependencies [211f80c]
- Updated dependencies [a41b0f5]
- Updated dependencies [49dd789]
- Updated dependencies [90ab0bb]
- Updated dependencies [cb494ef]
- Updated dependencies [b6c11c4]
- Updated dependencies [603c08a]
- Updated dependencies [887b8b7]
- Updated dependencies [072b8b5]
- Updated dependencies [a8e8418]
- Updated dependencies [2d3280f]
- Updated dependencies [322f2ce]
- Updated dependencies [7868760]
- Updated dependencies [fdc0102]
- Updated dependencies [4af5560]
- Updated dependencies [ee669b7]
- Updated dependencies [072b8b5]
- Updated dependencies [3c1527c]
- Updated dependencies [178a215]
- Updated dependencies [290cba7]
- Updated dependencies [318d476]
- Updated dependencies [7cc93a2]
- Updated dependencies [2773a2b]
- Updated dependencies [bf68cf7]
- Updated dependencies [d920c9d]
- Updated dependencies [6e54a6b]
- Updated dependencies [e5dfc56]
- Updated dependencies [38d93ba]
- Updated dependencies [1329245]
- Updated dependencies [8472068]
- Updated dependencies [deeeeea]
- Updated dependencies [e2fa1be]
- Updated dependencies [46b20d3]
- Updated dependencies [9bfe644]
- Updated dependencies [d2de3a1]
- Updated dependencies [7d718f6]
- Updated dependencies [a06de31]
- Updated dependencies [347a3cd]
- Updated dependencies [6f4d652]
- Updated dependencies [1fe7d4e]
- Updated dependencies [bf4d2cd]
- Updated dependencies [05fc1e7]
- Updated dependencies [46b20d3]
- Updated dependencies [d118b03]
- Updated dependencies [2c3a14e]
- Updated dependencies [d2de3a1]
- Updated dependencies [2160501]
- Updated dependencies [836a379]
- Updated dependencies [a41b0f5]
- Updated dependencies [2b9c87f]
- Updated dependencies [332e4c2]
- Updated dependencies [191a5b4]
- Updated dependencies [643ad36]
- Updated dependencies [ebbc10d]
- Updated dependencies [a06de31]
- Updated dependencies [066a949]
- Updated dependencies [fa44b8c]
  - @moxxy/cli@0.45.0
  - @moxxy/sdk@0.45.0
  - @moxxy/chat-model@0.5.0
  - @moxxy/client-core@0.14.0
  - @moxxy/desktop-ui@0.3.2
  - @moxxy/runner@0.2.61
  - @moxxy/desktop-host@0.15.0
  - @moxxy/desktop-ipc-contract@0.15.0
  - @moxxy/client-platform-web@0.1.75
  - @moxxy/plugin-stt-whisper-codex@0.45.0
  - @moxxy/plugin-vault@0.45.0
  - @moxxy/workflows-builder@0.1.58

## 0.44.0

### Minor Changes

- b76bd98: Moxxy has a new logo: a metal ribbon around a dark visor with two glowing eyes, replacing the woven squares. It is everywhere the old one was: the desktop window, Dock and installer icons, the macOS menu bar (a drawn one-colour glyph: a speech bubble with the visor clear and the two eyes inside it), the sidebar, splash and focus window, the mobile app and its icon (which, being native, changes only with a new store build), and the terminal banner. Loading marks now breathe (they ease smaller and dim, then back) instead of turning. The logo blinks now and then in the sidebar's masthead and in the macOS menu bar, and holds still when the system asks for reduced motion. Every logo file comes from one source picture through `assets/brand/build.sh`, and tests fail when a shipped copy drifts from it. The old mark, wordmark, lockups and social card are kept in `assets/brand/alternates/weave/`.

### Patch Changes

- 3102431: Dependency updates: the OpenAI and Anthropic SDKs, Electron, Playwright, ESLint and the other minor and patch updates, plus jsdom 30, pdfjs-dist 6 and @huggingface/transformers 4. PDF text extraction follows the pdfjs 6 API. The anonymizer now ships the onnxruntime-web `asyncify` WASM files that transformers 4 loads, still served from the app itself and never from a CDN. `http-cache-semantics` 4.3.0 fixes GHSA-ch52-4w7c-c8xp, so that advisory is no longer on the accepted list. The GitHub Actions are updated as well, and Dependabot no longer proposes major `@expo/*` updates, which only move with an Expo SDK upgrade.
- d70839e: Large attachments no longer lock a chat in a reconnect loop. The runner keeps a client that is still taking a large frame (it drops only one that takes nothing for the grace window), sends clients large attachments by name and size only, and caps each history page; a client reads an attachment's bytes back in slices with the new `session.readAttachment` (runner protocol 26). Each model request carries at most 20 MB of attachments: the newest go in full, older ones become a note, and `recall({ attachment })` (a file name or the note's key) shows one to the model again, even from a summarized turn. The Anthropic provider now sends an image or document returned beside a tool result inside that result instead of dropping it. The desktop re-attaches to a runner that is still alive instead of restarting it, stops with a clear error after repeated failures, logs a runner that fails to start instead of crashing, and attaches any file: one the model cannot take whole goes as a note with its path on disk. A chat already stuck this way opens again after the update, with its history intact.
- Updated dependencies [3102431]
- Updated dependencies [d70839e]
- Updated dependencies [b76bd98]
  - @moxxy/cli@0.44.0
  - @moxxy/sdk@0.44.0
  - @moxxy/chat-model@0.4.17
  - @moxxy/client-core@0.13.35
  - @moxxy/client-platform-web@0.1.74
  - @moxxy/desktop-host@0.14.26
  - @moxxy/desktop-ipc-contract@0.14.31
  - @moxxy/ipc-server-ws@0.1.73
  - @moxxy/plugin-channel-mobile@0.44.0
  - @moxxy/plugin-stt-whisper-codex@0.44.0
  - @moxxy/plugin-vault@0.44.0
  - @moxxy/runner@0.2.60
  - @moxxy/workflows-builder@0.1.57

## 0.43.0

### Minor Changes

- e4ad088: Settings → Providers has a **Default model**: the model, reasoning effort and fast tier a new conversation starts with. It is written to the config (`plugins.provider.default`, `plugins.provider.items.<provider>.model`, `context.reasoning`, `context.fast`), so the desktop, the terminal and the channels all start the same way; before, a conversation that named no model ran on the first one its provider lists, whatever the config said. The model control in the chat header now names the model a turn will run on instead of the provider. An effort or fast switch made in a conversation stays with its workspace and no longer carries over to every other one.

### Patch Changes

- Updated dependencies [7b24827]
- Updated dependencies [45f501a]
- Updated dependencies [6a2787b]
- Updated dependencies [889810e]
- Updated dependencies [0ed530f]
- Updated dependencies [0ed530f]
- Updated dependencies [10a851d]
- Updated dependencies [2171aab]
- Updated dependencies [1c4d5aa]
- Updated dependencies [aa1acd4]
- Updated dependencies [2171aab]
- Updated dependencies [889810e]
- Updated dependencies [0ed530f]
- Updated dependencies [bae6e6e]
- Updated dependencies [889810e]
- Updated dependencies [e4ad088]
- Updated dependencies [3b0fcdf]
- Updated dependencies [8d56445]
- Updated dependencies [0a44449]
- Updated dependencies [235ae19]
- Updated dependencies [a501dbd]
  - @moxxy/cli@0.43.0
  - @moxxy/sdk@0.43.0
  - @moxxy/chat-model@0.4.16
  - @moxxy/client-core@0.13.34
  - @moxxy/client-platform-web@0.1.73
  - @moxxy/desktop-host@0.14.25
  - @moxxy/desktop-ipc-contract@0.14.30
  - @moxxy/ipc-server-ws@0.1.72
  - @moxxy/plugin-channel-mobile@0.43.0
  - @moxxy/plugin-stt-whisper-codex@0.43.0
  - @moxxy/plugin-vault@0.43.0
  - @moxxy/runner@0.2.59
  - @moxxy/workflows-builder@0.1.56

## 0.42.1

### Patch Changes

- d8595a3: Updating to a release that needs the full app works on macOS. Moxxy crashed in the middle of it: the installer had grown past a gigabyte, and the part of the system that used to install it reads the whole download into memory. Moxxy now downloads the new app to disk, checks that it is signed by the same developer as the one running, and swaps the two as it closes, then opens the new one. The previous app is kept until the new one has started and is removed after that. When Moxxy cannot replace itself — a folder it cannot change, no room on the disk, a copy that is not signed — it says so before restarting and offers the download page.

  Apps installed before this release get there too, without anyone reinstalling by hand. Their own installer step is the one that crashes, and no release can change an app that is already installed. So a release now reaches them as an ordinary update: after the restart the new version sees that the installed app is too old to run its agent, shows the installer screen, and installs the full app by itself with a second restart. If that cannot be done, "Not now" goes back to the version that was installed.

## 0.42.0

### Minor Changes

- 8c4b847: A chat you are not reading now calls you back in two more cases: when it stops to ask for a decision, and when the chat on screen finishes while Moxxy is in the background. While Moxxy is in the background it also shows a system notification with the chat's name and the first line of the answer; clicking it opens that chat. The sound and the notification each have a switch in Settings → Preferences → Notifications.
- 2ca5a74: Files can be dropped onto the conversation and onto the Mini Chat, and any file can be pasted. A file that is too large, a folder or a file Moxxy cannot read is refused when it is added, by name and with the reason, instead of going missing when the message is sent. Holding ⌘ (Ctrl on Windows and Linux) shows each control's shortcut on it. The voice card rests as a small capsule and opens under the pointer or the keyboard. When a call stops, the card says why on two lines instead of one cut line, and shows the whole reason in a tooltip when it is longer. Starting a call is a phone and ending one is a phone laid down, everywhere. The terminal opens with the word Moxxy instead of the mark. Fixes a React warning raised by the browser pane on every render.
- a2e84ae: Focus mode now continues the desktop instead of looking like a second app: the Mini Chat uses the desktop composer (same card, send/stop button, mode and auto-approve chips read from the session), the same question card, mode cards and tooltips. A tool approval shows the whole call instead of a 28-character summary. Voice mode is a card above the composer, the terminal takes the app's palette and follows the theme, and a finished plan offers "Implement" and "Run as goal".
- f65b621: A run now reads like a conversation in a messenger. Your messages are bubbles on the right, the agent's answers are bubbles on the left, and tool calls, reasoning and sub-agents run between them as quiet lines you can open. The time of a message, and copy, read aloud and feedback for an answer, appear under it when you point at it. The composer is one compact card with a round add button and a round send button, which becomes Stop while the agent is working. The strip of mode and model tags above the field and the line of keyboard hints under it are gone; the composer now speaks up only when auto-approve is on or a goal is armed. Voice conversation moved from its own button into the add menu, next to attach, actions, goal, auto-approve and mode.
- 13cc6d1: The rest of the desktop app now matches the new conversation. Labels are in sentence case instead of small capitals; Settings, Extensions, Automations and Channels share one sidebar row and one state chip; table heads line up with their columns. Apps, Collaborate and Mobile keep the list of runs beside them, so the account menu and the way back are always there. The Approvals section in Automations only appears while a workflow is waiting for you. The Focus window and its Mini Chat use the same neutral palette and bubbles as the main window.
- c2e1814: A review pass over the new desktop look.

  - A voice conversation and focus mode are one click away again, as icons in the run's header beside the work panel button.
  - Tooltips are no longer cut off by the sidebar, the header or the edge of the window.
  - Settings sections have icons, and the captions between them no longer look like rows you can click.
  - Plan, goal and research modes are drawn like the rest of the conversation: the active mode is a chip in the composer that you can leave in one click, a plan or a finished goal is a card, a research run shows its rounds and names each agent by its question, and the mode menu says what each mode does.
  - A question that stops the run (a tool approval, a research plan to confirm) is a card above the composer with readable text and clear buttons.
  - Quotes, code blocks and tables in an answer have a copy button.

- 57b5ceb: The desktop app now opens on the conversation. The icon rail on the left is gone. The sidebar is a list of your runs, grouped by workspace, and each run shows an avatar, when it was last active and its latest message. Extensions, Settings, Collaborate, Automations, Apps, Channels, Mobile and Voice have moved into one menu at the bottom of the sidebar, and into the command palette, which now opens with ⌘K / Ctrl+K from any screen. Nothing was removed. The header above a run is lower and quieter: search, focus mode and rename sit behind one button, and the run's state appears only when it needs you.
- c7743fb: The desktop app starts its move to a messenger look, where the conversation is the main thing on screen. This first step changes the foundation only: neutral greys instead of the blue-green panel, the system text face instead of a monospaced one, and rounder corners, in both the light and the dark theme. Buttons and entrances also move on sharper curves, and nothing bounces. The orange accent stays. The layout is unchanged for now; the sidebar, header, message bubbles and composer follow in later steps. The mobile app keeps its current look.
- 7a48f3d: A chat that is not on screen now rings softly when it finishes its answer, so work left running in one chat calls you back from another; the sound can be switched off in Settings → Preferences → Sounds. Voice Mode no longer plays a waiting sound while Moxxy works, and its speaker button is gone from the voice card and from focus mode.
- 557070a: Typing a slash in the composer opens a menu of modes, skills, workflows and actions, in the main window and in the Mini Chat, so an automation can be run straight from the chat; `/plan <prompt>` and `/goal <objective>` typed in full work too. The Mini Chat header gets a voice conversation button. The mode and auto-approve notes above the field are a dot and a line of text instead of a capsule. The terminal opens with the Moxxy mark and no longer cuts off its last row.
- 81e6e0d: The work panel on the right (terminal, files, diff and browser) no longer leaves a strip of icons when it is closed. Closed, it is gone and the conversation has the full width. Open it with the new button in the run's header or with ⌘J / Ctrl+J; it comes back on the pane you used last. It still opens by itself when the agent starts using its browser or terminal.

### Patch Changes

- 95f5c0d: Checking a file staged for a prompt now opens it first and reads its size from the open file, so a file swapped between the check and the read cannot be measured as one file and read as another.
- e551f39: The Linux `.deb` installs on a minimal system: it now brings the sound library the app needs to start and `xz`, which unpacks the bundled Node. Both were assumed to be there, which holds on a desktop Ubuntu and not on a minimal install.
- 06f7a94: Providers are back where people look for them: they are the first section of Settings, and Settings opens on them. Extensions keeps MCP servers and Skills.

  The command palette (⌘K / Ctrl+K) finds options by their own name. Typing "provider", "gpt live", "gemini flash", "theme", "webhook" or the name of a channel or an app opens the view on the section that holds it, so nobody has to remember which view an option lives in. With nothing typed it lists the places, as before.

  First run is one form with no sidebar: the mark, a card that says which step this is out of how many, and one step at a time in the app's own look. A step that can be left for later offers a quiet "Skip for now".

- dc20c22: One click updates everything, with one restart and no questions. Update downloads the new app and restarts once; the app that comes back sets up its extensions, model connections and agent runtime before it starts, on one screen that shows each step and leaves by itself. The dialogs that asked about the OpenAI connections, extensions and Computer Use minutes after the start are gone: those packages install silently, the previous copy is kept, and a copy that had been changed by hand is mentioned once with where its backup is. The update banner appears only for a new app release; the runner and extensions follow the version the app was built with instead of the newest one on npm, so a package published before its desktop release no longer moves the app onto an untested runner or brings a second update. A step that fails stops the update with its reason and no restart, and the launch after a restart checks that the planned version is the one running. The installer built from this release accepts the next app update without a second full installer: it had been refusing updates made for its own runner.

  An update that needs the full installer goes through the same button and the same screen. Windows and Linux no longer download an installer in the background at launch and install it on quit behind a system notification. When the system refuses the installer (an unsigned macOS build), the screen offers the release page to download it instead of only "Try again".

  One backup of each app-managed package is kept instead of one per update: older copies are removed once the new one is in place, so the profile stops growing by a full copy of each connection with every release.

  The app no longer asks for workflow approvals every two seconds while the agent runtime is still starting; each of those asks failed and was written to the log.

- Updated dependencies [4e79a9d]
  - @moxxy/cli@0.42.1
  - @moxxy/sdk@0.42.1
  - @moxxy/plugin-channel-mobile@0.42.1
  - @moxxy/plugin-stt-whisper-codex@0.42.1
  - @moxxy/plugin-vault@0.42.1
  - @moxxy/chat-model@0.4.15
  - @moxxy/client-core@0.13.33
  - @moxxy/client-platform-web@0.1.72
  - @moxxy/desktop-host@0.14.24
  - @moxxy/desktop-ipc-contract@0.14.29
  - @moxxy/ipc-server-ws@0.1.71
  - @moxxy/runner@0.2.58
  - @moxxy/workflows-builder@0.1.55

## 0.41.1

### Patch Changes

- 5a5935c: The desktop release builds its update bundle again. The app's main imported the browser plugin's package root, which since the terminal browser profile also loads Playwright, so the whole of Playwright was built into the main and the update bundle was refused for importing packages it does not carry (`chromium-bidi` and others). The main now imports only the page host (`@moxxy/plugin-browser/host`), and every build checks the main's imports, so the next one fails its pull request instead of the release.
- ed9733b: The macOS installer is notarized again. Since it carries Python and Git for the agent, Apple refused it: the notary service also reads the programs inside the runtime archives, and 288 of them were unsigned. A signed release now signs the macOS Python and Git with the Developer ID before packing them, and checks every signature before the installer is built, so a missing one fails in a minute instead of after the upload to Apple. The bundled Python keeps loading packages installed later with `pip`.

## 0.41.0

### Minor Changes

- 294ee09: Desktop browser: you see the agent's own pointer glide to each element before it presses, with a ring where it pressed, and you can take the browser over at any time — press on the page, type into it, or use Take over in the Browser pane. While you have it the agent's actions are refused (it can still read the page) until you press Resume or send a new message; Stop also ends the running turn.
- f529046: Desktop browser: with a TypeSafe key and Jev on, `browser_run` carries out a run of steps named in words — each element found from what worked on the site before, by its name, or by Jev, each `expect` checked by Jev — and stops at the first step that does not work, saying why. Jev's engine (client, element grounding, per-app memory) moves from Computer Use into the new `@moxxy/jev` package that both share, and Settings → Jev now covers the Browser too. A press waits for a document still loading and follows an element that moves before the pointer reaches it, so a click right after opening a page no longer lands where the element was before the page's styles applied.
- 313152d: Desktop browser: work on what the accessibility tree cannot name. `browser_capture` without a uid returns a named viewport picture in CSS pixels, and the new `browser_point` clicks, drags, scrolls, presses keys and types at places in it — refused when the page navigated, scrolled or changed at that place since the picture, and answering with a fresh one. The new `browser_upload` gives a page's file field local files (asking every time), including the hidden input behind an "Add attachment" button.
- 15a2c80: Moxxy Browser acts the way a person does and says what happened. A click brings the agent's tab to the front, scrolls to the element, refuses a disabled one or one something covers (naming what is in the way), moves the pointer there, checks the page felt the press, and waits for the page to settle; the result reports a navigation, a dialog or a tab the page opened. Typing replaces what a field held instead of appending, and `submit: true` presses Enter afterwards; Enter now submits forms. An `alert()` no longer takes the tab down — it is accepted and quoted — and a `confirm` or `prompt` waits for the new `browser_dialog`. New desktop tools pick from a native list (`browser_select`), scroll, hover and wait for text. Frames are read into the snapshot and can be acted on, from the same site and from others, and `target=_blank` links open as tabs in the pane rather than as a separate window. A footer link to a cookie policy, or a form with a password field among others, no longer stops the agent as if the page were asking the user for something. The terminal UI's headless browser keeps its tools as they were.
- 8906c4a: Desktop browser: allow a site once instead of approving every action. The new `browser_allow_site` asks for a site for the rest of the conversation; clicks, typing, keys, navigation and the other acting tools no longer prompt per call, and the desktop refuses any of them that would land on a site the conversation has not allowed. Approvals live in the session log, so every client sees the same sites; dialogs and `browser_session` still ask every time, and the terminal UI is unchanged.
- e1341f9: Chat with a channel bot from the desktop: a new "Channels" section in the Runs sidebar opens Channels → <bot> as an ordinary chat attached live to the bot's own runner — write from the channel or from the app into one conversation (replies to app messages are also posted to the channel, falling back to the paired owner's DM). While the bot is down the chat shows its saved history and waits for it; the desktop never starts, stops or wipes a bot's runner (`/new` clears the conversation over the runner protocol). Setup, run mode and model moved behind the page's Setup button. Dedicated channel runners (Discord, Telegram, Slack, …) now resume one sticky session across restarts instead of starting a fresh one each time, and channel bot sessions no longer appear in the workspace tree, where opening one started a second writer on the bot's log.
- 711ac74: Computer Use: a remembered step returns the moment the window shows what it showed last time (macOS), and a key pressed for an expected result is remembered too. Five remembered steps in one `computer_run` take about 2.5 s instead of 5.9 s, with no request to Jev.
- c68bc61: Computer Use: the model goes from the access request straight to `computer_run` (two fewer tool rounds), an app can be named the way it was asked for, and a lesson is used even when the model words the target differently: Jev confirms all such guesses in one request per run.
- 789cd60: Computer Use: shipped lessons for Finder and Safari. A click in Finder's sidebar now opens the place, Safari's toolbar stays reachable on long pages, long pages are fitted to Jev's input limit instead of failing, toolbar buttons known only by a description are remembered, and a typing step is remembered once a later step of the run was verified.
- f9b6fae: Computer Use: new `computer_run` tool carries out a plan of steps in one call. Jev (TypeSafe) finds each control and checks each result; needs the `TYPESAFE_API_KEY` secret. On macOS an action with its fresh state now takes about 2 s instead of 5–7 s.
- 66633a8: Computer Use works on Linux in X11 sessions. A native helper reads apps through the accessibility bus (AT-SPI) and operates them with the same 12 tools as on macOS and Windows: controls are pressed and text is entered in the background, everything else goes through real input with the pointer given back, Escape stops the turn, and the desktop chat shows a live view of the window. In a Wayland session `computer_status` says that Computer Use is not ready and why. The Linux desktop installer ships the helper.
- 1060794: Computer Use on macOS now has a live picture-in-picture view in the desktop chat. While the agent works in an app, a small view above the composer shows that window at about two frames a second, with the agent's cursor drawn on top. The picture is for the person only: it travels over the surface channel, is never sent to the model, and is never written to the session log. The helper captures only while someone is watching and stops when the turn ends or the user presses Stop. The view can be hidden for one conversation or for all of them, and brought back from the control strip.
- 8483361: Computer Use on macOS now runs on the native helper. The old macOS tools (`computer_type`, `computer_key`, `computer_open`, `computer_clipboard`, `computer_applescript` and the coordinate-only `computer_click` / `computer_screenshot`) are removed; macOS offers the shared tool set instead: `computer_request_access`, `computer_get_app_state`, element and point actions, `computer_batch`, `computer_zoom`, and `computer_status`, which reports missing system permissions and can open the right settings pane. A Mac without a matching helper offers `computer_status` only, with the reason. The model gets short working rules with every request that carries these tools, and notes for an app (browsers, Finder, office suites, video editors, design tools) the first time it looks at that app in a turn. The desktop app ships the universal helper: packaging on macOS builds it, verifies it, and its manifest stays valid after the app is signed.
- dd35216: Computer Use: `computer_run` remembers what worked in each app (on this computer), so a repeated step needs no request to Jev. Without a TypeSafe key the tool is not offered and Computer Use works as before.
- a070317: Computer Use: lessons for `computer_run` now ship with moxxy and are read before the computer's own and before Jev. On macOS a click on a list row selects it through accessibility (also rows scrolled out of view), and an action with its fresh state takes about 1 s.
- 73a8f95: The live Computer Use view in the desktop chat is now real video on macOS. The helper encodes the app window as H.264 with the system encoder and the desktop decodes it with WebCodecs, so the view uses about thirty times less data than the JPEG frames it replaces and less CPU in the helper. A viewer that cannot decode video still gets JPEG frames, and so does everyone on Windows. When a viewer joins late or falls behind, it shows nothing new until the next key frame, which it asks for itself.
- a846016: Computer Use on Windows x64 now uses the same tools as macOS. The earlier Windows-only tools (`computer_observe`, `computer_windows`, `computer_open`, `computer_action`, …) are removed: the model asks for access to an app with `computer_request_access`, reads it with `computer_get_app_state` (elements with an index plus a picture of the window) and acts by index or by a point of that picture. The Windows helper speaks protocol 5, shows the agent's own cursor over the target window, puts the user's pointer back after a click, hides apps that were not granted in full-screen pictures, and feeds the live picture-in-picture view in the desktop chat. An installed Computer Use extension from an earlier version is offered an update at startup of the Windows desktop app.
- c329313: Allow selecting custom model IDs with an explicit or 200,000-token context window.
- 92f7991: The desktop installer now carries Git, so the agent can clone and commit on a computer that has none — a clean Windows, or a Mac where `git` only offers to install the developer tools. It is unpacked to `~/.moxxy/runtimes/git` on first launch, with no download. A Git you installed yourself keeps being the one Moxxy uses.
- c8acded: The desktop installer now carries Python and Node, so the agent can run the scripts it writes on a computer that has neither. Python comes with pip and the packages common tasks need (requests, numpy, pandas, matplotlib, openpyxl, python-docx, pypdf, pillow, beautifulsoup4, lxml, pyyaml); Node comes with npm and npx. Both are unpacked to `~/.moxxy/runtimes` on first launch, with no download, and the bundled Python is the one `python`, `python3` and `pip` mean inside Moxxy on Windows and macOS alike. The step that used to download Node during setup no longer appears.
- f19452f: The desktop installer now carries offline voice: Piper and all its voices are installed with the app and work on the first launch, with no download. The Gemini voice is installed with the app too. On a computer without Node, the component moxxy needs is downloaded and installed by itself instead of asking the user to install it.
- e1341f9: Give the Discord bot its own model. Pick it in Channels → Discord → Model in the desktop, or with `/model` in the chat (`/model <name>`, `/model default`). The choice is channel-scoped, so it never changes the model the app or TUI use, and it applies from the next message without restarting the bot. A saved model whose provider isn't connected falls back to the default with a notice.
- e1341f9: Choose how the Discord bot runs from Channels → Discord → Run mode: Manual (Start/Stop in the panel), With the app (starts when the desktop opens), or Always (a launchd/systemd background service that stays online with the app closed). Switching away from Always stops and removes the service, so nothing keeps running or restarts at login; the panel never starts a second copy of a bot the service already runs. Adds `discord` to `moxxy service` and `moxxy service status <name> --json`.
- 40b40f4: Add Google Gemini Flash-Lite speech synthesis with configurable cloud voices, interruption-aware sentence playback, and speech cleanup for links and file paths. Settings → Voice now holds everything voice in one place: the Voice Mode engine (Local / GPT-Live) and, for the Local engine, the spoken voice (Gemini Flash-Lite or Local Piper).
- 194abc6: Desktop Voice Mode can now talk through GPT-Live over the existing ChatGPT login (Settings → Voice). GPT-Live holds the conversation itself with the chat as context; when the user explicitly asks for a task, the user's own transcribed words run as an ordinary agent turn and GPT-Live reads back that turn's real result. Conversation it answers itself is recorded into the chat through the new runner method `session.recordExchange` (runner protocol v20). While a task runs, GPT-Live hears the agent's progress and answers status questions itself; the agent works on one task at a time, so a task asked for by voice while it is busy is not started (voice never feeds the chat queue). Nothing is sent to GPT-Live while it is speaking, so its answers are no longer cut off mid-sentence. Voice conversation spoken while the agent works is appended after that turn ends as one collapsed "Voice conversation" block (new `TriggerOrigin` kind `voice` in the SDK), so it never enters the running task's context. In both voice engines the Voice Mode rail now shows "Agent thinking · m:ss" or "Agent writing a reply" while the agent works between tool calls, instead of "No tools running".
- 5ca8fbe: Fast mode: `context.fast` (and the desktop's model panel) asks OpenAI for its priority tier on models that offer it (`supportsFast`). The conversation's reasoning effort and fast mode live in the session, reported in `SessionInfo` and switched with `session.setFast` (runner protocol v24), so every client shows the same values; reasoning that is on without a set effort shows as **Default**, not Off. Effort and fast switches made in quick succession reach the runner in order, the last one winning. The desktop sets both under the model list in **Model & usage** instead of in Settings → Providers.
- b6cc796: Telegram works like the Discord bot: it keeps a model of its own (`/model` buttons, or Channels → Telegram → Setup in the desktop) that no longer changes the desktop's or TUI's model, `/auto-approve` is the same switch as Auto-approve in the desktop's chat with the bot, a message written in the app shows in Telegram with its reply, `telegram_send_message` sends files you ask for (up to 50 MB), a voice message is answered with a voice message, and the bot can run in the background from Channels → Telegram → Run mode. Telegram bots cannot take or place calls, so `/call` points to voice messages.

### Patch Changes

- 1bde2f6: The agent checks live facts — prices, timetables, availability, news — before stating them, and says so plainly when it has not. Redoing earlier work keeps every choice you already settled (dates, one-way or return), and the record of an older turn now keeps your own words, so such a choice survives once the turn is summarized. Moxxy speaks of herself in one form in Polish ("sprawdziłam") in both the chat and Voice Mode, instead of switching between "sprawdziłam" and "sprawdziłem". The chat no longer shows "Context compacted" after nearly every reply: the routine record of a finished turn only moves the context meter, and a compaction the context forced is still announced. `Sleep` no longer invites waiting on an app or page the agent acted on, or retrying a lasting condition such as a Wayland session.

  `@moxxy/sdk` adds `AGENT_CONDUCT`, `SELF_REFERENCE_NOTE`, `withAgentConduct`, and an optional `routine` flag on `CompactionEvent`.

- ac81f33: The agent now waits on events instead of sleeping on a clock. `Bash` takes `background: true` to start a long command (a dev server, a watcher, a slow build) as a job and return its id at once; the new `Wait` tool wakes the instant that job finishes or prints output matching `until`, and `StopJob` ends it. Closing a conversation stops its jobs. A collaborative run's coordinator now resumes the moment an agent finishes or its process exits instead of on a 500 ms poll. `Sleep` accepts `ms: 0` next to `seconds` (models sent it and every such first sleep failed). The SDK exports `waitFor` / `wakeAfter` for event-driven waits with a deadline. `moxxy -p` now closes its session on Ctrl+C / SIGTERM before exiting, so neither background jobs nor a running foreground command are left behind as orphans.
- f354785: Updating the desktop app from its banner works again. The published update bundle left three packages (`zod`, `openai`, `electron-updater`) to the installed app's `node_modules`, which an update has none of, so every updated app failed to start ("Cannot find package 'zod'") and fell back to the installed version — and the banner then offered the same update again, forever. The app's main now carries those packages, building an update bundle fails if its main imports a package it does not carry, and a version that already failed to start on a machine is no longer offered there.
- 1fd6b7a: The desktop's chat with a Telegram or Discord bot now shows and runs the bot's own model — also right after `/model` in the messenger — and a model picked in that chat's header becomes the bot's model. Telegram's `/model` shows the providers first, then the chosen provider's models, with the current one in green and a way back.
- 41cba8e: The agent's browser crops a capture to everything an element draws — padding and border too, and content that overflows an element with no size of its own (Canva's canvas in a narrow pane) — instead of a 0×0 picture; an element that draws nothing is an error that says so. A capture asked for a uid the page does not have says to leave the uid out for the whole viewport. A press no longer refuses a button as covered by what sat at its place before the page scrolled to it — the terminal's browser read the point as if the page had not scrolled, so a Google Form's "Prześlij" below the fold was "covered" by the textarea above it every time — nor when the page moved under it while it checked — a form field that grew as it was typed into pushed the button down, and the second look read the old place.
- 9ac8c77: The agent's browser no longer stops at a page that only mentions a CAPTCHA — Coolify's list of services includes one called "Cap Captcha", and the agent asked you to clear a CAPTCHA that was not there. A CAPTCHA now counts only as its widget. A run of steps also finds cards a page answers clicks on without calling them buttons, such as the service cards in Coolify's catalogue, by the text they show.
- 4aba000: The Browser pane can fill the window: ⇧⌘F or the ⤢ button puts the workbench in full view, with the chat floating over it as a composer. Dragging the seam gives the pane as much room as the chat can spare, the chat no longer gets squeezed to a sliver on a smaller window, and the address bar names the site at rest.
- 41cba8e: When the agent hands the desktop's browser to you — to sign in, enter a code or choose on a cookie banner — it waits the ten minutes the pane gives you. The call to the pane was cut at two and a half minutes like any other, so the agent read "browser bridge call timed out" while you were still signing in.
- fe2eb5a: A page that is still loading is no longer read as work in progress. Chromium marks the whole document busy until it loads, and some pages never finish (n8n's sign-in page), so the agent was told to wait on the page itself and went on working instead of reporting.
- efddcb4: Desktop browser, found by running the packaged app in its narrow Browser pane: a press goes to the middle of an element's largest line box, so a link that wraps onto two lines is pressed on its text, not between the lines. `browser_snapshot` with `full: true` always sends the whole tree, never "unchanged". A row the snapshot collapses past its depth cap keeps the text it holds, so prices deep in a product list reach the agent.
- 41cba8e: A link or button that opens a new tab now opens one in the desktop's browser. The pane's views never actually allowed pages to open windows — the attribute was dropped on the way to the page — so Electron refused every new tab before the app could turn it into one: in Canva, choosing a design to create left you where you were instead of opening the editor beside it.
- 97c44bd: A click in the desktop's browser is no longer reported as "the tab is not on screen" when the press merely landed late. With the window behind another one, Chromium holds input for the next frame, so a press can take seconds to arrive; the check now waits from the moment the press was sent instead of from when it was armed.
- f44cf63: The browser costs far fewer tokens on large pages. A page read has a size limit and says what it left out; a list that empties reports one line instead of every row that went; `browser_find` looks words up on the page and returns only the matching rows (a matching label brings its field); a run of steps ends with a short read; and once a tab is read whole again, its earlier reads are sent as a one-line marker that `recall` can expand (a new `supersede` contract in `@moxxy/sdk` any tool result can use). `web_fetch` can wait for a service that was just deployed to come up (`untilUpMs`) instead of reporting it broken while it starts.
- b819adc: Desktop browser: with Jev on, `browser_run` is now the default way to act on a page, even for one click, and it no longer reads the page first when the agent already knows what is on it. An `expect` is checked against what the action reported and against what appeared and went away on the page, so an alert, a banner closing or a new tab now counts as seen. A step delivered whose `expect` Jev could not confirm is reported as unverified rather than failed, so the agent checks the page instead of doing the step again. Fields a step's kind does not use are dropped before the run. The browser skill now tells the agent to finish the task itself and to compare every item in a list before answering. The browser trial harness logs every press and key a page gets, so a take-over during a run can be traced to its cause.
- b46c70a: A run of browser steps types into the field you meant on forms whose labels are not tied to their fields, such as Coolify's service settings, where it had typed a domain into Description instead of Domains. A typed step is now checked on the field itself, only steps whose effect was seen are remembered for next time, and a button with no name is no longer picked blindly.
- a3cb59b: When the tab the agent names closed between turns, an address it opens goes to a new tab instead of replacing the page that is open, and a page read goes to the one open tab and says so — instead of failing and costing the agent another call. Clicks and typing still refuse there.
- 6cdb56e: Collaborative mode can start on Windows: its coordinator, hub and peer sockets are named pipes there instead of `.sock` paths, which Windows cannot listen on. The desktop no longer says "Reconnecting" while it is starting for the first time — it says it is starting the agent runtime and that this can take a few minutes after an install or update.
- ca9a67f: Approving a `computer_run` call on an app that is not granted yet now grants that app for the conversation at its default level, so a task no longer spends a model round on `computer_request_access`. Approvals record whether the call was decided now (`decidedNow`); a standing "always allow" rule grants no new app.
- 269c8de: Computer Use on macOS: shortcuts with modifiers (shift+a, command+z) now work in Blender and other apps that follow the modifier keys themselves, and the agent gets notes for Blender (commands by name through F3, shortcuts instead of small menus).
- 2079504: Computer Use: Finder works from the bare desktop (keys reach it and the window an action opens is the returned state), and a remembered step that makes one more of something (a new tab) is no longer skipped because the window already looks like its result.
- 16154e9: Computer Use on macOS: a file in an open or save panel can be clicked, and apps that draw their own window (Blender) get clicks, shortcuts and typed text in the right place.
- 6b1c7c9: Computer Use on macOS: when an open or save panel shows, the agent is told to choose the file by its path (Go to folder) and then confirm, instead of searching in the panel.
- 0dd7273: Computer Use reaches an app whose window is full screen on another Space: when the accessibility request does not bring it forward, the workspace switches to it, so the window can be captured and Command shortcuts arrive. The browser notes now say to work in the user's own browser when they name it or the task needs its tabs, accounts or downloads. The live view runs as video at 30 pictures a second (single JPEG pictures stay at 2).
- 6e75d53: Computer Use on macOS: the wait after a key press or typed text is shorter (the helper hears the app's reaction from before the action), and the first look at a browser that already shows its page no longer waits a second.
- 808bbfd: Computer Use status reaches every attached client as it changes, and the user can take over. The runner pushes a `computer.changed` notification (protocol 23) instead of being polled, the desktop forwards it to the chat, and the control strip names the app and window under control, shows the state as text with an icon, and offers Stop, Take over and Resume from the keyboard. Take over pauses the agent, lets go of any held key or button and hides the agent cursor until the user resumes. SDK: `ComputerControlService.subscribe` and the `takeover` control command.
- 6319474: The live view of Computer Use shows the app again on a still screen: it stayed black because the first video frame arrived before its canvas existed. The live view and the control strip now use the app's own colours and type, with a lightly rounded frame and controls that appear on hover. The agent's cursor, on screen and in the live view, is a soft-cornered arrowhead.
- ed74b61: Computer Use on macOS: the first look at Safari waits for the page instead of returning only the toolbar, and typing into a field of a page works while Safari stays in the background. `computer_run` tries another way when a target is blocked.
- 51399e9: The Computer Use live view no longer encodes a window in which nothing changed: on a still window the helper sends no video and uses about a third of the processor time it did.
- 9cb28d6: Pick up patched electron 43.7.7, undici, ip-address 10.7.1, brace-expansion, axios 1.20.0 and image-size 2.0.4 (with the metro patch that hands it a buffer). The dependency audit now keeps a reviewed list of advisories that have no upstream fix yet; it holds one entry, node-forge GHSA-86w9-cpqp-85rv, reached only through the Expo CLI's local iOS signing helper, and fails again as soon as a fix is published or the package appears anywhere else.
- bd8473c: Moxxy now requires Node.js 22.19 or newer; Node 24 LTS is the recommended and default version. Node 20 reached end of life in April 2026, and the updated `openai`, `undici`, `officeparser` and `vitest` no longer support it.

  Dependencies are updated in one batch: `@modelcontextprotocol/sdk` 1.31 (fixes a high-severity advisory), `openai` 7, `undici` 8, `officeparser` 8, `vitest` 5 with `@vitest/coverage-v8` 5, plus the non-major group (Anthropic SDK, turbo, typescript-eslint, Expo patch releases and others). Document text extraction drops an option officeparser 8 removed; behavior is unchanged.

  Stopping `moxxy mobile` on macOS and Linux now ends the Expo server too, not only the npm process that started it; before, Expo could keep running in the background and hold port 8081.

- aaee26d: Offer the Claude Pro/Max sign-in (`claude-code`) in the desktop. The desktop now ships the provider with its bundled extensions and lists it in onboarding and Settings → Providers, as the CLI's `moxxy init` already did. Packaging now fails if the provider is missing.
- e91d17f: Clicking a link to a local file in the chat opens it instead of crashing: media, images and documents open in their default app, anything that could run (scripts, apps, unknown types) and folders are shown in Finder (new host command `files.open`). The app also never hands its own pages to the default browser, which is what opened a broken copy of the app for an emptied link.
- 30ed44d: Three faults a fresh install showed. On Windows the agent's browser tools now drive the app's own Browser pane: the bridge to it listened on a file path, which Windows cannot do, so the tools fell back to Playwright and failed with "Playwright is not installed". On macOS and Linux the Computer Use helper starts again: packing the plugin into the installer dropped its permission to run ("Computer Use helper cannot start"). And the Browser pane now opens for every browser tool, so a tab the agent asks for no longer times out while the pane is closed.
- 7aac13a: Installing a new desktop over an earlier one now moves the plugins in `~/.moxxy/plugins` to the versions the installer carries, on its first launch. A package whose content changed is replaced even when its version number did not, and a package the installer adds is copied in. Plugins updated from npm to a newer version, plugins you added yourself, and the connections the installer updates with a backup are kept. The replaced copies are kept in `~/.moxxy/plugins-backup`, latest only.
- 40b41fe: The sidebar no longer slides sideways and cuts off "RUNS" when a row is scrolled into view: a tooltip bubble takes no room until it shows, and the column clips instead of scrolling. A brand-new session keeps the composer and its empty state while its runner starts, instead of swapping the whole chat for a loader and back — the flash on every New session.
- 735de4d: The desktop app no longer gets stuck on "Waiting for workspace information…" at startup. While the first runner was still starting, the host reported no active workspace and the app dropped the one its saved workspace list had already chosen — so whether it opened depended on which answer arrived last, and a slow runner start meant a restart. The host now answers with the saved active session until its runner is up, and the app never clears a known workspace on an empty answer.
- c1351ca: The Discord bot's agent now drives the desktop's browser instead of an unseen one of its own (a bot started from the app inherits the browser bridge like every workspace runner), and Channels → Discord shows the same Terminal / Files / Diff / Browser workbench as a workspace chat, opening the browser when the bot's agent uses it. On Discord the agent knows you cannot see its browser or terminal: it asks in the chat when a page wants your choice (such as a cookie banner) instead of waiting for a click you cannot make.
- f9fa366: A Discord voice call no longer goes deaf when its voice connection gets stuck reconnecting: the bot rejoins the channel after 15 s, and if that does not help it ends the call and tells you in DMs so you can `/call` again. Connection changes are logged.
- 32c1243: Discord voice calls tell you what the agent is doing while it works: the agent says in a short sentence what it is about to check, the bot names a step the agent starts silently ("Przeglądam pliki.", "Sprawdzam, czy wszystko działa."), and says it is still working during a long step. The voice feedback scheduler and the step categories moved to `@moxxy/chat-model` so the desktop's Voice Mode and the bot share them.
- 8d300a1: Discord voice calls no longer go quiet for the rest of a turn after you (or noise on your microphone) talk over the bot: it skips only the rest of what it was saying, then still says the next step and the agent's result. A sentence the text-to-speech service could not voice is now logged with the reason instead of being skipped silently.
- f9fa366: Discord voice calls voice each sentence in its language, like the desktop's Voice Mode: with the local Piper voice a Polish question is answered in the Polish voice instead of the English one.
- f09441a: Discord voice calls start talking as soon as the agent has written its first sentence instead of after the whole reply, voicing the next sentences while one plays; talking over a reply drops the rest of it. The sentence splitter moved to `@moxxy/chat-model` so the desktop's Voice Mode and the bot share it.
- da7f83a: A message you write in the desktop's chat with the Discord bot now shows in Discord too ("typed in moxxy: …") above its reply, and during a voice call the bot says that reply aloud. Channels share this through `TurnCoordinator.mirrorPrompt`, which skips machine prompts (schedules, webhooks, voice transcripts).
- 8e72604: `/new` from another client of a conversation — such as the Discord bot — now clears the desktop's chat too, instead of leaving the old conversation on screen. `RemoteSession.onReset` tells a client when the runner started a new conversation.
- 4aba000: The floating composer in full view can be tucked into a small moxxy button and opened again, and it keeps your draft and voice call meanwhile. Its + menu no longer gets cut off at the top, and Voice Mode in the narrow composer no longer paints its status over the Try again button.
- 950dbec: The browser in the terminal acts like the desktop's. `moxxy` outside the desktop now drives its headless browser through the same browser host as the desktop's pane, so `browser_type` replaces a field instead of appending, a press on a covered or disabled element is refused with the reason, a click reports the navigation, dialog or new tab it set off, and `browser_select`, `browser_scroll`, `browser_hover`, `browser_wait`, `browser_dialog`, `browser_point`, `browser_upload` and (with Jev) `browser_run` work there too. `browser_capture` and `browser_await_human`, which failed headless, now answer — the hand-off saying plainly that nobody can take over a browser with no window. Acting asks once per site (`browser_allow_site`) instead of before every click, as on the desktop.
- 7625088: Settings has a Jev section: paste the TypeSafe key, change it later, and switch Jev on or off without removing the key. The switch is a vault entry (`JEV_DISABLED`), so the desktop, the terminal and channel bots all read the same one, and with it off Computer Use works one action at a time as it does without a key. A run of steps also no longer clicks a control again when the click changed only the picture of the window: on a web page whose menu never reaches the accessibility tree, the second click closed the menu the first one opened, in a loop. The step now stops with the menu open and tells the model to continue by the screenshot.
- e825fa1: A conversation no longer gets stuck on `No tool call found for function call output` after a long-running tool finishes late. When a tool call was answered only after later turns had begun, the `segments` compactor could summarize the call while leaving its result behind, and every following request was rejected by the provider. The compactor now stops its window before such a call, and the projection drops a result whose call was summarized away (and answers a visible call whose result was), so sessions already in that state recover on their next message.
- 9dc64f5: A runner socket path too long for the system to bind — a deep `MOXXY_HOME`, a long user name, a long `MOXXY_RUNNER_SOCKET` — no longer gets cut short silently, which made every desktop session after the first fail with "moxxy serve exited before binding" and could connect one session to another's runner: it moves to a short name in the user's private runtime or temp folder, or the runner refuses with the reason. On a fresh home, "New session" in the Moxxy workspace works instead of failing with "unknown desk: moxxy", as do renaming it, bringing it to front and moving a session into it.
- 7130f0c: One click on "Update" now brings everything up to date and restarts Moxxy: the app, the runner and the installed extensions. Extensions used to stay on the version first installed, so fixes in them — such as the terminal no longer waiting out its timeout — never reached existing installs, and the update banner asked for a second click to relaunch. Each part is installed and checked next to the one in use and only then swapped in, keeping the previous copy; if anything fails nothing changes, Moxxy keeps working as before and the banner offers another try. Workspaces, sessions, keys and settings are never touched. After an update the app no longer offers to replace a newer OpenAI connection with the older one it shipped with.
- e0732de: The browser agent acts on what a page says about its own task — an error, a required field, a change not applied yet — while a page still cannot add to or change the task; and a run that cannot find a control says the closest ones may be it under another name.
- 5a18a15: Reasoning effort has a new level, `xhigh`, in `context.reasoning.effort`, in the desktop's provider settings and in the SDK's `ReasoningEffort` type. Anthropic models receive it as `high`. `context.reasoning` from the config is now applied when a session starts; before, it only took effect after the config was edited while Moxxy was running, so one-shot runs always used the provider's default effort.
- 97c44bd: The agent no longer reports on work that has not finished. A browser read lists what the page itself marks as still working (`aria-busy`, a progress bar with no amount) and an action says when the page was still changing as it returned; any tool result can say so through the new `Progress` contract in `@moxxy/sdk`. The default mode then asks the agent once, at the end of its turn, to wait and look again before it reports. Turn-end checkpoints can declare `applies` to be skipped without a trace on turns they do not concern.
- 97c44bd: A `browser_run` report quotes what a step typed whole (up to 200 characters, a longer text marked as cut with its length) instead of silently cutting it at 60 — an address cut before its port read as the port not taken, and the agent typed it again and again. A field that does not hold what was typed is quoted the same way.
- a7dcaf9: The desktop installer builds again: its bundled extensions now carry `@moxxy/chat-model`, which the Telegram and Discord bots need to pick a voice for the reply's language.
- 8a10b7d: Auto-approve belongs to the conversation: switching it from Discord (`/auto-approve`) shows in the desktop's chat with the bot, and switching it in the desktop applies to the bot's own turns. The switch is recorded in the session log (runner protocol v21 adds `session.setAutoApprove`; `SessionInfo.autoApprove` reports it). A new conversation starts with it off.
- a34b1d7: `@skill-name` in a chat prompt calls that skill for the request, on every surface (desktop, terminal UI, channel bots, mobile): the skill rides on the prompt as an attachment, so every client and every replay sees it, and a prompt a trigger wrote calls nothing. Skills gain `aliases:` (other names to mention them by; `_` reads as `-`) and `disallowed-tools:` (tools withheld from a request that mentions the skill, and from the sub-agents it starts). `@computer_use` calls Computer Use and keeps Moxxy's in-window Browser out of that request; the browser skill no longer tells the agent to use the in-window Browser when the user names another browser such as Arc. The SDK exports `mentionedSkills`, `skillAttachment`, `withoutTools` and `toolPatternMatches`. In the desktop, typing `@` in the composer opens a menu of the tools a prompt can call (Computer Use and Moxxy Browser first, labelled by the skills' new `label:` field), narrowed as you type; arrows, Enter/Tab and Escape drive it (Escape closes it for that @ word only), and `@moxxy_browser` keeps Computer Use out of its request. The SDK also exports `mentionQueryAt`, `mentionOptions` and `insertMention`, `SessionInfo.skills` carries each skill's description, label and aliases, and `@moxxy/client-core` has `useMentionPicker` for any composer.
- 8782265: The desktop app no longer waits on the "Install the bundled … connection update?" question before it starts a conversation. The question used to be asked before the first runner, in a dialog that could sit hidden behind the window, so the app stayed on "Waiting for workspace information…" until someone found and answered it. Now the app starts right away on the installed extension, the question appears attached to the main window, and an approved update installs and reconnects the open conversations. The Computer Use update on Windows works the same way.
- bf368a0: The desktop shows Stop while another client of a conversation runs a turn — such as the Discord bot's agent working on a Discord request in Channels → Discord — and stopping it there stops the bot's turn. A runner now lists every running turn in `SessionInfo.runningTurns`, including turns a channel bot runs inside it, and `abort` reaches them (runner protocol v22). Browser tabs in the workbench stay open when you collapse the workbench or switch to another pane, until you close them.
- ca3dffa: The desktop's Terminal pane no longer stays on "Terminal unavailable: not connected to a runner" when it is shown while a new conversation's runner is still starting. It tried to open the terminal once and kept that first failure; it now opens it as soon as the runner is connected, and opens it again after the runner restarts.
- 1573804: The token count at the top says how much of it was read back from the cache (`2.4M · 94% cache`), and its hover splits cached from new tokens, so a total that grows with every call no longer reads as all new tokens.
- fe2eb5a: A tool can name the modes it is for (`modes` on `defineTool`); other modes do not offer it to the model. Goal mode's goal*complete/goal_abandon and the collaboration's collab*\* tools are now offered only there — in a plain browser task the model took goal_abandon and gave the task up. New `toolsForMode` in the SDK. The browser skill says plainly that allowing a site is a step the agent takes, never a reason to stop.
- f6b1e6e: Keep the chat rendering when session history carries a trigger kind this build does not know (e.g. written by a newer version): it now shows a neutral "<Kind> trigger" marker instead of crashing the whole window.
- 8d6a7ca: A button with no name is read with what its markup says (`button (no name; markup: @click="modalOpen=false")`), so the agent no longer takes a close button for the action beside it. The browser skill says a change the page reports as not applied yet is not done: the agent uses the control that does it under another name (a restart that reloads the settings) when it touches only what the task set up, and asks first otherwise.
- 7e92362: On Windows the agent's shell commands work again: Bash runs in Git Bash, or in Windows PowerShell where Git is not installed, instead of failing with `spawn /bin/sh ENOENT`. Long commands can now run in the background there, and the agent continues the moment one finishes (Wait) instead of pausing for a fixed time. Stopping a background job ends every process it started, so a stopped dev server no longer keeps running.
- 604fe0a: Five faults the test suite found the first time it ran on Windows: a one-level isolation path rule (`dir/*`) also matched files in subfolders, `Glob` found nothing for a pattern with a folder in it (`src/**/*.ts`), the desktop showed an empty diff for a new file, `moxxy mobile` could neither start nor stop Expo, and a component update failed for anyone with a linked plugin. The whole suite now runs on Windows in CI.
- Updated dependencies [1bde2f6]
- Updated dependencies [ac81f33]
- Updated dependencies [2f408fa]
- Updated dependencies [df14c3b]
- Updated dependencies [1fd6b7a]
- Updated dependencies [294ee09]
- Updated dependencies [41cba8e]
- Updated dependencies [9ac8c77]
- Updated dependencies [41cba8e]
- Updated dependencies [f529046]
- Updated dependencies [fe2eb5a]
- Updated dependencies [efddcb4]
- Updated dependencies [313152d]
- Updated dependencies [97c44bd]
- Updated dependencies [f44cf63]
- Updated dependencies [15a2c80]
- Updated dependencies [b819adc]
- Updated dependencies [b46c70a]
- Updated dependencies [8906c4a]
- Updated dependencies [e17a9f7]
- Updated dependencies [e1341f9]
- Updated dependencies [b45cf4b]
- Updated dependencies [af1fc35]
- Updated dependencies [b7a38f7]
- Updated dependencies [99d4424]
- Updated dependencies [aaee26d]
- Updated dependencies [a3cb59b]
- Updated dependencies [f4b8c5f]
- Updated dependencies [6cdb56e]
- Updated dependencies [352ce3a]
- Updated dependencies [54d629a]
- Updated dependencies [5ca8fbe]
- Updated dependencies [03d14ba]
- Updated dependencies [569750e]
- Updated dependencies [cd2950d]
- Updated dependencies [ca9a67f]
- Updated dependencies [a34b1d7]
- Updated dependencies [a34b1d7]
- Updated dependencies [5ca8fbe]
- Updated dependencies [f94511e]
- Updated dependencies [467542f]
- Updated dependencies [711ac74]
- Updated dependencies [f23b22a]
- Updated dependencies [c58ac4a]
- Updated dependencies [d9cd948]
- Updated dependencies [269c8de]
- Updated dependencies [c58ac4a]
- Updated dependencies [d916969]
- Updated dependencies [2079504]
- Updated dependencies [c68bc61]
- Updated dependencies [16154e9]
- Updated dependencies [6b1c7c9]
- Updated dependencies [789cd60]
- Updated dependencies [40d310e]
- Updated dependencies [0dd7273]
- Updated dependencies [504cae7]
- Updated dependencies [f9b6fae]
- Updated dependencies [d421a44]
- Updated dependencies [66633a8]
- Updated dependencies [ed9bbcd]
- Updated dependencies [6e75d53]
- Updated dependencies [1060794]
- Updated dependencies [808bbfd]
- Updated dependencies [6319474]
- Updated dependencies [ec46d4e]
- Updated dependencies [b9445f8]
- Updated dependencies [3081336]
- Updated dependencies [a006a0c]
- Updated dependencies [875ba3e]
- Updated dependencies [ce4e53d]
- Updated dependencies [01d8bff]
- Updated dependencies [8483361]
- Updated dependencies [2e9344c]
- Updated dependencies [c58ac4a]
- Updated dependencies [af1308b]
- Updated dependencies [a34b1d7]
- Updated dependencies [dd35216]
- Updated dependencies [ed74b61]
- Updated dependencies [db4f18b]
- Updated dependencies [0ad9ec0]
- Updated dependencies [a070317]
- Updated dependencies [c58ac4a]
- Updated dependencies [51399e9]
- Updated dependencies [ad6de5d]
- Updated dependencies [73a8f95]
- Updated dependencies [00cf576]
- Updated dependencies [b56668f]
- Updated dependencies [9c5e2f0]
- Updated dependencies [a846016]
- Updated dependencies [c58ac4a]
- Updated dependencies [c329313]
- Updated dependencies [9cb28d6]
- Updated dependencies [bd8473c]
- Updated dependencies [c8acded]
- Updated dependencies [90ee910]
- Updated dependencies [c1351ca]
- Updated dependencies [f9fa366]
- Updated dependencies [32c1243]
- Updated dependencies [8d300a1]
- Updated dependencies [f9fa366]
- Updated dependencies [f09441a]
- Updated dependencies [e1341f9]
- Updated dependencies [ebe1003]
- Updated dependencies [da7f83a]
- Updated dependencies [8e72604]
- Updated dependencies [e1341f9]
- Updated dependencies [00e2898]
- Updated dependencies [788cfda]
- Updated dependencies [b0f2616]
- Updated dependencies [6e36940]
- Updated dependencies [40b40f4]
- Updated dependencies [194abc6]
- Updated dependencies [950dbec]
- Updated dependencies [7625088]
- Updated dependencies [e825fa1]
- Updated dependencies [40d310e]
- Updated dependencies [a3d3207]
- Updated dependencies [9dc64f5]
- Updated dependencies [5ca8fbe]
- Updated dependencies [e4ed084]
- Updated dependencies [e0732de]
- Updated dependencies [c273722]
- Updated dependencies [a34b1d7]
- Updated dependencies [5a18a15]
- Updated dependencies [97c44bd]
- Updated dependencies [97c44bd]
- Updated dependencies [8a10b7d]
- Updated dependencies [a34b1d7]
- Updated dependencies [1e5cb75]
- Updated dependencies [bf368a0]
- Updated dependencies [b6cc796]
- Updated dependencies [1fd6b7a]
- Updated dependencies [41cba8e]
- Updated dependencies [c2db57d]
- Updated dependencies [90fe2ce]
- Updated dependencies [fe2eb5a]
- Updated dependencies [8d6a7ca]
- Updated dependencies [a34b1d7]
- Updated dependencies [7e92362]
- Updated dependencies [604fe0a]
  - @moxxy/sdk@0.42.0
  - @moxxy/cli@0.42.0
  - @moxxy/chat-model@0.4.14
  - @moxxy/client-core@0.13.32
  - @moxxy/client-platform-web@0.1.71
  - @moxxy/desktop-host@0.14.23
  - @moxxy/desktop-ipc-contract@0.14.28
  - @moxxy/ipc-server-ws@0.1.70
  - @moxxy/plugin-channel-mobile@0.42.0
  - @moxxy/plugin-stt-whisper-codex@0.42.0
  - @moxxy/plugin-vault@0.42.0
  - @moxxy/runner@0.2.57
  - @moxxy/workflows-builder@0.1.54

## 0.40.3

### Patch Changes

- Updated dependencies [8735a7f]
- Updated dependencies [72e182b]
- Updated dependencies [6fefc59]
  - @moxxy/cli@0.41.3
  - @moxxy/sdk@0.41.3
  - @moxxy/chat-model@0.4.13
  - @moxxy/client-core@0.13.31
  - @moxxy/client-platform-web@0.1.70
  - @moxxy/desktop-host@0.14.22
  - @moxxy/desktop-ipc-contract@0.14.27
  - @moxxy/ipc-server-ws@0.1.69
  - @moxxy/plugin-channel-mobile@0.41.3
  - @moxxy/plugin-stt-whisper-codex@0.41.3
  - @moxxy/plugin-vault@0.41.3
  - @moxxy/runner@0.2.56
  - @moxxy/workflows-builder@0.1.53

## 0.40.2

### Patch Changes

- d357984: macOS: raise the minimum system version to 12.0 (the bundled Electron's real floor) and ship the x64 native seed packages (keyring, sharp) in the universal app so Intel Macs get them too.
- Updated dependencies [d5324c4]
  - @moxxy/cli@0.41.2
  - @moxxy/sdk@0.41.2
  - @moxxy/plugin-channel-mobile@0.41.2
  - @moxxy/plugin-stt-whisper-codex@0.41.2
  - @moxxy/plugin-vault@0.41.2
  - @moxxy/chat-model@0.4.12
  - @moxxy/client-core@0.13.30
  - @moxxy/client-platform-web@0.1.69
  - @moxxy/desktop-host@0.14.21
  - @moxxy/desktop-ipc-contract@0.14.26
  - @moxxy/ipc-server-ws@0.1.68
  - @moxxy/runner@0.2.55
  - @moxxy/workflows-builder@0.1.52

## 0.40.1

### Patch Changes

- @moxxy/plugin-channel-mobile@0.41.1
- @moxxy/cli@0.41.1
- @moxxy/desktop-host@0.14.20
- @moxxy/sdk@0.41.1
- @moxxy/plugin-stt-whisper-codex@0.41.1
- @moxxy/plugin-vault@0.41.1
- @moxxy/chat-model@0.4.11
- @moxxy/client-core@0.13.29
- @moxxy/client-platform-web@0.1.68
- @moxxy/desktop-ipc-contract@0.14.25
- @moxxy/ipc-server-ws@0.1.67
- @moxxy/runner@0.2.54
- @moxxy/workflows-builder@0.1.51

## 0.40.0

### Minor Changes

- 46136ab: Add an independent Windows x64 Computer Use helper with explicit window and observation targets, bounded UI Automation, capture metadata, input cancellation and desktop ownership. Preserve existing macOS operations and clean screenshot files after conversion failures.

  Preserve unchanged window identities, reject changed control values, explicitly restore minimized windows, support verified background EDIT value changes, and wait locally for focus without replaying interrupted input. Native protocol v2 separates active execution deadlines from human waiting and supports explicit pause/resume. An independent guardian retains the injected-input ledger across worker termination.

  Move accessible pause/resume/stop controls into a non-activating native guardian panel. Add an installed-application catalog and explicit reuse/new-instance launching with correlated window results instead of command-text interpolation.

  Expose session/turn-owned Computer Use state and human controls through an optional SDK service, runner protocol v12 and validated workspace-specific desktop IPC. Preserve stopped-turn tombstones and ordinary chat compatibility when the service is absent.

  Add filtered, observation-scoped accessibility reads and Windows-specific request guidance. Offer a consent-based offline Computer Use upgrade from full Windows installers with private dependencies, hash checks, backups, npm ledger alignment, isolated runtime verification and interrupted-update recovery; leave other extensions and user credentials untouched.

  Add semantic UIA action receipts with modal-safe execution, bounded accessible text reading and literal selection, and explicit window typing that rejects protected focus. Distinguish native-panel Stop from a process failure and present exact-turn human controls in the desktop chat surface.

### Patch Changes

- c6ee82d: Preserve screenshot images and other attachments returned by tools in ChatGPT OAuth and OpenAI API requests, alongside their original call IDs and capture metadata, without interrupting parallel Chat Completions tool replies.
- 01c926c: Keep Windows dialog controls bound to their actual window, expose modal ownership, and return a blocking dialog instead of waiting for focus on its disabled parent. Version the native helper contract together with the extension.
- 9039517: Preserve model-facing schema bounds and null alternatives, ship Windows Computer Use schemas with the extension, and distinguish invalid observation references from focus changes. Add installed-tool and real Notepad typing regression coverage.
- c6ee82d: Update bundled OpenAI connections transactionally with private dependencies, consent for local changes, and rollback; preserve workflow cancellation distinctly in execution results, persisted history, cron and desktop instead of reporting Stop as a failure.
- b01809e: Record optional provider-call stage timings on response events to distinguish context preparation, hooks, local stream handling and adapter/network/provider waiting without changing model requests or tool execution.
- db90a3a: Show the current startup stage and available diagnostics after thirty seconds without progress, without automatically stopping work. Verify Computer Use updates against the extension's shared native protocol version.
- ba2fd8f: Add GPT-6 Astra to the static OpenAI and ChatGPT OAuth model catalogs without changing selected models or provider transports. Use separate API and conservative OAuth context budgets.
- 942df0d: Prevent Windows Computer Use from terminating when an observed control contains more than 512 UTF-16 code units. Preserve bounded Unicode text through an owning Windows Runtime string and cover truncation with native and installed-fixture regression tests.
- bbd22ac: Repair legacy workflow schedule creation times and preserve schedule identity, run history and user pauses during synchronization. Distinguish native Computer Use panel Stop from a helper crash.
- f13cda7: Add confirmed workflow deletion with schedule tombstones and prefer the bundled CLI over stale writable copies.
- ba473d9: Persist workflow-scoped approvals and expose decisions/revocation in the desktop. Gate direct workflow tool steps with the shared dispatcher and cancel work before shutdown disposers. Coordinate permission-window focus without replaying input (native Computer Use protocol 4, runner protocol 13).
- Updated dependencies [c6ee82d]
- Updated dependencies [01c926c]
- Updated dependencies [9039517]
- Updated dependencies [c6ee82d]
- Updated dependencies [b01809e]
- Updated dependencies [ba2fd8f]
- Updated dependencies [46136ab]
- Updated dependencies [942df0d]
- Updated dependencies [bbd22ac]
- Updated dependencies [f13cda7]
- Updated dependencies [ba473d9]
  - @moxxy/cli@0.41.0
  - @moxxy/sdk@0.41.0
  - @moxxy/plugin-stt-whisper-codex@0.41.0
  - @moxxy/desktop-host@0.14.19
  - @moxxy/chat-model@0.4.10
  - @moxxy/client-core@0.13.28
  - @moxxy/client-platform-web@0.1.67
  - @moxxy/desktop-ipc-contract@0.14.24
  - @moxxy/ipc-server-ws@0.1.66
  - @moxxy/plugin-channel-mobile@0.41.0
  - @moxxy/plugin-vault@0.41.0
  - @moxxy/runner@0.2.53
  - @moxxy/workflows-builder@0.1.50

## 0.39.3

### Patch Changes

- 6733381: Fix macOS installer code signing. electron-builder 26.15.3 passed the `.p12` password to `security set-key-partition-list`, which expects the temporary keychain's own password, so signing failed with "The user name or passphrase you entered is not correct" no matter how the certificate secrets were configured. Pin the electron-builder toolchain to 26.16.1, where that is fixed.

## 0.39.2

### Patch Changes

- Updated dependencies [7e47604]
  - @moxxy/sdk@0.40.0
  - @moxxy/cli@0.40.0
  - @moxxy/chat-model@0.4.9
  - @moxxy/client-core@0.13.27
  - @moxxy/client-platform-web@0.1.66
  - @moxxy/desktop-host@0.14.18
  - @moxxy/desktop-ipc-contract@0.14.23
  - @moxxy/ipc-server-ws@0.1.65
  - @moxxy/plugin-channel-mobile@0.40.0
  - @moxxy/plugin-stt-whisper-codex@0.40.0
  - @moxxy/plugin-vault@0.40.0
  - @moxxy/runner@0.2.52
  - @moxxy/workflows-builder@0.1.49

## 0.39.1

### Patch Changes

- 1d983d9: Fix Windows desktop packaging, shell-free command launchers across supported Node versions, first-launch plugin readiness, optional Local Piper installation without Git with accurate progress and automatic recovery, OAuth browser handoff, reliable provider activation, and live local-model discovery with persistent exact model selection and Ollama runtime context-window accounting.
- Updated dependencies [1d983d9]
  - @moxxy/sdk@0.39.0
  - @moxxy/cli@0.39.0
  - @moxxy/chat-model@0.4.8
  - @moxxy/client-core@0.13.26
  - @moxxy/client-platform-web@0.1.65
  - @moxxy/desktop-host@0.14.17
  - @moxxy/desktop-ipc-contract@0.14.22
  - @moxxy/ipc-server-ws@0.1.64
  - @moxxy/plugin-channel-mobile@0.39.0
  - @moxxy/plugin-stt-whisper-codex@0.39.0
  - @moxxy/plugin-vault@0.39.0
  - @moxxy/runner@0.2.51
  - @moxxy/workflows-builder@0.1.48

## 0.39.0

### Minor Changes

- 971fd32: Browser: accessibility-first perception, named tabs, and a much cheaper live view.

  The agent now reads pages as an accessibility tree where every interactive
  element carries a `[uid]` it can act on, instead of choosing between a wall of
  `innerText` and a screenshot — neither of which it could click, which is why it
  had to guess CSS selectors. New tools: `browser_snapshot`, `browser_click`,
  `browser_type`, `browser_navigate`, `browser_tabs`. `browser_session` remains
  as the escape hatch for CSS selectors and in-page `eval`.

  Every snapshot carries the open-tab list (so the agent never has to ask which
  page it is on), frames page content as untrusted data, and redacts
  credential-shaped field values before they reach the model.

  Acting on a `uid` from before a navigation now fails with a clear "take a fresh
  snapshot" rather than clicking whatever occupies that position now.

  The live preview no longer streams while nobody is watching, skips frames
  identical to the last one, and renders at CSS scale rather than 2x — the same
  view at roughly a quarter of the pixels.

  Desktop: the browser pane now hosts pages in real Chromium views the window
  composites (Electron `<webview>`s main hardens at attach time), instead of
  receiving a JPEG several times a second. Tabs stay mounted so a background page
  keeps its state, and the agent drives those same views over CDP through a
  private, token-authenticated socket — so the human and the agent look at one
  document, which is what makes watching the agent work, and taking over from it,
  possible at all. Outside the desktop (CLI, headless, a remote runner) the tools
  fall back to the Playwright sidecar unchanged.

  `browser_capture` restores region capture on top of CDP: pass a uid and it crops
  to that element rather than shipping a whole viewport.

  The agent can now stop and hand the browser to you. `browser_await_human` puts a
  banner on the pane saying what it needs — a sign-in, a one-time code, a consent
  screen — and blocks until you click Done or Skip. While it is pending the agent
  is not reading the page, so nothing you type during a hand-off is snapshotted,
  logged, or sent to the model, and every uid from before the pause is invalidated
  afterwards. Tab changes the agent makes are pushed to the pane, so the tab strip
  can no longer disagree with the page in front of you. `browser_history` gives
  back/forward/reload the same treatment.

- 16b0fe3: Reading a page costs what changed, and a sequence of actions costs one read.

  The whole accessibility tree on every read is what a heavy page cost: ~25,300
  tokens for a Wikipedia article, ~9,700 for Canva's home page, almost all of it
  identical to the read before because the agent had clicked one thing. One Canva
  task came to 2.2 million tokens, nearly all of it re-sending a page that had
  barely moved.

  Two things were in the way, and both are now gone.

  **uids meant a position, so nothing could be called unchanged.** They were handed
  out by a counter in document order, so inserting one element renumbered
  everything below it — measured on a Wikipedia article, one added element left 1%
  of the rendered lines matching. Chromium's own accessibility node ids do not
  move: after that same insertion, all 17,644 nodes carrying a DOM node kept
  theirs and none changed. uids are now short labels minted against those and
  remembered for the life of the document, so a uid means the same element read
  after read. They survive the tree being handed back for being idle — measured
  too: after `Accessibility.disable`, a detach and a re-attach, 1,636 nodes kept
  their ids — and they are dropped when the page actually navigates, including a
  navigation the person started by clicking a link.

  **Every read sent the whole page.** After the first read of a tab, a read now
  carries only what was removed, added or changed, keyed by uid so a row that
  merely shifted down is not reported as a change. The comparison runs over the
  rendered text, so it is exactly what would have been sent, with no second
  implementation of the pruning rules to drift. `full: true` asks for the whole
  tree when the changes alone are not enough. Measured: a Wikipedia article after
  one element appears, 25,345 tokens down to 1,136.

  **And `browser_batch`**, because the other half of the cost is one read per
  action. It runs a sequence — click, type, press, navigate, go back — and reads
  the page once at the end. Steps stop at the first failure and the error names
  which step it was, so a sequence never carries on against a page that did not do
  what was expected. One approval covers the whole thing and shows every step,
  which is more informative than four prompts answered in a row.

  Measured end to end: opening Canva and creating an Instagram post project went
  from about 1.4 million tokens to 501 thousand.

- 87e3e10: The agent can press keys, and the browser skill knows about the tools it has.

  There was no way to send a key at all. An agent that needed Cmd+A to replace what
  a field already held had nothing to reach for — and, watched live on Canva, it
  went looking for a different browser rather than report that it could not press a
  key. `browser_key` closes that: `Enter` to submit, `Escape` to dismiss, `Tab` to
  move on, `Meta+a` then `Backspace` to empty a field. Modifiers combine with `+`.
  The sidecar backend has had this since the beginning; only the desktop was
  missing it, so a task's outcome depended on where it ran.

  `Input.insertText` looked like the shorter road for a single character and is not
  one: on its own, after the click that focused the field, it does nothing at all.
  A key event carrying its `text` is what actually types, which is what this sends.

  Getting a key to land took two more things, both found by watching it fail in the
  app rather than in a test. A key only reaches the page when the `<webview>`
  ELEMENT has focus in the window's DOM — and answering the approval prompt takes
  that away, because answering means clicking in the app. `webContents.focus()`
  from main does not fix it: the guest is a child of the embedder, so main now asks
  the pane to focus the element and waits for it to say it has. And a hidden view
  cannot take focus at all, so the pane brings the agent's tab forward first —
  which is the honest thing anyway, since the agent is about to act there and this
  browser exists so the user can watch that happen.

  The cost is one deliberate side effect: pressing a key moves keyboard focus off
  the composer and brings the agent's tab to the front. There is no way around it —
  Chromium will not deliver a key to a page that is hidden and unfocused — so it is
  scoped to `browser_key` alone. Reading and clicking leave focus where it is, and
  a test says so.

  The browser skill had drifted badly. It still described driving pages by CSS
  selector and its `allowed-tools` listed only `browser_session`, so an agent that
  loaded it was told to use none of the perception tools built since. It now
  describes reading a page as an accessibility tree, acting by uid, and handing
  over when a page needs a person — with `browser_session` named as the escape
  hatch below that, which is where it belongs.

  Nothing failed while the skill was stale, which is the point: a skill naming a
  tool that does not exist is silently dropped, and one omitting a tool that does
  exist just quietly withholds it. Two tests now tie the skill's `allowed-tools` to
  what the plugin actually ships, in both directions.

  Known limit, found and not yet chased: on canva.com the agent correctly stops at
  the cookie banner and hands over, but the banner is pinned to the bottom of the
  page viewport and that sits below the visible edge of the pane — so the person
  has nothing to click and the hand-off repeats. Whether the `<webview>` is taller
  than its container or the window was simply too short is unmeasured. Any page
  with something fixed to the bottom is affected, not just Canva.

- 971fd32: Browser pane: a tab strip you can actually close tabs in, and chrome that
  belongs to the rest of the app.

  There was no way to close a tab. There is now one per tab — quiet until you
  hover or tab onto it, so the strip is not a row of × marks, and never able to
  leave you with zero tabs: closing the last one opens a fresh home tab rather
  than an empty rectangle with an address bar.

  The chrome was inline styles that happened to work; it is now built from the
  same tokens and the same grammar as the workbench tabs above it. The tab row is
  recessed and the active tab is lifted onto the toolbar's surface and merged with
  it, the way a browser tab has always joined its toolbar — no second accent
  underline a few pixels below the workbench's own, which is what made the two
  rows compete. New-tab sits against the last tab instead of marooned at the far
  edge, and stays reachable when the strip scrolls.

  The toolbar's last button now takes a picture of the page and hands it to the
  agent, arriving in the composer as an ordinary attachment chip named after the
  site (`browser-canva.com.png`) — the same journey a pasted screenshot makes, so
  it rides the same provenance and send pipeline rather than a second one. It
  replaces a panel that dumped the accessibility tree the agent reads. How the
  agent perceives a page is between the agent and the host; showing it to the
  person was a debugging aid, not a feature, and `browser.snapshot` is gone from
  the renderer's IPC surface with it.

  The strip also stops lying. It was pushed only when a tab was added, removed or
  selected, so a page that retitled or navigated itself left the strip naming
  something that was no longer on screen — two tabs both labelled "DuckDuckGo"
  while the second was showing example.com. Main now watches each adopted view
  and pushes on title and navigation changes as well.

- 396319f: The browser searches with Google, and says when a page has stopped being
  readable and started asking for a person.

  Some pages are not pages any more: a cookie banner, a CAPTCHA, a sign-in form.
  The agent must not clear any of them — the consent belongs to the user, the
  CAPTCHA is theirs to solve, the password is theirs to type — and an agent that
  presses "Accept all" on someone's behalf has made a decision nobody asked it to
  make. Every acting tool is already permission-gated, so this is not the only
  guard; it is the one that arrives before the model has to work out what it is
  looking at from a pile of buttons. The snapshot now carries a `### Needs you`
  section naming the wall and telling the agent to call `browser_await_human`
  instead of clicking through it.

  Detection reads the accessibility tree, not the prose: the words have to sit on
  something pressable, so an article about cookies is still an article. Where a
  page is several walls at once, the most blocking one is named — a sign-in behind
  a CAPTCHA needs the CAPTCHA cleared first. The credential vocabulary is now
  shared with the redactor rather than copied, because a security regex with two
  copies is a security regex with two behaviours.

  A new tab and a typed phrase now go to Google rather than DuckDuckGo. On a
  profile that has never been there Google answers with the EU consent wall, which
  is exactly the case above: the agent hands over, the user answers once, and the
  persistent partition remembers it.

### Patch Changes

- f001db6: Opening a tab goes to it, the way every browser does.

  A new tab appeared in the strip and the pane stayed on the old one, so pressing
  plus looked like nothing had happened and a tab the agent opened was somewhere
  you had to go find.

  A view is registered exactly when someone opened a tab — the person pressed plus,
  or the agent asked for one — so that is the moment to move to it. It moves what
  the person sees and nothing else: where the agent is working is tracked apart
  from the tab in front, which is the same separation that stops a click in the
  strip from re-aiming the agent mid-task.

- 971fd32: The agent's browser tools all drive the page you are looking at.

  `browser_session` built its own call bound straight to the Playwright child,
  skipping the backend switch every other browser tool goes through. Inside the
  desktop that launched a SECOND Chromium — none of the signed-in profile,
  invisible to everyone — and the agent worked in that one while the person
  watched the real page sit still. Asked to play a YouTube video, the agent
  reported that it had, and was telling the truth about a browser nobody could
  see. It now routes through the same switch as the rest of the plugin, and the
  Playwright child is only reached for when it is the backend answering.

  The desktop bridge grew the verbs that switch then delivers: `click` and `fill`
  by CSS selector, `text`, `html`, `eval` and `screenshot`. Selector lookup
  retries while the page settles rather than failing on the first miss, and `fill`
  selects what a field already held so the insert replaces instead of appending —
  by selection, not by assigning `.value`, which is the only form a
  framework-controlled input sees. The sidecar's `close` is a no-op here: that
  browser is the user's, on screen, holding their logins.

  The pane's active tab and the tab the agent is working on are now separate. They
  were the same value, so a person clicking a tab mid-task silently re-aimed the
  agent's next un-targeted command at the page they had just opened. The agent's
  aim moves only when the agent names a tab or opens one, and is forgotten when
  that tab closes.

- 94ff81b: A page only counts as waiting on a person when there is something real to press —
  and the person is shown it before they are asked.

  The wall detector reads the accessibility tree, which is enough to spot a
  consent button or a password field and not enough to know either is drawn. A
  control can sit in the tree without being on screen — hidden by opacity, moved
  away by a transform, inside a collapsed container, or simply left behind after
  the banner it belonged to was dismissed. Reported as a wall, one of those traps
  the agent in a hand-off nobody can answer: the person is told to press something
  they cannot see, presses Done because there is nothing to do, and the next read
  says exactly the same thing.

  Seen live on canva.com, where the agent asked three times running for a cookie
  choice the user could not find. The banner had been real earlier in the session
  and was gone by the time they looked.

  `detectWall` now names the node it matched, and the callers — which do have
  geometry — check something is actually laid out for it before believing it. Both
  backends do this: the desktop through `DOM.getBoxModel`, the sidecar through the
  point lookup it already uses to decide whether a uid can be clicked.
  `formatSnapshot` no longer decides for itself; it renders what it is told,
  because telling a wall from a control that merely exists needs more than the tree
  it is given.

  A box is layout, not visibility — an element far down the page has a perfectly
  good one — and that is on purpose: a consent banner below the fold is still a
  real wall. Being _shown_ it is a separate job, and it belongs to the hand-off.
  Raising one now brings its tab to the front, scrolls to the control, and asks the
  page whether the element actually landed in view. When it did not, the banner
  says so and tells the person to go looking, rather than asking them to press
  something that is not on their screen — which is precisely how a hand-off turns
  into a loop: press Done, nothing changed, asked again.

  Also settled while chasing this: the pane's `<webview>` is not taller than its
  container. A capture of the guest viewport matches what the pane shows — so the
  suspicion recorded in the previous commit was wrong, and pages with something
  fixed to the bottom are fine.

  The pattern that decides what a consent control looks like was too loose. It
  matched bare stems — `akceptuj`, `więcej opcji` — and Canva's account menu is
  called "Więcej opcji konta i zespołu", so every snapshot of a logged-in Canva
  reported a consent wall that was not there. The agent, trusting the section,
  asked the user to answer a cookie banner that did not exist; pressing Done
  changed nothing, so it asked again. Three times, over an hour, before the
  hand-off banner started naming the control it had found — at which point the
  account menu identified itself in one screenshot.

  A control now counts as consent if its label mentions cookies, or uses a phrase
  that appears nowhere but a consent banner. Over-matching here is not a small
  cost: it sends the person looking for something that is not there.

  The hand-off banner names the control from now on. It is the difference between
  "I cannot see it" and "I am looking at the wrong thing", and it turned an hour of
  guessing into one screenshot.

- 971fd32: Tool parameter descriptions now reach the model.

  `zodToJsonSchema` dropped every `.describe()` on the floor, so a field
  documented as "omit for the active tab" arrived at the provider as a bare
  `{"type":"string"}`. The model had nothing to go on and invented values —
  observed live as `tab_id: "current"` against a browser that names its tabs
  `t1`, `t2`. Descriptions are now carried through to the JSON schema, including
  from under `.optional()`, `.default()` and `.refine()` wrappers; where a wrapper
  and the type it wraps both carry one, the outermost wins.

  This affects every tool in every plugin: any `.describe()` written against a
  field is now text the model actually reads. Nothing else about the emitted
  schema changes.

  Desktop: readiness-waits for a workspace runner shared one pool subscription
  instead of attaching one listener each. A dozen workspaces used to push the
  runner pool past Node's default listener cap and print a
  MaxListenersExceededWarning on every launch, which then hid any genuine
  listener leak behind known noise.

- Updated dependencies [971fd32]
- Updated dependencies [16b0fe3]
- Updated dependencies [87e3e10]
- Updated dependencies [971fd32]
- Updated dependencies [94ff81b]
- Updated dependencies [396319f]
- Updated dependencies [971fd32]
  - @moxxy/cli@0.38.0
  - @moxxy/sdk@0.38.0
  - @moxxy/chat-model@0.4.7
  - @moxxy/client-core@0.13.25
  - @moxxy/client-platform-web@0.1.64
  - @moxxy/desktop-host@0.14.16
  - @moxxy/desktop-ipc-contract@0.14.21
  - @moxxy/ipc-server-ws@0.1.63
  - @moxxy/plugin-channel-mobile@0.38.0
  - @moxxy/plugin-stt-whisper-codex@0.38.0
  - @moxxy/plugin-vault@0.38.0
  - @moxxy/runner@0.2.50
  - @moxxy/workflows-builder@0.1.47

## 0.38.0

### Minor Changes

- 9e26bd8: Voice Mode no longer replaces the conversation. Starting one now adds a 58px presence rail between the ask sheet and the composer, and leaves the header, the full transcript and the text composer exactly where they were — so a voice conversation is the same conversation with a microphone open: you can scroll back, search, open a tool result, and type. A message sent from the composer during a call runs as an ordinary turn and its answer is read back.

  The rail carries the shared `MoxxyMark` between two fans of radio arcs that travel outward only while a voice is actually carrying, hairline-separated sections, and one operation at a time — the oldest still running, held in place while newer tools come and go, with the rest counted as `+N active` and a quiet "No tools running" holding the slot's shape when there is nothing to report. Microphone, waiting sound and ending the call stay reachable throughout, as do the Local Piper install prompt and the retry after a failure. The mark breathes with the voice through a single CSS custom property driving a scale and an opacity, so the animation is composited rather than painted and there is no canvas in the main window at all.

  The full-screen surface it replaces is deleted, along with its particle hologram, sprite cache and orbit. Focus Mode is untouched.

- 9757ae4: Move the commanded accent from magenta to the brand's Signal orange, so the app
  accents on the same hue as the mark, the site and the rest of the branding
  (`assets/brand/README.md`). Everything the accent touches follows: the send
  action, the human's turn in the trace, the active rail item, focus rings, the
  sidebar's active wash, filled buttons, the terminal cursor, and the second
  strand of the mark on both pre-React splash screens.

  On ink the accent is Signal exactly — `#FF4A1E` clears every contrast gate on a
  dark ground. On paper it cannot be: `#FF4A1E` carries a white label at only
  3.36:1 and sits at 2.78:1 against the panel ground, under the 4.5 and 3.0 floors
  the palette is held to. Light therefore uses Signal's hue at full saturation,
  deepened to the stop where white clears 4.5:1. That asymmetry is not new — it is
  the rule the palette already documented for magenta, now carried over: the paper
  accent is deep and white-labelled, the ink accent is luminous and ink-labelled.

  The semantic hues are untouched. `green`, `amber`, `red` and `reference` still
  mean nominal, attention, failure and reference data, and still carry their own
  contrast floors.

### Patch Changes

- 0546070: Tighten the Focus Mode action bar by integrating its controls directly beside the Moxxy mark.
- baa584b: Make Mini Chat compact, cancellable, and functionally consistent with the main transcript.
- 3fcde74: Draw Focus Mode with the same in-app Moxxy mark the rest of the window uses. The floating widget rendered a raster mascot, the mini-text header scaled down the packaged app icon, and the pre-mount boot tile rendered a typed `m` glyph in a colour outside the palette. All three now render `MoxxyMark`, so the floating widget and the main window cannot drift apart. The app icon at `public/logo.png` is unchanged and stays the product's icon.
- 06d247c: Show a stop control while Focus Mode is dictating. The microphone button kept
  drawing a microphone once capture was live, so a control that would END the
  recording looked exactly like one that would start it, and the only hint that a
  second press was needed lived in the accessible name. It now switches to the
  stop glyph and reads as pressed for as long as it is listening, matching the
  voice mode button beside it. The transcribing state keeps its own indicator.
- e812ebe: Make Mini Chat Voice Mode statuses speak in the first person, surface queued messages with removable chips, and expose a stop control for the current task.
- 861548a: Mirror Voice Mode follow-ups queued in the main renderer into Focus Mini Chat so they stay visible and removable before execution.
- 1bbbbaf: Polish Focus Mode voice feedback with shared radio waves, a full-width Signal-orange visualizer, a clockwise corner loader, and a visible Mini Chat listening state.
- f4126b0: Keep generating and displaying the complete assistant response when the user speaks over Voice Mode. Barge-in now stops only Piper playback, preserves live tool activity, and queues the transcribed follow-up for the next turn; explicit Stop remains the hard-abort action.
- 9efe2ea: Two fixes underneath Voice Mode, both found by profiling the running app rather than a harness.

  **Markdown re-parsing.** Rendered Markdown re-parses in full on every render, and a streaming turn re-renders the transcript on every delta, so every visible message in the conversation was re-parsing on every delta. `MarkdownBody` is now memoised and the parse sits behind its own memo boundary, so an unchanged message costs nothing. The message that IS growing is re-parsed on an interval derived from how long its previous parse actually took, which holds parsing at about a fifth of the renderer whatever the answer's length or structure.

  **Audio.** Piper streams a sentence at a time and each clip built and closed its own `AudioContext`, tearing the audio device down and reopening it between every sentence. One context is now kept warm for the session, released and rebuilt when the output device changes — detached rather than closed, so the sentence playing right now finishes on the device it started on. Closing the context per clip had also been what released the clip's `<audio>` element; that is now explicit on every finish path, so a long conversation no longer leaves a decoded sentence per element waiting on the collector.

- 62042eb: Reconcile chat and Focus activity with live foreground turns after runner restarts.
- 48d0292: Keep Voice Mode status, active work and controls visible in narrow desktop chat layouts.
- aaaaf02: Restore active task status when Focus Mode joins a turn already running in the main chat.
- Updated dependencies [e18e120]
- Updated dependencies [84dd2c5]
- Updated dependencies [9efe2ea]
- Updated dependencies [62042eb]
- Updated dependencies [9757ae4]
  - @moxxy/cli@0.37.2
  - @moxxy/sdk@0.37.2
  - @moxxy/client-platform-web@0.1.63
  - @moxxy/design-tokens@0.5.0
  - @moxxy/desktop-ui@0.3.1
  - @moxxy/chat-model@0.4.6
  - @moxxy/client-core@0.13.24
  - @moxxy/desktop-host@0.14.15
  - @moxxy/desktop-ipc-contract@0.14.20
  - @moxxy/ipc-server-ws@0.1.62
  - @moxxy/plugin-channel-mobile@0.37.2
  - @moxxy/plugin-stt-whisper-codex@0.37.2
  - @moxxy/plugin-vault@0.37.2
  - @moxxy/runner@0.2.49
  - @moxxy/workflows-builder@0.1.46

## 0.37.1

### Patch Changes

- 4d89d64: Harden temporary files and remove filesystem race windows from runtime reads.
- e80b9d6: Replace vulnerable regular-expression parsers with bounded linear-time input scanners.
- 5e4ca9f: Patch vulnerable dependencies, enable continuous security scanning, and harden Metro image parsing.
- Updated dependencies [4d89d64]
- Updated dependencies [945202d]
- Updated dependencies [e80b9d6]
- Updated dependencies [abd9482]
- Updated dependencies [5e4ca9f]
  - @moxxy/cli@0.37.1
  - @moxxy/sdk@0.37.1
  - @moxxy/chat-model@0.4.5
  - @moxxy/client-core@0.13.23
  - @moxxy/client-platform-web@0.1.62
  - @moxxy/desktop-host@0.14.14
  - @moxxy/desktop-ipc-contract@0.14.19
  - @moxxy/ipc-server-ws@0.1.61
  - @moxxy/plugin-channel-mobile@0.37.1
  - @moxxy/plugin-stt-whisper-codex@0.37.1
  - @moxxy/plugin-vault@0.37.1
  - @moxxy/runner@0.2.48
  - @moxxy/workflows-builder@0.1.45

## 0.37.0

### Minor Changes

- 78938f8: Introduce the developer-alpha product contract and personal golden path, redesign the TUI around a one-time workspace welcome, contextual work status, consequence-first approvals, responsive Runs, Models, and product-facing Extensions, progressively disclose CLI and TUI commands by capability, auto-allow real-path-safe reads inside the workspace, and add bounded data-only client chrome slots for extensions.

### Patch Changes

- Updated dependencies [78938f8]
  - @moxxy/cli@0.37.0
  - @moxxy/sdk@0.37.0
  - @moxxy/chat-model@0.4.4
  - @moxxy/client-core@0.13.22
  - @moxxy/client-platform-web@0.1.61
  - @moxxy/desktop-host@0.14.13
  - @moxxy/desktop-ipc-contract@0.14.18
  - @moxxy/ipc-server-ws@0.1.60
  - @moxxy/plugin-channel-mobile@0.37.0
  - @moxxy/plugin-stt-whisper-codex@0.37.0
  - @moxxy/plugin-vault@0.37.0
  - @moxxy/runner@0.2.47
  - @moxxy/workflows-builder@0.1.44

## 0.36.1

### Patch Changes

- Updated dependencies [9d343c0]
  - @moxxy/cli@0.36.1
  - @moxxy/runner@0.2.46
  - @moxxy/desktop-host@0.14.12
  - @moxxy/ipc-server-ws@0.1.59
  - @moxxy/plugin-channel-mobile@0.36.1
  - @moxxy/sdk@0.36.1
  - @moxxy/plugin-stt-whisper-codex@0.36.1
  - @moxxy/plugin-vault@0.36.1
  - @moxxy/chat-model@0.4.3
  - @moxxy/client-core@0.13.21
  - @moxxy/client-platform-web@0.1.60
  - @moxxy/desktop-ipc-contract@0.14.17
  - @moxxy/workflows-builder@0.1.43

## 0.36.0

### Minor Changes

- bc7844e: Bound a session's context by policy instead of by how long it has been running, and give the desktop a real keymap.

  A new default compactor (`segments`) records every finished turn as one dense sub-session record (Asked / Did / Outcome / Facts / Open) that replaces the turn's raw events in context. Once the index of records passes its cap the oldest fold into a chapter, so the index is bounded too. Nothing is lost: the event log keeps every original event, the new `session_recall` tool searches the records, and `recall({ turnId })` restores one sub-session verbatim. `summarize-old-turns` stays registered as the protected floor and is selectable via `plugins.compactor.default`.

  SDK: compaction ranges now supersede any earlier range they fully contain (`activeCompactionRanges`), which is what lets a compactor re-compact its own summaries; projection and the token estimate share that one decision. `summarizeWithProvider` is extracted so compactors don't each re-implement the summarize-or-degrade-but-never-on-abort contract.

  Desktop: one registry-backed keymap with a single window dispatcher: ⌘K palette, ⌘L composer, ⌘F search, ⌘. interrupt, ⌘N session, ⌘⌥↑/↓ session switching, ⌘B sidebar, ⌘J workbench, ⌘1-5 destinations, ⌘, settings, ⌘/ for the shortcut sheet, which renders from the live registry so it cannot drift from what is bound.

  Also fixes a pre-existing name drift: the CLI's compactor floor and built-in default referred to `summarize`, but the def is named `summarize-old-turns`, so neither ever matched.

### Patch Changes

- Updated dependencies [bc7844e]
  - @moxxy/cli@0.36.0
  - @moxxy/sdk@0.36.0
  - @moxxy/chat-model@0.4.2
  - @moxxy/client-core@0.13.20
  - @moxxy/client-platform-web@0.1.59
  - @moxxy/desktop-host@0.14.11
  - @moxxy/desktop-ipc-contract@0.14.16
  - @moxxy/ipc-server-ws@0.1.58
  - @moxxy/plugin-channel-mobile@0.36.0
  - @moxxy/plugin-stt-whisper-codex@0.36.0
  - @moxxy/plugin-vault@0.36.0
  - @moxxy/runner@0.2.45
  - @moxxy/workflows-builder@0.1.42

## 0.35.0

### Minor Changes

- f67df0b: Open persisted chats before runners connect, reconcile live history in the background, make onboarding completion and optional provider recovery skippable without blocking IPC, isolate runner sockets per profile, separate workspace groups with colour chips and nested guide rails, align staged attachments, unify compact Voice Mode controls and filled-button contrast, make dialogs viewport-safe with a responsive model picker, refine the MoxxyAI wordmark, repair Local Piper installs affected by transient plugin-seed manifests, and add language-aware file/diff highlighting with richer Markdown, Office, PDF, audio, and video previews.

## 0.34.1

### Patch Changes

- Updated dependencies [051f405]
  - @moxxy/cli@0.35.4
  - @moxxy/sdk@0.35.4
  - @moxxy/plugin-channel-mobile@0.35.4
  - @moxxy/plugin-stt-whisper-codex@0.35.4
  - @moxxy/plugin-vault@0.35.4
  - @moxxy/chat-model@0.4.1
  - @moxxy/client-core@0.13.19
  - @moxxy/client-platform-web@0.1.58
  - @moxxy/desktop-host@0.14.10
  - @moxxy/desktop-ipc-contract@0.14.15
  - @moxxy/ipc-server-ws@0.1.57
  - @moxxy/runner@0.2.44
  - @moxxy/workflows-builder@0.1.41

## 0.34.0

### Minor Changes

- c49ab14: Redesign the desktop around one navigation rail, an instrument bar and a trace.

  The app had its navigation split across two organs — a segmented pill in the
  main-pane header and a list at the foot of the sidebar — so the same kind of
  decision lived in two places and the header never said where you were. It now has
  one 52px app rail, a contextual index column beside it, a field with an instrument
  bar that identifies the run and carries its telemetry, and a tabbed workbench.

  - **Tokens.** A new palette (achromatic panel greys, colour only on data, one
    accent that means "the human commanded this"), a mono chrome face with a
    proportional face for prose, and the scales the package never had: spacing,
    type, frame heights, motion. Gradients are gone.
  - **Telemetry** (context window, token count, model, mode) moves out of chips
    inside the composer and into permanent chrome, where the numbers that make you
    intervene in an unattended run belong.
  - **The transcript becomes a trace**: every entry hangs off one timeline in a
    fixed gutter, tool calls group into numbered steps with measured durations, and
    a blocking approval docks above the command bar instead of floating over the
    scroll.
  - **Automations and Channels become destinations.** Workflows, schedules and
    webhooks left the Apps grab-bag; Mobile became one channel among the rest.

  Also fixes, found while building it: the focus window's dark palette had drifted
  in one of its three hand-maintained copies, so a system-dark user with no stored
  theme preference got the light accent on a dark panel; and the renderer fetched
  its webfonts from a CDN, which meant a cold offline boot rendered in a silent
  fallback face. Both are gone, and with them the two CSP allowances the font CDN
  needed.

### Patch Changes

- Updated dependencies [c49ab14]
  - @moxxy/design-tokens@0.4.0
  - @moxxy/desktop-ui@0.3.0
  - @moxxy/chat-model@0.4.0
  - @moxxy/desktop-host@0.14.9
  - @moxxy/client-core@0.13.18
  - @moxxy/client-platform-web@0.1.57
  - @moxxy/cli@0.35.3
  - @moxxy/sdk@0.35.3
  - @moxxy/plugin-channel-mobile@0.35.3
  - @moxxy/plugin-stt-whisper-codex@0.35.3
  - @moxxy/plugin-vault@0.35.3
  - @moxxy/desktop-ipc-contract@0.14.14
  - @moxxy/ipc-server-ws@0.1.56
  - @moxxy/runner@0.2.43
  - @moxxy/workflows-builder@0.1.40

## 0.33.2

### Patch Changes

- @moxxy/plugin-stt-whisper-codex@0.35.2
- @moxxy/desktop-host@0.14.8
- @moxxy/cli@0.35.2
- @moxxy/sdk@0.35.2
- @moxxy/plugin-channel-mobile@0.35.2
- @moxxy/plugin-vault@0.35.2
- @moxxy/chat-model@0.3.28
- @moxxy/client-core@0.13.17
- @moxxy/client-platform-web@0.1.56
- @moxxy/desktop-ipc-contract@0.14.13
- @moxxy/ipc-server-ws@0.1.55
- @moxxy/runner@0.2.42
- @moxxy/workflows-builder@0.1.39

## 0.33.1

### Patch Changes

- @moxxy/plugin-stt-whisper-codex@0.35.1
- @moxxy/desktop-host@0.14.7
- @moxxy/cli@0.35.1
- @moxxy/sdk@0.35.1
- @moxxy/plugin-channel-mobile@0.35.1
- @moxxy/plugin-vault@0.35.1
- @moxxy/chat-model@0.3.27
- @moxxy/client-core@0.13.16
- @moxxy/client-platform-web@0.1.55
- @moxxy/desktop-ipc-contract@0.14.12
- @moxxy/ipc-server-ws@0.1.54
- @moxxy/runner@0.2.41
- @moxxy/workflows-builder@0.1.38

## 0.33.0

### Minor Changes

- 5164d4b: Retune the desktop and mobile palette to the woven brand.

  The muted blue the palette landed on carries nothing of the mark: the brand is
  Ink (`#0B0D12`) plus Signal (`#FF4A1E`) on paper, so every accent in the app
  read cool around a warm mark.

  `@moxxy/design-tokens` is the source of truth for the desktop CSS variables and
  the mobile Tailwind config, so the change lands in one place and reaches every
  component that reads a variable. Signal becomes the primary, send and focus
  colour; the secondary moves into Signal's family; the canvas goes neutral so
  nothing fights Signal's warmth; and the text ramp becomes Ink.

  Interactive fills take Signal's DEEP stop (`#C4310F`), not the flat mark
  colour: white on flat Signal is 3.36:1, and a CTA label is the one place that
  cannot be borderline. Flat Signal lives on as the mark, the focus ring and the
  soft washes. On dark it lifts again, to `#FF6A44`, for the same reason the mark
  ships a `-dark` variant rather than being recoloured by CSS. The contrast suite
  covers both themes.

  Categorical and semantic hues are deliberately left alone. A workflow step kind
  is identified by its hue and green/amber/red mean success/attention/error, so
  collapsing them into the brand's single accent would destroy information. Only
  the fallback moves to Signal.

  Headings now take Space Grotesk, echoing the wordmark's geometric
  construction. It joins the Google Fonts request Inter already makes, and the
  stack falls back to Inter, so an offline launch looks exactly as it does today.

  Also swept: the standalone focus window carried a second copy of the palette,
  and a handful of components had the old hexes inline, including the pink glows
  and plan badges the previous retone left behind. The voice spectrogram keeps
  its blue-violet-pink ramp: that is a data gradient, not a brand accent.

- 34cca59: Chat: a user turn now reads left-to-right like every other block, with an
  avatar, a "You" label and an accent left rule instead of right-aligned text.
  Right alignment only said whose turn it was while the turn was short: a pasted
  prompt wrapped into a ragged-left column the eye had to re-find on every line.

  Tray: the macOS menu bar gets the one-colour mark as a template image at 22px
  and @2x, so AppKit tints it for the light and dark bar and for the menu-open
  state. Windows and Linux keep the colour icon, since their tray chrome is not
  ours to tint against.

### Patch Changes

- Updated dependencies [5164d4b]
- Updated dependencies [34cca59]
  - @moxxy/design-tokens@0.3.0
  - @moxxy/desktop-ui@0.2.0

## 0.32.1

### Patch Changes

- ca8a468: Fix the blank desktop window, and drop the chat bubble for plain text.

  **Blank window.** The packaged app serves its renderer from a loopback HTTPS server at `https://desktop.moxxy.ai:<port>`, because a Clerk production key rejects any Origin that is not a `moxxy.ai` host. Resolving that name was left to a public DNS A-record pointing at 127.0.0.1, so every installed copy depended on one record staying alive. It stopped resolving, and every app opened to an empty window with only `ERR_NAME_NOT_RESOLVED` in a log nobody reads.

  Chromium now maps that one hostname to loopback itself, set in the bootstrap prologue (before the network stack initialises, and inside the immutable floor so a bad hot-update cannot remove the rule the app needs to load its own UI). The app no longer needs DNS to start, which also means it opens offline, on a filtered corporate resolver, and cannot be pointed elsewhere by whoever controls the zone. A test keeps the duplicated hostname literal in step with `DESKTOP_APP_HOST`.

  **Chat bubble.** A user prompt rendered as a gradient-filled rounded bubble with white ink, a text-shadow and a drop shadow, all to keep one short line readable against itself. Right alignment already says whose turn it is, so it is now just text.

- Updated dependencies [57f0810]
- Updated dependencies [148812c]
  - @moxxy/sdk@0.35.0
  - @moxxy/cli@0.35.0
  - @moxxy/chat-model@0.3.26
  - @moxxy/client-core@0.13.15
  - @moxxy/client-platform-web@0.1.54
  - @moxxy/desktop-host@0.14.6
  - @moxxy/desktop-ipc-contract@0.14.11
  - @moxxy/ipc-server-ws@0.1.53
  - @moxxy/plugin-channel-mobile@0.35.0
  - @moxxy/plugin-stt-whisper-codex@0.35.0
  - @moxxy/plugin-vault@0.35.0
  - @moxxy/runner@0.2.40
  - @moxxy/workflows-builder@0.1.37

## 0.32.0

### Minor Changes

- f57796b: New logo: two rounded squares woven through each other, replacing the pixel-art
  mascot everywhere it was the brand mark.

  The mark ships from `assets/brand/` (mark, wordmark, lockups, app icons, social
  card, one-colour reduction, `build.sh` to regenerate every variant). On desktop
  it is now inline SVG rather than a raster, so it inherits the surrounding text
  colour and stays sharp at any size. Loading states turn it a quarter at a time,
  which is a whole loop because the mark is symmetric under 90 degrees.

  The TUI banner is redrawn as ASCII art of the same mark. The voice-call avatar
  is deliberately untouched.

### Patch Changes

- da11bd0: Retone the desktop palette away from the candy brand, and pin contrast in CI.

  The palette led with hot pink (`#ec4899`) for every CTA, send button and focus ring, bright cyan for the accent, and pink gradients. That reads as a consumer toy in a room where the app is being evaluated for a fleet. Primary becomes a deep muted blue, the accent a desaturated teal, decorative purple and pink fold into the same family, and the status hues are toned down without losing their meaning.

  Dark mode no longer inherits the accents. The light primary is chosen to carry white text on a near-white surface, and that same ink is close to invisible on a near-black canvas, so each accent now has an explicit dark counterpart lifted into the readable range.

  A palette change is otherwise unverifiable by CI: nothing fails when colours become unreadable. New tests compute WCAG contrast for the pairings that matter in both themes, which caught a pre-existing defect: dim text sat at 2.56:1 on white, below the 3:1 large-text floor. It is darkened to 3.36:1.

  Colours are still declared in two places (the desktop stylesheet is the source of truth, design-tokens mirrors it) and the existing parity test keeps them honest.

- Updated dependencies [ae16897]
- Updated dependencies [d9ae119]
- Updated dependencies [8c41d00]
- Updated dependencies [950c1bb]
- Updated dependencies [5763f92]
- Updated dependencies [6d8fdcd]
- Updated dependencies [220673e]
- Updated dependencies [57d157c]
- Updated dependencies [ff64a0e]
- Updated dependencies [3b7d350]
- Updated dependencies [9e35a56]
- Updated dependencies [b25850c]
- Updated dependencies [63b1df5]
- Updated dependencies [5a977cc]
- Updated dependencies [3dfc2f3]
- Updated dependencies [779f644]
- Updated dependencies [68f7e20]
- Updated dependencies [e52e2ed]
- Updated dependencies [e52e2ed]
- Updated dependencies [5763f92]
- Updated dependencies [dfb644a]
- Updated dependencies [06e81f8]
- Updated dependencies [acfe644]
- Updated dependencies [220673e]
  - @moxxy/cli@0.34.0
  - @moxxy/sdk@0.34.0
  - @moxxy/plugin-stt-whisper-codex@0.34.0
  - @moxxy/client-core@0.13.14
  - @moxxy/desktop-host@0.14.5
  - @moxxy/plugin-channel-mobile@0.34.0
  - @moxxy/runner@0.2.39
  - @moxxy/chat-model@0.3.25
  - @moxxy/client-platform-web@0.1.53
  - @moxxy/desktop-ipc-contract@0.14.10
  - @moxxy/ipc-server-ws@0.1.52
  - @moxxy/plugin-vault@0.34.0
  - @moxxy/workflows-builder@0.1.36

## 0.31.0

### Minor Changes

- b7d2f10: Add a desktop-only Voice Mode with bilingual streaming Local Piper playback, pause-safe voice activity detection, barge-in, resilient offline-voice onboarding, uninterrupted call handoff between chat and Focus Mode, and privacy-safe microphone mute/resume that keeps the hidden audio owner realtime without reacquiring the active stream. Refresh Focus Mode with the animated Moxxy persona, current-task and timed-reply bubbles, and a compact latest-turn mini chat with attachments, Markdown, multiline input, and visible queued turns.

### Patch Changes

- Updated dependencies [b7d2f10]
- Updated dependencies [651449e]
- Updated dependencies [b241085]
  - @moxxy/cli@0.33.0
  - @moxxy/sdk@0.33.0
  - @moxxy/chat-model@0.3.24
  - @moxxy/client-core@0.13.13
  - @moxxy/client-platform-web@0.1.52
  - @moxxy/desktop-host@0.14.4
  - @moxxy/desktop-ipc-contract@0.14.9
  - @moxxy/ipc-server-ws@0.1.51
  - @moxxy/plugin-channel-mobile@0.33.0
  - @moxxy/plugin-stt-whisper-codex@0.33.0
  - @moxxy/plugin-vault@0.33.0
  - @moxxy/runner@0.2.38
  - @moxxy/workflows-builder@0.1.35

## 0.30.0

### Minor Changes

- 80823f7: Redesign tool and skill activity as compact expandable traces with live shimmer feedback.

### Patch Changes

- Updated dependencies [3b0c14a]
- Updated dependencies [80823f7]
  - @moxxy/sdk@0.32.0
  - @moxxy/cli@0.32.0
  - @moxxy/chat-model@0.3.23
  - @moxxy/client-core@0.13.12
  - @moxxy/client-platform-web@0.1.51
  - @moxxy/desktop-host@0.14.3
  - @moxxy/desktop-ipc-contract@0.14.8
  - @moxxy/ipc-server-ws@0.1.50
  - @moxxy/plugin-channel-mobile@0.32.0
  - @moxxy/plugin-stt-whisper-codex@0.32.0
  - @moxxy/plugin-vault@0.32.0
  - @moxxy/runner@0.2.37
  - @moxxy/workflows-builder@0.1.34

## 0.29.3

### Patch Changes

- Updated dependencies [8bb26b1]
- Updated dependencies [43926ab]
- Updated dependencies [f4ae185]
- Updated dependencies [a85866c]
- Updated dependencies [bba28c1]
  - @moxxy/sdk@0.31.0
  - @moxxy/cli@0.31.0
  - @moxxy/chat-model@0.3.22
  - @moxxy/client-core@0.13.11
  - @moxxy/client-platform-web@0.1.50
  - @moxxy/desktop-host@0.14.2
  - @moxxy/desktop-ipc-contract@0.14.7
  - @moxxy/ipc-server-ws@0.1.49
  - @moxxy/plugin-channel-mobile@0.31.0
  - @moxxy/plugin-stt-whisper-codex@0.31.0
  - @moxxy/plugin-vault@0.31.0
  - @moxxy/runner@0.2.36
  - @moxxy/workflows-builder@0.1.33

## 0.29.2

### Patch Changes

- Updated dependencies [c124a15]
  - @moxxy/cli@0.30.0
  - @moxxy/sdk@0.30.0
  - @moxxy/plugin-stt-whisper-codex@0.30.0
  - @moxxy/chat-model@0.3.21
  - @moxxy/client-core@0.13.10
  - @moxxy/client-platform-web@0.1.49
  - @moxxy/desktop-host@0.14.1
  - @moxxy/desktop-ipc-contract@0.14.6
  - @moxxy/ipc-server-ws@0.1.48
  - @moxxy/plugin-channel-mobile@0.30.0
  - @moxxy/plugin-vault@0.30.0
  - @moxxy/runner@0.2.35
  - @moxxy/workflows-builder@0.1.32

## 0.29.1

### Patch Changes

- 2d085b2: Replace non-null assertions (`x!`) and deep optional chains (`a?.b?.c`) with
  guard clauses across the desktop-group packages, per the "Guard, don't chain"
  rule. Behaviour is preserved: silent-absence paths keep their early return /
  single-level `?.` / fallback, while accesses that are impossible-by-construction
  (in-bounds loop indices, mandatory regex capture groups, class invariants,
  checked preconditions) now fail loudly at the assumption site via
  `assertDefined`/`invariant` instead of a cryptic downstream `undefined`.

  Browser-bundled code (`@moxxy/chat-model` and the desktop renderer) uses a small
  dependency-free local guard helper rather than importing the helpers from the
  `@moxxy/sdk` root barrel, which transitively pulls Node-only modules (`node:fs`)
  and cannot be bundled for the browser.

- Updated dependencies [f837396]
- Updated dependencies [6546a06]
- Updated dependencies [2d085b2]
- Updated dependencies [ea24f82]
- Updated dependencies [d99087f]
- Updated dependencies [f360bf6]
  - @moxxy/workflows-builder@0.1.31
  - @moxxy/client-core@0.13.9
  - @moxxy/client-platform-web@0.1.48
  - @moxxy/design-tokens@0.2.1
  - @moxxy/ipc-server-ws@0.1.47
  - @moxxy/plugin-channel-mobile@0.29.0
  - @moxxy/anonymizer@0.1.1
  - @moxxy/chat-model@0.3.20
  - @moxxy/desktop-host@0.14.0
  - @moxxy/desktop-ipc-contract@0.14.5
  - @moxxy/plugin-stt-whisper-codex@0.29.0
  - @moxxy/sdk@0.29.0
  - @moxxy/cli@0.29.0
  - @moxxy/plugin-vault@0.29.0
  - @moxxy/runner@0.2.34

## 0.29.0

### Minor Changes

- 2da5496: feat(desktop): route the mic through the runner's active transcriber (local STT) with Codex fallback

  The desktop microphone was hardwired to the in-process Codex cloud transcriber.
  It now prefers the RUNNER's active transcriber — a runner-side STT plugin such
  as the local Whisper `@moxxy/plugin-stt-local` — so with that plugin installed
  and active the desktop mic transcribes **fully offline**. Without it, behavior
  is byte-identical to before.

  - `session.transcribe` (desktop-host IPC) tries the runner's active transcriber
    first via the existing `Transcribe` runner RPC (`RemoteSession.transcribers.
tryGetActive()`, mirroring how `session.synthesize` routes TTS). It falls back
    to the in-process Codex transcriber only when the runner reports **no active
    transcriber**. An error from a _present-but-failing_ runner transcriber (a
    broken local model) surfaces to the user instead of silently falling through
    to the cloud — "none active" and "failed" are distinguished.
  - `session.hasTranscriber` (the mic-affordance gate) is now true when EITHER the
    runner reports an active transcriber (read off the existing
    `SessionInfo.activeTranscriber` snapshot — no new RPC) OR the Codex OAuth vault
    probe passes. Keyed on the ACTIVE transcriber so it stays in lockstep with the
    transcribe routing.
  - `session.transcribe` gains an optional `workspaceId` (like `session.synthesize`)
    so a background workspace's mic targets the right runner; the renderer is
    unchanged and defaults to the active workspace.

  No runner-protocol change: the `Transcribe` RPC, its handler, and the
  `RemoteSession` transcriber proxy already existed and are unchanged, so
  `RUNNER_PROTOCOL_VERSION` is not bumped. The mic capture's `audio/x-moxxy-pcm16-
24khz` (PCM16 24 kHz) mimeType flows through to whichever transcriber unchanged.

### Patch Changes

- 3fa16fe: Fix the plugins-seed bundling script on Windows: resolve the repo root via `fileURLToPath` (the `url.pathname` form produced a doubled drive letter, `D:\D:\a\...`, crashing the desktop release job) and spawn pnpm/npm through the shell so their `.cmd` shims work on Windows runners.
- 6c0af71: Tech-debt backlog cleanup pass.

  - CLI: new `moxxy channels rotate-token <name>` verb wrapping the SDK-only `rotateChannelToken` (SECURITY.md's hardening checklist recommended rotation but nothing exposed it).
  - CLI: standalone `moxxy mobile` now stamps `MOXXY_SESSION_SOURCE=mobile` (via a declared `sessionSource` on the channel def) so the empty pre-first-prompt session is no longer mis-stamped `tui` and dropped from the mobile list.
  - SDK: `resolveModelContext` no longer SILENTLY falls back to the first model descriptor on an unrecognized model id — it emits a one-shot `console.warn` (deduped per provider/requested-id/fallback-id) so a wrong context-window calibration is observable.
  - Desktop: compile-time partition of the app-bridge method sets (`RENDERER_DISPATCHED_METHODS` vs the host `BridgeServices` map) so a mis-/un-classified method is now a `tsc` error rather than a runtime-test-only check.
  - Desktop: the keyless `local` provider no longer prompts for a non-existent API key in the Configure sheet.
  - Desktop: stop Vite emitting a ~21 MB orphan ONNX-Runtime wasm into `dist/assets/` on every bundle (the runtime loads ORT from `/ort/`; the emitted copy was dead); the real anonymizer wasm is untouched.
  - Desktop: added a drift guard that fails if the hand-mirrored channel catalog diverges from each plugin's `ChannelDef.config`.

- Updated dependencies [2da5496]
- Updated dependencies [6c0af71]
  - @moxxy/desktop-host@0.13.2
  - @moxxy/desktop-ipc-contract@0.14.4
  - @moxxy/cli@0.28.1
  - @moxxy/sdk@0.28.1
  - @moxxy/client-core@0.13.8
  - @moxxy/ipc-server-ws@0.1.46
  - @moxxy/plugin-channel-mobile@0.28.1
  - @moxxy/chat-model@0.3.19
  - @moxxy/client-platform-web@0.1.47
  - @moxxy/plugin-stt-whisper-codex@0.28.1
  - @moxxy/plugin-vault@0.28.1
  - @moxxy/runner@0.2.33
  - @moxxy/workflows-builder@0.1.30

## 0.28.1

### Patch Changes

- 3e4b2b4: Goal mode refactor: deliver the outcome, then get out of the way. Goal runs are now guardrail-free — no iteration cap, no token budget, and a stuck-loop trip steers the model with a nudge instead of killing the run (the only terminals are goal_complete, goal_abandon, an idle stall, user abort, or a genuinely fatal error). Goal mode is also one-shot (`ModeDef.transient`): it arms per objective, hands the session back to the previous mode when the goal concludes, is never persisted as the boot/category default, and channels no longer flip session-wide yolo/auto-approve (the run auto-approves via its own scoped resolver). Also fixes the shared ReAct loop's checkpoint injection budget to be per idle-episode, so long autonomous runs no longer die on their Nth spread-out idle round. SDK additions: `emitRequestsAndNudgeOnStuck`, `stuck.action: 'nudge'` on `runReactLoop`, `StuckLoopDetector.reset()`, `ModeDef.transient`, `ModeContext.previousModeName`.
- Updated dependencies [3e4b2b4]
- Updated dependencies [e4e2941]
- Updated dependencies [3bf5b52]
  - @moxxy/sdk@0.28.0
  - @moxxy/cli@0.28.0
  - @moxxy/chat-model@0.3.18
  - @moxxy/client-core@0.13.7
  - @moxxy/client-platform-web@0.1.46
  - @moxxy/desktop-host@0.13.1
  - @moxxy/desktop-ipc-contract@0.14.3
  - @moxxy/ipc-server-ws@0.1.45
  - @moxxy/plugin-channel-mobile@0.28.0
  - @moxxy/plugin-stt-whisper-codex@0.28.0
  - @moxxy/plugin-vault@0.28.0
  - @moxxy/runner@0.2.32
  - @moxxy/workflows-builder@0.1.29

## 0.28.0

### Minor Changes

- a4691d9: Desktop plugins seed: the packaged app now bundles a ready-to-copy npm tree
  of the on-demand first-party plugins (API-key providers + the slim-wave
  unbundled set) and copies it into `~/.moxxy/plugins` on first launch —
  an OFFLINE first run with no npm and no network, while the CLI binary stays
  slim. Idempotent: never overwrites a user-updated install; merges the seed's
  dependency ledger into the target manifest so later `npm install --save`
  runs keep working. Assembled at build time from local pnpm-pack tarballs
  (including the sdk/core closure), so the desktop build does not depend on
  the same release's npm publish having landed.

### Patch Changes

- 6460cc6: The slim wave's last unbundle: `@moxxy/plugin-memory` moves out of the CLI
  binary as ONE merged plugin (long-term store + memory tools + the tfidf
  embedder + memory_consolidate and its nudge hooks — the two-plugins-in-one-
  package blocker is gone). The store's embedder now resolves lazily from the
  new core-published `embedders` service instead of a bootstrap closure.
  Installs on demand / rides the desktop seed; without it, `moxxy doctor`
  reports a warn ("memory plugin not installed") instead of failing and
  recall degrades exactly as before. The `@moxxy/memory-consolidate` ledger
  key is gone (clean-slate) — enable/disable the one package instead.
- fa3922e: Slim wave, batches 3+4: `@moxxy/plugin-browser`, `@moxxy/plugin-terminal`
  and `@moxxy/plugin-channel-web` move out of the CLI binary and install on
  demand (all three are in the desktop plugins-seed, so desktop surfaces keep
  working offline). The CLI's `dist/` drops the Playwright `sidecar.js` entry
  and the copied web frontend — a standalone browser install resolves its own
  `dist/sidecar.js`, and the web channel serves its own `dist/public` next to
  its module. `node-pty` moves from the CLI's optionalDependencies into
  plugin-terminal's own (piped-shell fallback without it).
  `@moxxy/plugin-tunnel-proxy` + `@moxxy/e2e` flip public as web's dependency
  closure; `@moxxy/e2e` joins the fixed changeset group so pinned installs
  resolve from their first release.
- 502acf0: Slim wave, final batches: the whisper STT pair, the Telegram + Slack
  channels, provider-admin and mcp move out of the CLI binary — all seeded
  into the desktop (voice, Settings panels and Apps→Channels keep working
  offline) and installable on demand everywhere else. `moxxy telegram` /
  `moxxy channels start slack` on a slim install print the exact install
  command instead of "unknown command". `@moxxy/config` flips public as the
  channels' dependency closure. The kernel is now the plan's target set: the
  TUI, built-in tools, default mode, context floors, vault, plugins-admin,
  commands, memory, the two OAuth providers, and the dormant daemons.
- Updated dependencies [03e5f87]
- Updated dependencies [f783303]
- Updated dependencies [a4691d9]
- Updated dependencies [e791484]
- Updated dependencies [49b1d73]
- Updated dependencies [6460cc6]
- Updated dependencies [3b27404]
- Updated dependencies [0b6f40e]
- Updated dependencies [2cff46b]
- Updated dependencies [e5ea7e6]
- Updated dependencies [2cef8e1]
- Updated dependencies [720c955]
- Updated dependencies [98f545c]
- Updated dependencies [ee2967d]
- Updated dependencies [2a35357]
- Updated dependencies [67a3387]
- Updated dependencies [6f0e6fb]
- Updated dependencies [b2a5fba]
- Updated dependencies [fa3922e]
- Updated dependencies [502acf0]
- Updated dependencies [4c605fc]
- Updated dependencies [be28d55]
  - @moxxy/plugin-vault@0.27.0
  - @moxxy/cli@0.27.0
  - @moxxy/desktop-host@0.13.0
  - @moxxy/sdk@0.27.0
  - @moxxy/runner@0.2.31
  - @moxxy/desktop-ipc-contract@0.14.2
  - @moxxy/plugin-stt-whisper-codex@0.27.0
  - @moxxy/plugin-channel-mobile@0.27.0
  - @moxxy/chat-model@0.3.17
  - @moxxy/client-core@0.13.6
  - @moxxy/client-platform-web@0.1.45
  - @moxxy/ipc-server-ws@0.1.44
  - @moxxy/workflows-builder@0.1.28

## 0.27.1

### Patch Changes

- 3c0dcfb: Add pasted-image attachments, pannable previews, and remembered mini-chat sizing to Focus Mode.
- Updated dependencies [8c70f3c]
- Updated dependencies [8c70f3c]
- Updated dependencies [04738aa]
- Updated dependencies [ce56ef6]
- Updated dependencies [386e526]
- Updated dependencies [386e526]
  - @moxxy/sdk@0.26.0
  - @moxxy/cli@0.26.0
  - @moxxy/chat-model@0.3.16
  - @moxxy/client-core@0.13.5
  - @moxxy/client-platform-web@0.1.44
  - @moxxy/desktop-host@0.12.1
  - @moxxy/desktop-ipc-contract@0.14.1
  - @moxxy/ipc-server-ws@0.1.43
  - @moxxy/plugin-channel-mobile@0.26.0
  - @moxxy/plugin-stt-whisper-codex@0.26.0
  - @moxxy/plugin-vault@0.26.0
  - @moxxy/runner@0.2.30
  - @moxxy/workflows-builder@0.1.27

## 0.27.0

### Minor Changes

- f346b38: Make collaboration a fully separate feature that never touches your chats or their sessions.

  Previously `/collab` (and the desktop Collaborate tab) ran the coordinator **inside the active chat session** — it flipped that session's mode to `collaborative` and streamed the whole team's activity into the chat's own event log, so a collaboration polluted the chat thread and its transcript.

  Now the coordinator runs on its **own dedicated runner** — a new internal `moxxy collab` command that boots its own headless Session + runner socket, hosts the collab hub, and spawns the architect/implementer team exactly as before.

  - **Desktop:** the Collaborate panel supervises that coordinator (`CollabSupervisor`) and drives it over a dedicated `collab.*` IPC surface + `collab.event` / `collab.approval` broadcasts (a private `useCollab` hook, not `useChat`). The roster-approval checkpoint is answered inline in the panel.
  - **TUI:** `/collab <goal>` re-points the terminal onto the coordinator's own session (via the same in-place switch `/sessions` uses) and auto-submits the goal there — the roster approval and the live `◆ collab` block render as usual, but on the coordinator's session, not your chat. Bare `/collab` attaches to a running collaboration to view it; `/sessions` returns you to chat while the collaboration keeps running.

  Either way, a collaboration is entirely decoupled from every chat session — no mode-switch, no events in a chat's thread. The roster-approval checkpoint (the one human-in-the-loop gate) is preserved because the attaching UI drives the goal turn, so the coordinator's approval is forwarded to it. The single-flight lock now also records the coordinator's runner socket so a UI can discover and attach to a running coordinator (including one started elsewhere).

### Patch Changes

- dc343bd: Fix Codex `gpt-5.5` / `gpt-5.4` advertising a 1,000,000-token context window when the ChatGPT-plan Codex backend only serves ~400k for these gpt-5-family models. The inflated window pushed the proactive compactor's `estimatedTokens > 0.75 * contextWindow` gate out to ~750k — unreachable before the backend rejected the request — so long sessions always fell through to the reactive compact-on-overflow retry ("context window exceeded — compacted older turns, retrying") instead of compacting cleanly ahead of the limit. Set both to `400_000`, matching the rest of the Codex catalog, so the proactive compactor trips before overflow.
- eb04333: Recover the initial desktop session when its startup connection event is missed.
- eb04333: Keep the Focus Mode tile visible across macOS Spaces on the first toggle after launch.
- 1162b84: Add desktop chat image preview modals for pending and historical image attachments.
- eb04333: Hydrate resumed session metadata from JSONL history so workspace titles do not fall back to New session.
- Updated dependencies [dc343bd]
- Updated dependencies [f346b38]
- Updated dependencies [eb04333]
  - @moxxy/cli@0.25.0
  - @moxxy/desktop-ipc-contract@0.14.0
  - @moxxy/desktop-host@0.12.0
  - @moxxy/plugin-stt-whisper-codex@0.0.38
  - @moxxy/client-core@0.13.4
  - @moxxy/ipc-server-ws@0.1.42
  - @moxxy/plugin-channel-mobile@0.2.14
  - @moxxy/client-platform-web@0.1.43
  - @moxxy/sdk@0.25.0
  - @moxxy/chat-model@0.3.15
  - @moxxy/plugin-vault@0.0.38
  - @moxxy/runner@0.2.29
  - @moxxy/workflows-builder@0.1.26

## 0.26.1

### Patch Changes

- 8df816a: Fix: the Telegram connect step in the desktop Channels panel could stay stuck on "Connecting…" and never show the QR. The dedicated channel runner could be wedged before it published its status file in three independent ways, now all closed:

  - A desktop-spawned channel runner now opts out of the co-attached web surface (`MOXXY_NO_WEB_SURFACE`, mirroring `moxxy serve`). Without it a remote channel (Telegram) opened a proxy tunnel during startup — _before_ the status write — so a slow/unreachable relay blocked it indefinitely; it also raced the fixed web port (4040) with `serve` and other channel runners.
  - The dedicated runner writes its status file _before_ the optional web-surface co-attach, so its readiness/connect value is published independently of that tunnel.
  - The up-front `getMe` (which resolves the `t.me` link) is now bounded by a timeout, so a slow/unreachable Telegram can't wedge `start()` — the channel comes up (and pairing still works) even when the link can't be resolved.

- Updated dependencies [8df816a]
  - @moxxy/cli@0.24.1
  - @moxxy/sdk@0.24.1
  - @moxxy/chat-model@0.3.14
  - @moxxy/client-core@0.13.3
  - @moxxy/client-platform-web@0.1.42
  - @moxxy/desktop-host@0.11.3
  - @moxxy/desktop-ipc-contract@0.13.3
  - @moxxy/ipc-server-ws@0.1.41
  - @moxxy/plugin-channel-mobile@0.2.13
  - @moxxy/plugin-stt-whisper-codex@0.0.37
  - @moxxy/plugin-vault@0.0.37
  - @moxxy/runner@0.2.28
  - @moxxy/workflows-builder@0.1.25

## 0.26.0

### Minor Changes

- f71c8bd: Telegram chat pairing now works from the desktop, via a single QR mechanism used everywhere.

  Previously, starting Telegram from the desktop Channels panel errored with "No Telegram chat is paired yet" — the channel refused to start unpaired and the only pairing path was the TTY-only paste-a-code flow. Now, when unpaired, Telegram opens a host-issued pairing window: it mints a one-time code, publishes a `t.me/<bot>?start=<code>` deep link as its connect value, and the panel renders it as a QR. The user scans → taps **START** in Telegram (or sends the 6 digits) and the chat pairs — zero typing — after which the panel shows "✓ Connected".

  This is the **single** pairing mechanism everywhere: `moxxy channels telegram pair` now renders the same QR in the terminal (and waits for the scan) instead of the old bot-DMs-a-code / paste-in-the-terminal flow, which is removed.

  New SDK surface: `Channel.connected` and `ChannelHandle.onConnectChange`, plus a `connected` field on the channel status file, so a dedicated-runner host can swap the QR for "Connected" live.

### Patch Changes

- 50c4078: Keep the Focus Mode tile at its pre-open position when collapsing back from the mini chat.
- Updated dependencies [f71c8bd]
  - @moxxy/sdk@0.24.0
  - @moxxy/cli@0.24.0
  - @moxxy/chat-model@0.3.13
  - @moxxy/client-core@0.13.2
  - @moxxy/client-platform-web@0.1.41
  - @moxxy/desktop-host@0.11.2
  - @moxxy/desktop-ipc-contract@0.13.2
  - @moxxy/ipc-server-ws@0.1.40
  - @moxxy/plugin-channel-mobile@0.2.12
  - @moxxy/plugin-stt-whisper-codex@0.0.36
  - @moxxy/plugin-vault@0.0.36
  - @moxxy/runner@0.2.27
  - @moxxy/workflows-builder@0.1.24

## 0.25.0

### Minor Changes

- aec6e0e: Declarative per-channel "connect step" in the desktop Channels panel. A channel now declares how its post-start "connect the other side" affordance is presented (`ChannelConnectStep` on `ChannelConfigDescriptor`: `kind: 'qr' | 'url' | 'instructions'`), and the desktop renders it uniformly — no per-channel UI code.

  Telegram is the first consumer: on start it resolves its bot's `@username` (grammy `getMe`) and publishes a `https://t.me/<bot>` link through the existing `requestUrl` status spine, which the panel shows as a **QR + "Open in Telegram"** link. Slack's Request URL folds into the same mechanism (`kind: 'url'`). The QR renderer is shared between the Mobile gateway and the Channels panel.

### Patch Changes

- Updated dependencies [aec6e0e]
  - @moxxy/sdk@0.23.0
  - @moxxy/chat-model@0.3.12
  - @moxxy/cli@0.23.0
  - @moxxy/client-core@0.13.1
  - @moxxy/client-platform-web@0.1.40
  - @moxxy/desktop-host@0.11.1
  - @moxxy/desktop-ipc-contract@0.13.1
  - @moxxy/ipc-server-ws@0.1.39
  - @moxxy/plugin-channel-mobile@0.2.11
  - @moxxy/plugin-stt-whisper-codex@0.0.35
  - @moxxy/plugin-vault@0.0.35
  - @moxxy/runner@0.2.26
  - @moxxy/workflows-builder@0.1.23

## 0.24.5

### Patch Changes

- f980349: Run Slack & Telegram channels from the desktop, each on its own dedicated runner.

  - **Apps → Channels** (new sub-tab): per channel, enter its secrets (stored in
    the vault), Start/Stop its dedicated-runner subprocess, and — for Slack — copy
    the public Request URL to paste into the Slack app once its proxy tunnel opens.
    The channel runs as a separate isolated session, so its conversation is
    intentionally not shown in the workspace sidebar; the panel manages the runner.
  - New IPC: `channels.list` / `channels.saveConfig` / `channels.start` /
    `channels.stop` + a `channels.status` event (host-only — NOT remote-reachable).
    A `ChannelSupervisor` in `@moxxy/desktop-host` spawns `moxxy <channel>` with
    `MOXXY_DEDICATED_RUNNER=1`, supervises it, and reads the channel's status file
    for the Request URL. Secrets are written to the same in-process vault the runner
    reads, keyed by the names each channel plugin uses (a small static catalog).
  - A dedicated channel runner now publishes a tiny status file
    (`~/.moxxy/channel-<name>.status.json`) with its pid + public ingest URL while
    running, removed on shutdown — so a supervisor can observe it without the runner
    protocol. New `@moxxy/sdk/server` helpers (`writeChannelStatus` /
    `readChannelStatus` / `clearChannelStatus`) + an optional `Channel.requestUrl`
    getter back this.

- fb0dba0: Fix Focus Mode toggling, fullscreen support, collapsed tile dragging and shaping, inactive reply previews, Focus Mode permission prompts, theme-aware Focus Mode colors, and add a labelled in-app toolbar toggle.
- Updated dependencies [48542df]
- Updated dependencies [f980349]
- Updated dependencies [1dc1697]
- Updated dependencies [069cd0e]
  - @moxxy/sdk@0.22.0
  - @moxxy/cli@0.22.0
  - @moxxy/desktop-ipc-contract@0.13.0
  - @moxxy/desktop-host@0.11.0
  - @moxxy/client-core@0.13.0
  - @moxxy/chat-model@0.3.11
  - @moxxy/client-platform-web@0.1.39
  - @moxxy/ipc-server-ws@0.1.38
  - @moxxy/plugin-channel-mobile@0.2.10
  - @moxxy/plugin-stt-whisper-codex@0.0.34
  - @moxxy/plugin-vault@0.0.34
  - @moxxy/runner@0.2.25
  - @moxxy/workflows-builder@0.1.22

## 0.24.4

### Patch Changes

- 5449862: fix(desktop): provision API-key providers on demand during onboarding

  The slim-kernel redesign stopped bundling API-key providers (anthropic, openai,
  …) into the CLI — they install on demand from npm. But the desktop's onboarding
  had no install step: picking the default `anthropic` (or any API-key provider)
  saved the key, then `setActive` threw "Provider not registered" and the
  onboarding / provider-recovery gate looped forever. Only the two bundled OAuth
  providers (claude-code, openai-codex) yielded a working desktop.

  Onboarding now runs the CLI's headless provisioner — a new
  `onboarding.provisionProvider` IPC that shells out to `moxxy provision <slug>`
  (the key was already stored via `saveProviderKey`) to install + enable the
  package and write `plugins.provider.default`, then restarts the runner so it
  discovers the freshly-installed package and its boot activation makes the
  provider active. OAuth providers keep their bundled `setProvider` path.

- Updated dependencies [1a7e4c3]
- Updated dependencies [2cf7695]
  - @moxxy/cli@0.21.1
  - @moxxy/sdk@0.21.1
  - @moxxy/chat-model@0.3.10
  - @moxxy/client-core@0.12.3
  - @moxxy/client-platform-web@0.1.38
  - @moxxy/desktop-host@0.10.5
  - @moxxy/desktop-ipc-contract@0.12.3
  - @moxxy/ipc-server-ws@0.1.37
  - @moxxy/plugin-channel-mobile@0.2.9
  - @moxxy/plugin-stt-whisper-codex@0.0.33
  - @moxxy/plugin-vault@0.0.33
  - @moxxy/runner@0.2.24
  - @moxxy/workflows-builder@0.1.21

## 0.24.3

### Patch Changes

- Updated dependencies [074f845]
- Updated dependencies [05df794]
- Updated dependencies [e7b6853]
- Updated dependencies [5c943a3]
- Updated dependencies [3a4b604]
- Updated dependencies [d924a73]
  - @moxxy/sdk@0.21.0
  - @moxxy/cli@0.21.0
  - @moxxy/chat-model@0.3.9
  - @moxxy/client-core@0.12.2
  - @moxxy/client-platform-web@0.1.37
  - @moxxy/desktop-host@0.10.4
  - @moxxy/desktop-ipc-contract@0.12.2
  - @moxxy/ipc-server-ws@0.1.36
  - @moxxy/plugin-channel-mobile@0.2.8
  - @moxxy/plugin-stt-whisper-codex@0.0.32
  - @moxxy/plugin-vault@0.0.32
  - @moxxy/runner@0.2.23
  - @moxxy/workflows-builder@0.1.20

## 0.24.2

### Patch Changes

- Updated dependencies [2ccd62e]
- Updated dependencies [9bff8a1]
- Updated dependencies [497e9a1]
- Updated dependencies [08e9eb2]
- Updated dependencies [bddaa83]
- Updated dependencies [e3491a9]
- Updated dependencies [5c1c334]
- Updated dependencies [238e434]
- Updated dependencies [15299d8]
- Updated dependencies [2ccd62e]
- Updated dependencies [d643573]
  - @moxxy/sdk@0.20.0
  - @moxxy/cli@0.16.0
  - @moxxy/chat-model@0.3.8
  - @moxxy/client-core@0.12.1
  - @moxxy/client-platform-web@0.1.36
  - @moxxy/desktop-host@0.10.3
  - @moxxy/desktop-ipc-contract@0.12.1
  - @moxxy/ipc-server-ws@0.1.35
  - @moxxy/plugin-channel-mobile@0.2.7
  - @moxxy/plugin-stt-whisper-codex@0.0.31
  - @moxxy/plugin-vault@0.0.31
  - @moxxy/runner@0.2.22
  - @moxxy/workflows-builder@0.1.19

## 0.24.1

### Patch Changes

- d573742: Desktop: show context usage at a glance on the composer's model control.

  - The borderless **model label** (e.g. `gpt-5.5 ▾`) now carries a hair-thin context-window meter directly beneath it — a tiny fill bar plus a tabular percentage that color-ramps to amber (≥60%) and red (≥85%) as the window fills, so current context usage is visible without opening the panel. It appears as soon as the active model's context window is known and stays in sync with the full meter inside **Model & context**.
  - In the **Model & context** panel, **Prompt composition** is now a collapsible section, collapsed by default. The header keeps its `N calls · … prompt` teaser and gains a disclosure caret; expanding it reveals the cache-read / fresh-input / cache-write breakdown, cache-hit/savings line, and the per-call sparkline.

## 0.24.0

### Minor Changes

- 08f927a: feat: pick which session ambient triggers run in + a compact trigger marker

  Ambient triggers (webhooks, schedules, workflows) used to fire on whichever
  session **created** them, and the synthesized prompt — often a large block
  carrying an untrusted webhook payload — rendered as a giant user bubble. Two
  changes:

  **Pick the target session.** Each trigger can now be pinned to a chosen session
  (where its run executes _and_ displays), decoupled from who created it:

  - `webhook_create` / `schedule_create` take an optional `targetSessionId`
    (defaulting to the creating session), and `webhook_update` /
    `schedule_set_target` reassign it. These map onto the existing
    `ownerSessionId` routing key, so the webhook queue/drain and the scheduler
    owner-gate already deliver to the right runner — no routing change.
  - Workflows gained a top-level `targetSessionId`. Scheduled workflows stamp it
    onto their scheduler mirror row (reusing the owner-gate); `fileChanged` is
    watched only by the target runner; a cross-session `afterWorkflow` dependent
    is skipped with a warning (the completion event is in-process to the parent's
    runner). The visual builder preserves the field across a round-trip.
  - Desktop: the Webhooks / Schedules / Workflows panels and the workflow builder
    gain a session picker (new `*.setTargetSession` IPC commands), and each
    summary surfaces the resolved target-session name.

  **Compact trigger marker.** A fired trigger now renders as a one-line,
  expandable chip ("Webhook received · github-issues", "Schedule fired · daily",
  "Workflow ran · digest") instead of the raw prompt — click to reveal the full
  payload. The prompt still lives in the model's context (security fences intact);
  only the display changes (new optional `origin` on the `user_prompt` event,
  threaded from the fired turn via `RunTurnOptions.origin`).

  Unset everywhere preserves today's behavior; single-process CLI/TUI is
  unaffected.

### Patch Changes

- Updated dependencies [08f927a]
  - @moxxy/sdk@0.19.0
  - @moxxy/desktop-ipc-contract@0.12.0
  - @moxxy/client-core@0.12.0
  - @moxxy/workflows-builder@0.1.18
  - @moxxy/desktop-host@0.10.2
  - @moxxy/plugin-channel-mobile@0.2.6
  - @moxxy/cli@0.15.1
  - @moxxy/chat-model@0.3.7
  - @moxxy/client-platform-web@0.1.35
  - @moxxy/ipc-server-ws@0.1.34
  - @moxxy/plugin-stt-whisper-codex@0.0.30
  - @moxxy/plugin-vault@0.0.30
  - @moxxy/runner@0.2.21

## 0.23.1

### Patch Changes

- 4c9a621: fix(desktop): app failed to start after the Apps Webhooks panel (#338)

  #338 registered the webhooks IPC with a static top-level
  `import … from '@moxxy/plugin-webhooks'` in `@moxxy/desktop-host`, which is
  bundled into the Electron main entry (`BUNDLED_WORKSPACE_DEPS`). That dragged
  the webhooks plugin's proxy/E2E stack and, transitively, `ulid` into the main
  entry's eager module graph, reordering ESM init so `ulid` initialised before
  electron-vite's injected `require` shim. `ulid` then threw "secure crypto
  unusable, insecure Math.random not allowed" at boot, so the updated bundle
  (0.23.0) load-errored and fell back to the floor — the identical regression the
  0.22.3 mobile-proxy fix addressed.

  Fix: defer the webhooks plugin to a lazy `import()` inside the IPC handlers
  (only the erased `import type` stays static), so the proxy/E2E stack + `ulid`
  load on the first `webhooks.*` call — post `app.whenReady`, out of the startup
  path. App startup is restored; the Webhooks panel is unchanged.

- Updated dependencies [4c9a621]
  - @moxxy/desktop-host@0.10.1

## 0.23.0

### Minor Changes

- c4b7f1c: Desktop: declutter the composer toolbar and turn Apps into the ambient-automation hub.

  **Composer toolbar**

  - **Mode** moves into the `+` overflow as a disclosure submenu (`Mode: default ▸` → the mode list, active one checked), so it no longer takes a top-level chip.
  - **Model** moves to the right of the toolbar as a quiet, borderless label (the active model name, provider as fallback) instead of a chip button. Clicking it opens a combined **Model & context** panel — the provider/model picker on top, the context-window usage + one-click compaction below — replacing the separate model chip and context meter.

  **Top navigation + Apps**

  - The top-level switcher is now **Chat · Collaborate · Apps** — the separate **Actions** tab is gone; its Workflows / Schedules / Webhooks grouping moves into Apps.
  - The **Apps** view keeps the installable-app gallery as its landing and gains a right-aligned sub-nav: **Workflows · Schedules · Webhooks**. Each chip swaps the body to that surface; re-clicking the active chip returns to the gallery.
    - Workflows / Schedules reuse the existing embedded panels.
    - **Webhooks** is upgraded from the previous stage-1 placeholder (which only listed webhook-triggered workflows) to a real panel backed by new host-only `webhooks.list` / `webhooks.setEnabled` / `webhooks.delete` IPC, which read the shared webhooks store directly (so triggers created from chat appear) with verification secrets redacted at the boundary.

### Patch Changes

- Updated dependencies [c4b7f1c]
  - @moxxy/desktop-ipc-contract@0.11.0
  - @moxxy/client-core@0.11.0
  - @moxxy/desktop-host@0.10.0
  - @moxxy/ipc-server-ws@0.1.33
  - @moxxy/plugin-channel-mobile@0.2.5
  - @moxxy/client-platform-web@0.1.34
  - @moxxy/cli@0.15.0

## 0.22.9

### Patch Changes

- Updated dependencies [50918af]
  - @moxxy/client-core@0.10.6
  - @moxxy/client-platform-web@0.1.33

## 0.22.8

### Patch Changes

- Updated dependencies [e4fe785]
- Updated dependencies [e62b6f5]
  - @moxxy/sdk@0.18.0
  - @moxxy/cli@0.15.0
  - @moxxy/chat-model@0.3.6
  - @moxxy/client-core@0.10.5
  - @moxxy/client-platform-web@0.1.32
  - @moxxy/desktop-host@0.9.2
  - @moxxy/desktop-ipc-contract@0.10.6
  - @moxxy/ipc-server-ws@0.1.32
  - @moxxy/plugin-channel-mobile@0.2.4
  - @moxxy/plugin-stt-whisper-codex@0.0.29
  - @moxxy/plugin-vault@0.0.29
  - @moxxy/runner@0.2.20
  - @moxxy/workflows-builder@0.1.17

## 0.22.7

### Patch Changes

- Updated dependencies [0d6df6e]
  - @moxxy/sdk@0.17.0
  - @moxxy/chat-model@0.3.5
  - @moxxy/cli@0.14.14
  - @moxxy/client-core@0.10.4
  - @moxxy/client-platform-web@0.1.31
  - @moxxy/desktop-host@0.9.1
  - @moxxy/desktop-ipc-contract@0.10.5
  - @moxxy/ipc-server-ws@0.1.31
  - @moxxy/plugin-channel-mobile@0.2.3
  - @moxxy/plugin-stt-whisper-codex@0.0.28
  - @moxxy/plugin-vault@0.0.28
  - @moxxy/runner@0.2.19
  - @moxxy/workflows-builder@0.1.16

## 0.22.6

### Patch Changes

- Updated dependencies [3862cb2]
  - @moxxy/desktop-host@0.9.0
  - @moxxy/plugin-channel-mobile@0.2.2
  - @moxxy/cli@0.14.13
  - @moxxy/runner@0.2.18
  - @moxxy/ipc-server-ws@0.1.30

## 0.22.5

### Patch Changes

- 062955f: Promote the mobile gateway to its own sidebar entry (above Settings) and make it on-demand only.

  - Move the mobile pairing surface out of Settings into a dedicated top-level **Mobile** view in the sidebar.
  - The gateway no longer auto-starts with the app — it stays off on every launch and is enabled explicitly per session (the persisted pairing token/identity are kept, so re-enabling reuses the same QR).
  - Tear the gateway down through its manager on quit so the end-to-end proxy tunnel is closed and the relay deregisters this machine — fixing the "unresponsive until you regenerate the code" pairing left behind by a leaked tunnel from the previous run.

- Updated dependencies [062955f]
  - @moxxy/desktop-ui@0.1.1

## 0.22.4

### Patch Changes

- 648c966: Keep collaborative peers on the selected model and keep mobile overlays interactive while turns stream.
- 648c966: Refresh desktop session lists in realtime when mobile or other remote transports change the active session.
- 648c966: Fix self-signed desktop certificate generation when random serial numbers contain DER padding bytes.
- 648c966: Move sidebar rename actions into modal forms and keep session delete behind a destructive confirmation.
- 648c966: Keep the desktop chat surface in a loading state while a newly selected session's runner is still starting, and keep retrying model/provider metadata until a cold runner exposes it.
- 648c966: Keep desktop runner spawns on the inherited shell Node before GUI PATH fallbacks, preventing dev and packaged launches from picking an older system Node.
- 648c966: Stabilize desktop jump-to-latest, keep loaded transcripts visible while large sessions reconnect, and align the mobile session picker with the desktop workspace tree.
- 648c966: Prevent foreign session events from polluting shared workspace session lists and transcripts.
- 648c966: Route paused workflow questions through the global ask surface so they remain answerable across desktop and mobile views.
- 648c966: Synchronize cleared chat transcripts across desktop and mobile clients in realtime.
- 648c966: Refresh the Mobile gateway device count live when remote clients connect or disconnect.
- 648c966: Render mobile chat image previews and desktop-compatible markdown formatting.
- 648c966: Make the full mobile plugin app use the working mobile bridge end to end: Expo web origins are allowed by `moxxy mobile`, QR pairing is WS-only via `ws(s)://...?t=token`, `@moxxy/client-transport-ws` exposes a closeable `makeWsApiHandle`, the standalone bridge exposes desktop-style desks/sessions, Expo Web NativeWind styles now render correctly, and the app now shows/selects real bridge sessions before chatting with the agent.

  Share the workspace/session registry across TUI, Desktop, and Mobile: sessions created outside a known workspace now land in the stable global `Moxxy` workspace, CLI/TUI persistence syncs session metadata into the registry, Desktop reads the same registry, and remote mobile clients can list/switch desks through the safe WS IPC allow-list.

  Harden the shared registry sync so tests and empty probe sessions do not leak into a real user profile: session persistence now honors `MOXXY_HOME`, `readIndex()` backfills missing first prompts from the JSONL log, CLI/TUI waits for a real user prompt before registering a session, stale session cwd values fall back safely, and desktop runner spawn errors no longer crash the main process.

  Keep legacy desktop sessions readable from Mobile by falling back to the desktop chat mirror when a registry session id has no matching core session log.

  Allow the shared chat store to retry loading a session transcript when an earlier read returned an empty page, so switching back to a persisted Desktop/Mobile session can recover history once the host is ready.

  Make session history recovery use the core session JSONL as the canonical source whenever it exists, repairing missing, empty, or partial desktop chat mirrors so older multi-session conversations open with their full transcript on Desktop and Mobile.

- 648c966: Keep mobile-deleted scheduler entries hidden across source syncs, reduce Live Activity completion lag, and ship the mobile app icon.
- 648c966: Add a mobile Scheduler screen backed by the desktop scheduler store, with list, pause/resume, and delete controls.
- 648c966: Keep Mobile chat streaming responsive on long sessions by memoizing committed transcript items and virtualizing the chat list.
- 648c966: Keep mobile subagent/tool details live and forward mobile inline attachments through the desktop host.
- 648c966: Fix sidebar session action menus so Rename and Delete remain clickable, show renamed sessions immediately in the desktop sidebar, and keep the sidebar profile footer from crashing keyless dev builds.
- 648c966: Sync desktop/mobile session state, auto-approve, and OpenAI cached-token usage for context meters.
- 648c966: Synchronize active turns, permission prompts, and model selection across desktop and mobile clients in realtime.
- 648c966: Preserve optimistic desktop session selection when stale desk broadcasts arrive during runner startup.
- 648c966: Restore sticky session provider and model when desktop/mobile resumes a session.
- 648c966: Deduplicate transcript history events by id while loading and appending chat logs.
- 648c966: Preserve transcript scroll anchoring when older history expands the first visible tool group.
- 648c966: Stabilize mobile workflow state and route paused workflow runs through the global ask surface.
- Updated dependencies [648c966]
- Updated dependencies [648c966]
- Updated dependencies [648c966]
- Updated dependencies [648c966]
- Updated dependencies [648c966]
- Updated dependencies [648c966]
- Updated dependencies [d5a3014]
- Updated dependencies [648c966]
- Updated dependencies [648c966]
- Updated dependencies [648c966]
- Updated dependencies [648c966]
- Updated dependencies [e5d3ced]
- Updated dependencies [648c966]
- Updated dependencies [648c966]
  - @moxxy/cli@0.14.12
  - @moxxy/plugin-channel-mobile@0.2.1
  - @moxxy/sdk@0.16.1
  - @moxxy/chat-model@0.3.4
  - @moxxy/client-core@0.10.3
  - @moxxy/client-platform-web@0.1.30
  - @moxxy/desktop-host@0.8.5
  - @moxxy/desktop-ipc-contract@0.10.4
  - @moxxy/ipc-server-ws@0.1.29
  - @moxxy/plugin-stt-whisper-codex@0.0.27
  - @moxxy/plugin-vault@0.0.27
  - @moxxy/runner@0.2.17
  - @moxxy/workflows-builder@0.1.15

## 0.22.3

### Patch Changes

- ff073e2: fix(desktop): app failed to start after the mobile proxy integration

  The Start-mobile proxy wiring added a static top-level import of
  `@moxxy/plugin-channel-mobile/e2e-proxy` to the Electron main. Because that
  package is bundled into the main entry (it's in `BUNDLED_WORKSPACE_DEPS`), the
  import pulled the E2E stack — and transitively `ulid` — into the main entry's
  static module graph, reordering ESM init so `ulid`'s eager initialization ran
  before electron-vite's injected `require` shim. `ulid` then threw "secure crypto
  unusable, insecure Math.random not allowed" at boot, so the desktop app never
  started.

  Fix: load the proxy opener via a lazy `import()` (injected into
  `MobileGatewayManager`) so the E2E stack stays out of the startup path and is
  loaded only when the user enables the mobile gateway — in a `ulid`-free lazy
  chunk, post `app.whenReady`. App startup is restored; the proxy "Start mobile"
  behavior is unchanged.

## 0.22.2

### Patch Changes

- Updated dependencies [b19d401]
  - @moxxy/sdk@0.16.0
  - @moxxy/plugin-channel-mobile@0.2.0
  - @moxxy/chat-model@0.3.3
  - @moxxy/cli@0.14.11
  - @moxxy/client-core@0.10.2
  - @moxxy/client-platform-web@0.1.29
  - @moxxy/desktop-host@0.8.4
  - @moxxy/desktop-ipc-contract@0.10.3
  - @moxxy/ipc-server-ws@0.1.28
  - @moxxy/plugin-stt-whisper-codex@0.0.26
  - @moxxy/plugin-vault@0.0.26
  - @moxxy/runner@0.2.16
  - @moxxy/workflows-builder@0.1.14

## 0.22.1

### Patch Changes

- 92fecb8: Close the cross-package hardening items deferred from the repo-wide sweep, with
  regression tests:

  - **Bugs:** `countNodes()` recursion → iterative (no RangeError on a deep AST);
    subagent `spawnAll` now settles all children (one child's setup failure no
    longer orphans its siblings); the runner socket path honors `$MOXXY_HOME`; the
    computer-control screenshot tool result is projected as a provider image block
    so the model can actually see screenshots; `MoxxyRequirement.version` narrowed
    to the plugin kind; `CompactorDef.compact` signature aligned; `isFileDiffDisplay`
    validation tightened.
  - **DRY:** `sleepWithAbort` / `nextBackoffMs` extracted into `@moxxy/sdk` (shared by
    the default and goal modes); the isolator shim + broker-op concurrency limiter
    single-sourced in `@moxxy/plugin-security` and applied to both isolators; desktop
    loopback ports hoisted to one module; a shared collab-store helper extracted.
  - **Accessibility / contract:** a global `prefers-reduced-motion` rule for inline
    transitions; real ARIA roles + roving focus + Escape + focus-restore on the
    anonymizer filter dropdown; zod schemas for the collab IPC channels.

- Updated dependencies [92fecb8]
  - @moxxy/cli@0.14.10
  - @moxxy/sdk@0.15.2
  - @moxxy/chat-model@0.3.2
  - @moxxy/client-core@0.10.1
  - @moxxy/client-platform-web@0.1.28
  - @moxxy/desktop-host@0.8.3
  - @moxxy/desktop-ipc-contract@0.10.2
  - @moxxy/ipc-server-ws@0.1.27
  - @moxxy/plugin-channel-mobile@0.1.28
  - @moxxy/plugin-stt-whisper-codex@0.0.25
  - @moxxy/plugin-vault@0.0.25
  - @moxxy/runner@0.2.15
  - @moxxy/workflows-builder@0.1.13

## 0.22.0

### Minor Changes

- e762d40: Desktop apps can send their output back to the active session instead of copy+paste. New shared `sendToSession()` + `composerDraftStore` in `@moxxy/client-core` prefill the chat composer and switch to the chat view for the user to review and send. The built-in document anonymizer gains a **Send to chat** button (opt-in per app via `DesktopAppDef.canSendToSession`, enriched with a context line + redaction count). A forward-looking `session.send` capability (permission + bridge method + client sugar) is added to `@moxxy/desktop-app-sdk` for sandboxed apps; it is renderer-dispatched, and the main-process bridge gate refuses it by design.

### Patch Changes

- 21e0d9b: fix(desktop): send pasted / dropped / browser-capture images to the model

  Images that arrive as bytes — a clipboard paste, a drag-drop, or a
  browser-surface screenshot — are stashed to a temp file under `os.tmpdir()` and
  then ride the same attachment pipeline as a picked file. But `session.runTurn`'s
  provenance gate (`authorizeAttachments`) only trusts paths the native picker
  handed out or paths inside the workspace cwd, and `session.saveImageAttachment`
  — unlike `session.pickAttachment` — never remembered the temp path it wrote. So
  every byte-sourced image was silently dropped at send time (only a `console.warn`
  in the main process) and the prompt reached the model as text only. This was a
  regression: the provenance gate, added in the PR right after the chat
  image-paste feature, never vouched for the paste/capture path.

  `session.saveImageAttachment` now remembers the temp path it creates, mirroring
  `session.pickAttachment`, so pasted / dropped / captured images survive the gate
  and actually reach the model.

- e762d40: Repo-wide worst-case hardening (audit-driven). A pessimistic re-audit of every
  package/app scored security, performance, code-quality, extensibility (+a11y on
  UI surfaces) and cataloged 757 findings; this resolves the high+medium+clear-low
  set with regression tests for the failure paths. Highlights:

  - **Security:** email-detector ReDoS made linear (bounded local-part + label
    count + windowed scan); IPv4-mapped-IPv6 SSRF bypass closed; `memory_*` and
    workflow `runId` path-traversal sanitized; cross-host redirects no longer
    replay `Authorization`/body; webhook filter-regex ReDoS bounded; capability
    isolation now also covers tools registered after `onInit`; recursive subagent
    fan-out capped.
  - **Robustness (no happy-path assumptions):** unbounded child/stdout/socket/grep
    buffers bounded (OOM); missing `'error'` listeners + per-call timeouts + abort
    wiring added across the WS transport, runner JSON-RPC, isolators, browser
    sidecar, MCP boot, and provider streams; stale-name/out-of-order resolves,
    malformed-JSON tool input, and corrupt on-disk caches now degrade instead of
    crashing.
  - **Accessibility:** real focus traps + focus restoration + ARIA/`aria-modal` +
    keyboard navigation + Escape across desktop modals/sheets, the shared
    `desktop-ui` Modal, the workflow canvas, and the TUI.
  - **Quality:** dead code removed (incl. the committed `apps/docs/.astro` cache),
    per-workflow schedule-sync isolation, scheduler invalid-timezone resilience,
    and worst-case regression tests throughout.

- Updated dependencies [e762d40]
- Updated dependencies [e762d40]
  - @moxxy/client-core@0.10.0
  - @moxxy/desktop-host@0.8.2
  - @moxxy/cli@0.14.9
  - @moxxy/sdk@0.15.1
  - @moxxy/client-platform-web@0.1.27
  - @moxxy/chat-model@0.3.1
  - @moxxy/desktop-ipc-contract@0.10.1
  - @moxxy/ipc-server-ws@0.1.26
  - @moxxy/plugin-channel-mobile@0.1.27
  - @moxxy/plugin-stt-whisper-codex@0.0.24
  - @moxxy/plugin-vault@0.0.24
  - @moxxy/runner@0.2.14
  - @moxxy/workflows-builder@0.1.12

## 0.21.0

### Minor Changes

- 797f643: feat(anonymizer): region-aware PII dictionary (PL/UK/US) + multilingual on-device NER

  The document anonymizer now _really_ anonymises across markets instead of only
  catching a handful of English-shaped patterns.

  **Engine (`@moxxy/anonymizer`, still pure + offline + zero-dependency):**

  - A `DICTIONARY` of 47 checksum-backed detectors assembled from official sources
    and adversarially verified, grouped by market:
    - **Poland** — PESEL (checksum + embedded birth-date), NIP, REGON, dowód
      osobisty, passport, NRB bank account (mod-97), driving licence, vehicle reg.
    - **UK** — National Insurance Number, NHS number, UTR, postcode (BS7666),
      passport, driving licence, sort code.
    - **US** — SSN, ITIN, EIN, Medicare MBI, ABA routing, bank account, passport,
      ZIP.
    - **Global** — credit card, IBAN (+ per-country length), IMEI, VIN, BTC/ETH
      wallets, and leaked secrets (AWS / GitHub / Stripe / Google / Slack / OpenAI
      keys, JWTs, PEM private keys).
  - New `PiiCategory` buckets (`taxId`, `healthId`, `passport`, `driverLicense`,
    `postalCode`, `bankAccount`, `crypto`, `deviceId`, `vehicleId`, `secret`) and a
    `Region` axis; `detect`/`redact` gain `regions` and `detectorIds` options.
    Spans carry a `subtype` so output is specific (`[PESEL]`, `[NHS]`).
  - Precision contract: the validator (checksum) is the primary lever; bare-numeric
    / no-checksum identifiers are context-keyword-gated; weighted-mod validators
    reject the degenerate all-zeros run.

  **Desktop app:**

  - A **Markets** selector (PL/UK/US; global always on) so a market's ID formats
    can be scoped without false positives from the others.
  - The on-device NER model is swapped from English-only `Xenova/bert-base-NER` to
    multilingual `tjruesch/xlm-roberta-base-ner-hrl-onnx`, so names are detected in
    Polish and other languages (download ~110 MB → ~300 MB). The span aggregator
    was made robust to SentencePiece sub-words so agglutinated names (e.g. Polish
    surnames) are recovered rather than leaked.
  - Redaction-mode hints now state honestly that only `label` approaches true
    anonymisation, while `pseudonym`/`hash` are pseudonymisation (still personal
    data under GDPR).

## 0.20.1

### Patch Changes

- Updated dependencies [0daee68]
  - @moxxy/cli@0.14.8

## 0.20.0

### Minor Changes

- 668bd96: Desktop apps can send their output back to the active session instead of copy+paste. New shared `sendToSession()` + `composerDraftStore` in `@moxxy/client-core` prefill the chat composer and switch to the chat view for the user to review and send. The built-in document anonymizer gains a **Send to chat** button (opt-in per app via `DesktopAppDef.canSendToSession`, enriched with a context line + redaction count). A forward-looking `session.send` capability (permission + bridge method + client sugar) is added to `@moxxy/desktop-app-sdk` for sandboxed apps; it is renderer-dispatched, and the main-process bridge gate refuses it by design.

### Patch Changes

- Updated dependencies [668bd96]
  - @moxxy/client-core@0.9.0
  - @moxxy/desktop-host@0.8.1
  - @moxxy/client-platform-web@0.1.26
  - @moxxy/cli@0.14.7

## 0.19.1

### Patch Changes

- Updated dependencies [d71bf6f]
  - @moxxy/cli@0.14.7

## 0.19.0

### Minor Changes

- 917a700: feat(desktop): redesign the Collaborate feed + task details, deliverables, message cards

  The Collaborate tab showed the team's messages as flat monospace rows
  (`agent → all · subject: body`) and gave no way to inspect a task or see what
  the run produced. Redesigned for observability:

  - **Message cards.** Each message is now a card with a coloured author chip
    (human vs agent), a kind chip derived from the subject (kickoff / progress /
    done / blocked / directive), a broadcast-vs-DM tag (`📣 all` vs `→ agent`), a
    timestamp, and the body — so a long run reads like a team channel, and direct
    messages are visually distinct from broadcasts.
  - **Tasks → modal.** Task-board rows are clickable and open a modal with status,
    owner, detail, and the files the item covers.
  - **Deliverables.** A new rail section lists the distinct files the team
    claimed/produced; the task view (`CollabTaskView`) now folds `paths` + `detail`
    from the board stream.

  Adds folding-test coverage for the new task fields.

### Patch Changes

- Updated dependencies [917a700]
  - @moxxy/chat-model@0.3.0
  - @moxxy/cli@0.14.6
  - @moxxy/client-core@0.8.8
  - @moxxy/client-platform-web@0.1.25

## 0.18.0

### Minor Changes

- f070207: feat(collaborative): run archive/history + an always-available "End & archive"

  Two gaps the user hit: a wedged/finished collaboration couldn't be ended (the
  "＋ New" button only appeared once a run had completed, so a stuck run — or a
  stale single-flight lock — left the Collaborate tab with no way forward), and
  there was no record of past runs at all (the transient run dirs were even left
  orphaned).

  - **Run archive.** Every run is now persisted as a JSON record under
    `~/.moxxy/collab/runs/<runId>.json` on EVERY exit path (completed, aborted,
    failed) — task, brief, roster + per-agent status/summaries, board, contracts,
    merge result, and timings. New `@moxxy/mode-collaborative` archive API
    (`listRunRecords` / `readRunRecord` / `writeRunRecord`).
  - **End & archive.** New `collab.end` IPC aborts the coordinator turn (its
    finally tears the team down + archives) and force-releases the global lock —
    so a stuck run or a stale lock can always be cleared. New
    `forceReleaseCollabLock()` + `SessionDriver.abortActiveTurns()`.
  - **History view.** New `collab.history` IPC + a Collaborate-tab History list
    (outcome, task, agent counts, per-run detail with brief + summaries).
  - The Collaborate header now always offers **End & archive** (while running or
    while a lock is held) and the "already running" banner gained an inline
    "end & archive it now" so a wedged run never blocks a fresh start.

  Adds archive + force-release + abort tests, and the coordinator e2e test now
  asserts the run is archived.

### Patch Changes

- Updated dependencies [f070207]
- Updated dependencies [b226696]
  - @moxxy/desktop-ipc-contract@0.10.0
  - @moxxy/desktop-host@0.8.0
  - @moxxy/cli@0.14.6
  - @moxxy/client-core@0.8.7
  - @moxxy/ipc-server-ws@0.1.25
  - @moxxy/plugin-channel-mobile@0.1.26
  - @moxxy/client-platform-web@0.1.24

## 0.17.2

### Patch Changes

- Updated dependencies [8bc25e7]
  - @moxxy/cli@0.14.5

## 0.17.1

### Patch Changes

- Updated dependencies [a2cb758]
  - @moxxy/cli@0.14.4

## 0.17.0

### Minor Changes

- eb47732: feat(desktop): retire the NDJSON chat store — the runner's log is the sole chat history

  The final step of the dual-history consolidation. The desktop's NDJSON chat
  mirror is fully removed; the renderer reads and writes nothing of its own and
  the runner's authoritative log is the single source of truth for chat history.

  Removed:

  - The renderer's NDJSON read fallback + double-write + per-slot history-source
    selection (`chat-store`), and the legacy localStorage→NDJSON migration. The
    store now pages history solely from the runner (`chat.loadHistory`); with no
    connected runner the transcript is empty until the runner attaches.
  - The `chat.append` / `chat.loadSegment` / `chat.clearLog` / `chat.migrate` IPC
    commands + their validation + remote allow-list entries, the desktop host's
    `chat-log` NDJSON store, the runner-pool/startup seed-migrations, and the now
    unused `@moxxy/core` `seedSessionLog`. Only `chat.loadHistory` remains.
  - "Clear conversation" / session deletion now reset/erase only the runner's log
    (`session.newSession` / `deleteSession`).

  Legacy chats whose history lived ONLY in the old NDJSON mirror are intentionally
  not migrated (the prior migration PRs moved opened/started chats into the runner;
  this drops the rest). Active chats are unaffected — the runner has always written
  their log.

## 0.16.0

### Minor Changes

- e8e227a: feat(desktop): eagerly migrate every NDJSON-only chat into the runner log (complete the consolidation)

  Completes the dual-history consolidation: at startup the desktop now eagerly
  migrates EVERY chat whose history still lives only in the NDJSON mirror into the
  runner's authoritative log (`migrateAllChatsToSessions`), not just the ones the
  user happens to open. After this the runner is the single source of truth for ALL
  chats.

  - Fire-and-forget at `registerIpcHandlers` startup; idempotent + best-effort +
    non-destructive (skips chats the runner already owns, leaves the NDJSON files
    intact, one unreadable chat never aborts the rest). The runner pool still seeds
    on open as the per-chat guarantee.

  The NDJSON store is now fully frozen — not written (for v10 runners) and no longer
  the source of truth — but its files + read-fallback code are retained as a safety
  net. Physically deleting them is deliberately left as a later cleanup gated on a
  packaged-desktop live-verify (it is destructive and touches self-update-sensitive
  paths).

- ccf0a6b: feat(desktop): stop the NDJSON double-write for v10 runners; raise FLOOR to v10

  With the runner now authoritative for every chat (it owns the log and legacy
  chats are migrated into it on open), the desktop's NDJSON chat mirror is no
  longer load-bearing — so we stop writing it where the runner is authoritative
  and require a v10 runner.

  - `chat.append` is runtime-gated on the ATTACHED runner's protocol version (not
    the baked FLOOR, so it stays correct when a JS hot-update outruns the bundled
    CLI): a v10+ runner owns the authoritative log, so the NDJSON mirror is
    skipped; a `<v10` runner (or an unknown version) still writes it so the
    renderer's NDJSON fallback never loses an event.
  - `FLOOR_RUNNER_PROTOCOL` raised 9 → 10 (== `RUNNER_PROTOCOL_VERSION`): the
    dual-history transition is complete, so the desktop drops `<v10` runner support
    and v10 JS hot-updates can apply on fresh installs. The release/floor guard
    (`FLOOR <= RUNNER`) is unchanged.

  The NDJSON store is left on disk as a frozen read fallback; physically retiring
  it is the final separate follow-up.

## 0.15.0

### Minor Changes

- 4bdd6f8: feat(desktop): migrate legacy NDJSON-only chats into the runner's authoritative log

  The keystone of the dual-history consolidation: make the runner's session log the
  home of EVERY chat, including ones whose history previously lived only in the
  desktop's NDJSON mirror (localStorage-migrated / pre-runner-session chats). Without
  this, continuing such a chat would strand its old history in NDJSON while new turns
  go to the runner log — a split the per-slot single-source renderer can't show.

  - `@moxxy/core` gains `seedSessionLog(sessionId, events, dir?)` — writes a fresh
    session JSONL from an event list IFF the session has none yet (idempotent;
    never overwrites a session the runner already owns), re-sequenced to contiguous
    `seq` 0..n-1 with ids/content preserved and written temp+rename.
  - The desktop runner pool seeds a workspace's session from its NDJSON mirror
    (`seedChatIntoSession`) BEFORE that workspace's runner resumes its session id,
    so the seed is in place when the runner reads it (race-free) and only for chats
    actually opened. Best-effort and non-destructive — the NDJSON store is left
    intact and remains the read fallback.

  This unblocks (and is a prerequisite for) the deferred follow-ups — stopping the
  NDJSON double-write, raising the desktop FLOOR to v10, and retiring the NDJSON
  store — each of which is a separate PR gated on packaged-desktop live-verify.

### Patch Changes

- 021d868: Preferences → Update: align the section with the Appearance row — the app version sits on the left and the single Update action on the right. The runner version, its on-disk path, and the boot-log diagnostics now live behind a "Get more details" disclosure so the resting card is one calm "App version + Update" line.
  - @moxxy/cli@0.14.3
  - @moxxy/desktop-host@0.7.7
  - @moxxy/runner@0.2.13
  - @moxxy/ipc-server-ws@0.1.24
  - @moxxy/plugin-channel-mobile@0.1.25

## 0.14.1

### Patch Changes

- 679049e: fix(desktop): build the macOS app as a universal binary (x86_64 + arm64)

  The macOS installers were arm64-only, so Intel Macs — including many still on
  Sonoma/Ventura/Monterey — could not launch the app at all (an arm64-only binary
  cannot run on Intel; Rosetta only translates x86→arm). The mac `build.target`
  now requests `arch: ["universal"]` for both the dmg and zip, producing a single
  `moxxy-desktop-<v>-universal.{dmg,zip}` that runs on both architectures.

  Supporting changes that were required for the universal merge to succeed and for
  all native features to work on Intel:

  - `build/after-pack.cjs` no longer ad-hoc signs the per-arch staging dirs
    (`mac-universal-*-temp`); signing them before the merge makes their
    `_CodeSignature` diverge and `@electron/universal` aborts. It now signs the
    merged universal app instead.
  - `mac.x64ArchFiles` whitelists the single-arch native binaries the app bundles
    (sharp, @napi-rs/canvas, onnxruntime-node, node-pty, keyring) so the merge
    keeps them as-is while still lipo-merging the compiled `node-pty` addon.
  - Root `pnpm.supportedArchitectures` installs both x64 and arm64 builds of the
    platform-split native deps (sharp / canvas / keyring), so each architecture
    loads its matching binary at runtime instead of degrading on Intel.

  Also declares `minimumSystemVersion: 11.0.0` so Catalina (10.15) and older show
  a clean "requires macOS 11" message (Electron 33's floor) instead of a confusing
  launch failure.

## 0.14.0

### Minor Changes

- 524a367: feat(desktop): read chat history from the runner's authoritative log (NDJSON kept as fallback)

  The desktop renderer now reads transcript history from the runner instead of its
  own NDJSON store, completing the renderer half of the dual-history consolidation
  (the runner v10 `session.loadHistory` foundation shipped separately).

  - New IPC `chat.loadHistory` proxies to the workspace's connected `RemoteSession`
    (`session.loadHistory`, protocol v10). It returns `null` — so the renderer
    falls back to the existing `chat.loadSegment` NDJSON path — whenever the runner
    can't serve it: no connected runner for the workspace, a `<v10` runner (the
    version gate throws), or a legacy-only chat that exists solely in
    `~/.moxxy/chats`. No transcript ever goes blank.
  - `ChatPersistence.loadHistory` + a chat-store "page-until-K-rendered" cursor:
    the runner returns RAW events (including non-rendered `assistant_chunk`/
    provider bookends), so the store walks several raw pages and filters with
    `isRenderedEvent` until it has a full window of rendered rows. The history
    source (runner `seq` cursor vs NDJSON line-index cursor) is decided once per
    slot and never mixed; if the runner drops mid-scroll the slot stays resumable
    rather than switching cursor spaces.
  - Legacy completeness: a session whose runner log predates the seal feature can
    hold a turn that streamed text then errored/aborted with no `assistant_message`.
    The runner-read projection reconstructs that reply (mirroring the runner's own
    seal) so it is never silently dropped — but only for turns the runner never
    sealed, so a post-seal errored turn is not doubled.
  - A GOLDEN render-equivalence test pins that the runner-read projection
    reconstructs the EXACT same transcript as the legacy NDJSON path — its ground
    truth is built by an independent pass of the real live reducer (not by
    re-applying the projection), across sealed, unsealed (reconstructed),
    errored-then-sealed (not doubled), reasoning, tool, plugin, compaction, and
    multi-page fixtures.

  The renderer still WRITES NDJSON (the double-write), so it remains a working read
  fallback and the home of legacy-only chats. Stopping the double-write and
  physically retiring the NDJSON store are deferred follow-ups, gated on a v10
  floor and packaged-desktop live-verify.

## 0.13.1

### Patch Changes

- 389c2c8: Desktop: collapse the three separate update controls (Update CLI, Update
  dashboard, Update app) into ONE "Update" button. A single action now brings both
  the runner (`@moxxy/cli`, restarts live) and the desktop app (hot-update bundle,
  or full installer when a hot-update can't deliver) to the latest version
  together. The settings panel shows both versions; the runner update is non-fatal
  (the bundled CLI keeps working if npm isn't available). No update-engine or IPC
  changes — the existing primitives are just composed behind one `runUpdateAll`.
- Updated dependencies [389c2c8]
  - @moxxy/client-core@0.8.6
  - @moxxy/client-platform-web@0.1.23

## 0.13.0

### Minor Changes

- 5ed2671: feat(desktop): redesign the document anonymizer as a guided import → settings → output flow

  Simpler, clearer UX: a three-stage layout (Import / Settings / Output). Import has
  an Upload-vs-Paste toggle with a friendly drag-drop dropzone + file picker; Settings
  puts the redaction categories in a proper multi-select dropdown (checkboxes + All/None)
  alongside the mode control and custom terms; Output shows per-category counts with
  Copy + Save. The offline engine, on-device NER, document parsing, and the bytes-not-path
  drag-drop security model are unchanged.

### Patch Changes

- 0941b8d: feat(desktop): agent showcases its work in the rail + Preferences tab

  **Agent opens the sidebar.** When the agent drives the browser (`browser_session`)
  or the terminal (`terminal`), the matching Context-rail pane now opens on its own
  so the user sees the work as it happens — no need to open the pane manually. It's
  renderer-only (it watches the existing `runner.event` stream and reveals the pane),
  reveals each pane at most once per session, and never auto-closes — the rail's
  close button stays authoritative.

  **Preferences tab.** The "Appearance" and "About" settings tabs are folded into a
  single **Preferences** tab (theme + version/update + CLI), so there's one place for
  "how the app looks and updates".

  Also adds the previously-missing regression test for the browser region-capture →
  chat-attach flow.

## 0.12.6

### Patch Changes

- Updated dependencies [0870222]
  - @moxxy/runner@0.2.12
  - @moxxy/cli@0.14.3
  - @moxxy/desktop-host@0.7.6
  - @moxxy/ipc-server-ws@0.1.23
  - @moxxy/plugin-channel-mobile@0.1.24

## 0.12.5

### Patch Changes

- @moxxy/desktop-host@0.7.5
- @moxxy/cli@0.14.2
- @moxxy/runner@0.2.11
- @moxxy/ipc-server-ws@0.1.22
- @moxxy/plugin-channel-mobile@0.1.23

## 0.12.4

### Patch Changes

- 558e299: fix(surfaces): sharper, smoother in-window browser + region-capture-to-chat

  **Sharpness.** The live view was blurry on HiDPI/Retina displays — it streamed a
  1× JPEG (quality 55) that the browser then upscaled into a 2× pane. The Playwright
  context now renders at `deviceScaleFactor: 2` and frames use JPEG quality 70, so
  text is crisp.

  **Less lag.** The poll interval dropped 450ms → 300ms (the `inFlight` guard still
  prevents pile-up), on top of the existing burst-frame-after-each-interaction.

  **Region capture → chat input (replaces element-pick).** The toolbar's selector
  button is now "Capture a region": drag a box over any part of the page and a sharp
  PNG of exactly that area is attached to the chat composer (with a "📎 added to the
  chat input" confirmation). You then describe the change and send — the agent SEES
  the pixels. This is more robust and usable than the old CSS-selector pick: it works
  for any content, not just DOM elements, and rides the normal attach→send flow. New
  sidecar `capture` method (clipped screenshot).

  - @moxxy/cli@0.14.2

## 0.12.3

### Patch Changes

- 7a43879: fix(desktop): header nav collapsed even on wide windows; remove white-background brand GIF

  - **Header nav stuck collapsed.** The responsive `Segmented` collapse (shipped in
    0.12.0) folded the nav groups into dropdowns even on wide screens. Once
    collapsed, the live pill row unmounted, so the fit-measurer lost the natural
    width and the container shrink-wrapped the small collapsed button — `available`
    looked tiny and it could never tell it would fit again, so any transient narrow
    moment (window opening, a resize) wedged it collapsed forever. Fixed by keeping
    the inline row ALWAYS mounted as a hidden measuring layer at its natural width
    inside a shrinkable, clipping box: the fit check now reads the true natural vs.
    available width whether or not it's collapsed, so it collapses only when the row
    genuinely doesn't fit and re-expands the instant room returns.
  - **Removed the white-background brand GIF** (`new-animation.gif`) — its white
    matte can't be keyed out on the dark theme. Every use now points at the existing
    transparent static `logo.png`; the CSS bob animation is preserved.

- 7a43879: fix(desktop): robust PDF text extraction for the anonymizer + Office-doc previews in the Files pane

  - **Anonymizer "Could not extract text from this document" on real PDFs.**
    officeparser's stale bundled pdf.js silently returns an EMPTY string for many
    ordinary text-layer PDFs, surfacing as a generic extraction failure. PDF
    extraction now runs through `pdfjs-dist` (pure-JS, offline, in the main
    process — no native deps, no network): it concatenates every page's text
    layer AND pulls AcroForm field values (fillable personal-details forms keep
    their data in form fields, not the content stream). officeparser remains a
    fallback only when pdfjs cannot open the file. A genuinely image-only /
    scanned PDF (no text layer, no form fields) now gets a clear "looks like a
    scanned image — needs OCR" message instead of a blank failure.
  - **Files explorer preview for Office/ODF docs.** `.docx`/`.xlsx`/`.pptx`/
    `.odt`/`.ods`/`.odp`/`.rtf`/`.doc` opened in the Files pane now preview as
    their EXTRACTED text rather than the confirm-gated "binary file" prompt that
    would only ever show garbled zip bytes. (Images and PDFs already preview
    natively — `<img>` and Chromium's PDF viewer — via the existing image/pdf
    `workspace.readFile` branches.)

- Updated dependencies [cbf115b]
- Updated dependencies [cbf115b]
- Updated dependencies [7a43879]
  - @moxxy/sdk@0.15.0
  - @moxxy/cli@0.14.2
  - @moxxy/desktop-host@0.7.4
  - @moxxy/chat-model@0.2.4
  - @moxxy/client-core@0.8.5
  - @moxxy/client-platform-web@0.1.22
  - @moxxy/desktop-ipc-contract@0.9.4
  - @moxxy/ipc-server-ws@0.1.21
  - @moxxy/plugin-channel-mobile@0.1.22
  - @moxxy/plugin-stt-whisper-codex@0.0.23
  - @moxxy/plugin-vault@0.0.23
  - @moxxy/runner@0.2.10
  - @moxxy/workflows-builder@0.1.11

## 0.12.2

### Patch Changes

- f22a2b2: feat(surfaces): browser zoom + "select element for the agent"; redesigned Collaborate start

  **Browser zoom.** ⌘+ / ⌘− / ⌘0 (and toolbar buttons) zoom the page in the
  in-window browser (CSS `zoom` via a new sidecar `zoom` method), intercepted so
  they zoom the page rather than the whole desktop app.

  **Select an element for the agent.** A new "select element" toggle lets you click
  any element on the page; the sidecar's `pick` method resolves a best-effort CSS
  selector + text snippet, and a bar appears where you describe a change ("make it
  blue") and hit **Ask agent** — which tasks the session (`session.runTurn`) to
  change that element via the browser tool. Aimed at the localhost dev loop
  ("change this XXX to YYY").

  **Collaborate tab.** Redesigned the "Start a collaboration" empty state: a proper
  composer card (focus ring, ⌘↵ to start, primary action) plus quick-start example
  chips, replacing the bare input + button.

  - @moxxy/cli@0.14.1

## 0.12.1

### Patch Changes

- 82b8be9: feat(surfaces): interactive in-window browser + richer file preview

  **Browser — a genuinely interactive, full-bleed view.** The live view now behaves
  like a real browser: click / double-click, hover (`:hover` styles + tooltips via
  pointer move), scroll, full keyboard incl. modifier shortcuts, and
  back/forward/reload — with a snappier refresh that bursts a fresh frame after each
  interaction. The page viewport is resized to the pane (`surface.resize` →
  `setviewport`) so the view fills the whole container instead of being letterboxed,
  and clicks map 1:1. The install/loading states are on-brand (spinner, primary
  Button, indeterminate progress bar, condensed progress line) instead of dumping
  raw npm output.

  **Files — preview opens far more types.** Images and PDFs render inline (PDF via
  Chromium's viewer in a `blob:` iframe — `frame-src blob:` added to the CSP);
  text/code open directly; binary-looking or very large files prompt before opening
  as text (a huge blob in a `<pre>` can crash the renderer). `workspace.readFile`
  gained a discriminated result (`kind: text | image | pdf | confirm` plus
  `mediaType` / `base64` / `reason` / `byteLength`) and a `force` flag, and reads
  only a head window via a file handle so a multi-GB file never loads whole.

- 43d3874: Security + correctness audit of the newly-merged features (collab / anonymizer / mini-apps)

  Applied the quality sweep to the features that landed during it. Real bugs fixed,
  each with a regression test:

  - **mode-collaborative (security, high):** path-traversal / arbitrary-file-read in
    the peer-read confinement — a `startsWith(dir)` prefix check let a peer agent
    read sibling-dir files outside its worktree. Replaced with segment-aware
    containment (`resolve`+`relative`). Also fixed abort-listener leaks in the poll
    loops.
  - **plugin-collab (security/correctness):** `boardRelease`/`boardClaim` by public
    id skipped the owner check (lock-stealing + ownership-hijack across peers), and
    a crashed agent's file locks were never freed (deadlock). Ownership now enforced
    on the id path; crashed/killed agents release their claims.
  - **anonymizer (security/perf):** NER span aggregation mislocated short entities
    (a **PII-leak** — redacted the wrong region, left real PII), the worker leaked
    in-flight promises on teardown/error, and overlap resolution was O(n²). Fixed.
  - **app installer (security):** the asset download had no source allow-list (SSRF)
    and no size cap (disk-fill DoS); both added. The `moxxy-app://` protocol handler
    was audited and confirmed escape-proof.
  - mini-apps framework + collaborate UI: worker-leak fix, IPC boundary Zod test
    coverage, and extracted/tested pure render helpers.

- Updated dependencies [82b8be9]
- Updated dependencies [43d3874]
  - @moxxy/desktop-host@0.7.3
  - @moxxy/desktop-ipc-contract@0.9.3
  - @moxxy/cli@0.14.1
  - @moxxy/client-core@0.8.4
  - @moxxy/ipc-server-ws@0.1.20
  - @moxxy/plugin-channel-mobile@0.1.21
  - @moxxy/client-platform-web@0.1.21

## 0.12.0

### Minor Changes

- 2673fa0: Wire the desktop Providers reasoning-effort selector live: it now maps onto the runner's `config.context.reasoning` instead of dead-ending in localStorage. Adds a `session.setReasoning` runner protocol method (v9) + a `settings.setReasoning` IPC command, surfaces `supportsReasoning` on `ProviderEntry` (derived from the runner's model catalog) so the selector only renders where it's honored, and removes the unchecked `(p as { supportsReasoning? })` cast.

### Patch Changes

- 72d89f3: fix(desktop): anonymizer NER runs fully offline + reads every common document type

  Two fixes to the offline document anonymizer:

  - **ORT wasm backend no longer hits a CDN.** The NER model failed with
    `no available backend found … Failed to fetch … cdn.jsdelivr.net/…/ort-wasm-simd-threaded.jsep.mjs`:
    transformers.js / onnxruntime-web resolved its WASM runtime glue from jsdelivr
    by default, which broke the offline guarantee and failed outright (CSP-blocked /
    offline). The onnxruntime-web artifacts (`ort-wasm-simd-threaded.jsep.{mjs,wasm}`)
    are now shipped as part of the app shell (copied from `@huggingface/transformers`
    into the renderer build at `/ort/`, served from the app's own origin in dev,
    loopback, and `file://`), and the worker pins `env.backends.onnx.wasm.wasmPaths`
    at that local base before the ORT session is created — nothing is fetched from a
    CDN. The renderer CSP already permits this (it all rides on `'self'`); no real
    network origin was opened.

  - **Reads all common document types.** The anonymizer now accepts PDF, Word
    (`.doc`/`.docx`), RTF, OpenDocument (`.odt`/`.ods`/`.odp`), spreadsheets,
    slides, and plain text. PDF/Office/ODF go through the existing officeparser
    pipeline; legacy binary `.doc` and `.rtf` (which officeparser doesn't handle)
    get dependency-free local extractors in a shared `parseBufferToText` core (so
    chat attachments benefit too). The "Open document" pane also accepts
    drag-and-drop: the renderer reads the dropped file's BYTES (which it already
    holds — no filesystem access) and sends them to a new host-only
    `anonymizer.parseDocumentBytes` IPC for extraction. It deliberately sends bytes
    rather than a path, so a compromised renderer can't forge a path to read an
    arbitrary file — the picker's provenance gate (which guards `parseDocument`)
    stays the only way main ever opens a renderer-named path. Everything stays
    local — no provider, runner, or network.

- 72d89f3: fix(desktop): stop the `moxxy-app://` scheme registration from crashing hot-updates (0.10 → 0.8 downgrade)

  The Apps feature registered its `moxxy-app://` privileged scheme with a
  top-level `protocol.registerSchemesAsPrivileged` call in the hot-updatable
  `index.ts`. Electron only honors that API **before** `app` is ready, but the
  immutable bootstrap loads the real main via `import()` **after** `whenReady` —
  so every hot-updated bundle threw `"protocol.registerSchemesAsPrivileged should
be called before app is ready"` on load, got poisoned, and reverted to the baked
  floor. Observed live as a 0.10.0 → 0.8.x downgrade.

  - Register the privileged scheme in the bootstrap's synchronous pre-ready
    prologue (the one place guaranteed to run before ready); the privileges are
    single-sourced in a new `app-scheme` module so the bootstrap and `index.ts`
    can't disagree. The call in `index.ts` is now a defensive no-op post-ready, so
    a new override no longer crashes even on an already-installed older bootstrap.
  - Pruning after staging now also keeps the last `confirmed` bundle — the exact
    rollback target `recoverFromFailedBoot` needs — so a genuinely failed boot
    rolls back to the last-good override instead of falling all the way to the
    floor.

- 2673fa0: Quality sweep: close the last deferred audit items

  - **`RequirementChecker.targetInfo`** is now table-driven (`TARGET_DESCRIPTORS`
    record, byte-identical to the old per-kind switch, with compile-time
    exhaustiveness). Closes the types-generics-5 table-drive item.
  - **Voice-admin** is extracted into a first-class `@moxxy/plugin-voice-admin`
    package (tools moved verbatim, registered via the cli builtin entries like the
    other plugins). Closes u28-3.
  - **Reasoning-effort** is now wired end to end: the desktop Providers selector
    flows through a typed IPC command to the runner's `config.context.reasoning`
    (runner protocol bumped to v9 in lockstep with the desktop floor), instead of
    persisting to local state and silently doing nothing. Closes the long-standing
    reasoning TODO (audit c15 / R1).

- Updated dependencies [72d89f3]
- Updated dependencies [2673fa0]
- Updated dependencies [72d89f3]
- Updated dependencies [2673fa0]
  - @moxxy/desktop-ipc-contract@0.9.2
  - @moxxy/desktop-host@0.7.2
  - @moxxy/client-core@0.8.3
  - @moxxy/cli@0.14.0
  - @moxxy/ipc-server-ws@0.1.19
  - @moxxy/plugin-channel-mobile@0.1.20
  - @moxxy/client-platform-web@0.1.20

## 0.11.1

### Patch Changes

- 50a5b38: Quality sweep finalize: desktop side of the @moxxy/sdk ./server subpath split

  The desktop main process (ws-bridge + host modules) now imports Node-only SDK
  helpers from `@moxxy/sdk/server` rather than the main barrel, matching the
  boundary the dep-cruiser `no-node-builtins-in-renderer` rule now enforces. No
  behavior change.

- Updated dependencies [50a5b38]
- Updated dependencies [50a5b38]
- Updated dependencies [50a5b38]
- Updated dependencies [50a5b38]
  - @moxxy/sdk@0.14.5
  - @moxxy/cli@0.13.2
  - @moxxy/chat-model@0.2.3
  - @moxxy/client-core@0.8.2
  - @moxxy/client-platform-web@0.1.19
  - @moxxy/desktop-host@0.7.1
  - @moxxy/desktop-ipc-contract@0.9.1
  - @moxxy/ipc-server-ws@0.1.18
  - @moxxy/plugin-channel-mobile@0.1.19
  - @moxxy/plugin-stt-whisper-codex@0.0.22
  - @moxxy/plugin-vault@0.0.22
  - @moxxy/runner@0.2.9
  - @moxxy/workflows-builder@0.1.10

## 0.11.0

### Minor Changes

- f8b0c63: feat(collaborative): launch collaborations from the Collaborate tab; one at a time

  Collaboration is no longer started as a chat mode (any chat in a workspace could
  have kicked one off, clobbering the same repo's worktrees). It is launched from
  the Collaborate tab, and only ONE runs at a time across the app to save
  resources.

  - **Global single-flight lock** (`~/.moxxy/collab/active.lock`, cross-process,
    with dead-pid reclaim): the coordinator acquires it before a run and refuses a
    second with a clear message; released in `finally`.
  - **Collaborate tab Start composer** — type a goal → it sets the active
    workspace's session to collaborative mode and runs it; a `＋ New` affordance
    after a run finishes. A new read-only `collab.active` IPC lets the tab disable
    Start (with a notice) while a collaboration runs in any workspace.
  - **Removed from the chat mode pickers** — `collaborative` and the internal
    `collab-architect`/`collab-peer` modes no longer appear in the desktop
    AgentPicker or the TUI `/mode` picker; `/mode collab*` points to `/collab`.
  - chat-model: a refused start no longer leaves an empty collaboration block.

### Patch Changes

- Updated dependencies [f8b0c63]
  - @moxxy/chat-model@0.2.2
  - @moxxy/desktop-ipc-contract@0.9.0
  - @moxxy/desktop-host@0.7.0
  - @moxxy/cli@0.13.1
  - @moxxy/client-core@0.8.1
  - @moxxy/ipc-server-ws@0.1.17
  - @moxxy/plugin-channel-mobile@0.1.18
  - @moxxy/client-platform-web@0.1.18

## 0.10.0

### Minor Changes

- c058735: feat(desktop): Apps gallery with install lifecycle + offline document anonymizer

  Adds an **Apps** section (a new top-level header tab next to Chat / Workflows) — a
  registry-backed gallery of self-contained mini-applications. Apps that need local
  assets show a predefined **Install** step that downloads everything they need
  before first use; installation is the only time the network is touched, runs in
  the main process, and is gated behind an explicit click.

  The first app is an **offline document anonymizer**. Paste text or open a
  document (PDF / Office / text, parsed locally via the existing officeparser
  pipeline) and it detects + redacts PII — emails, phone numbers, credit cards
  (Luhn), SSNs, IPs, MACs, IBANs (mod-97), URLs — plus a custom-terms list and an
  **on-device NER** model (`Xenova/bert-base-NER`, ~109 MB, downloaded on install)
  for names, organizations and locations. Redaction runs entirely in the renderer
  (`@moxxy/anonymizer`, a new pure, dependency-free, network-free engine) with
  labeled / pseudonym / hash styles. **Documents never leave the machine**: the
  analyze path touches no provider/runner/network, the CSP `connect-src` stays
  local-only (the NER model is served from a confined `moxxy-app://` scheme over
  `userData/moxxy-apps`), and the engine's emptiness of dependencies is enforced by
  a unit test.

### Patch Changes

- Updated dependencies [c058735]
  - @moxxy/anonymizer@0.1.0
  - @moxxy/desktop-ipc-contract@0.8.0
  - @moxxy/desktop-host@0.6.0
  - @moxxy/client-core@0.8.0
  - @moxxy/ipc-server-ws@0.1.16
  - @moxxy/plugin-channel-mobile@0.1.17
  - @moxxy/client-platform-web@0.1.17
  - @moxxy/cli@0.13.1

## 0.9.1

### Patch Changes

- 897a1fc: Quality sweep, wave 7 (review long-tail triage — final cluster)

  Triaged the audit's low-severity review long-tail: fixed the genuine
  correctness/robustness items (each behavior-preserving + a regression test) and
  consciously declined the subjective/stale nitpicks with a recorded rationale.

  Representative fixes: OAuth `countTokens` now refreshes a near-expiry token
  (was silently degrading to the estimate); desktop `ConnectionScreen` handles a
  rejected (not just `{ok:false}`) update promise and names the real cause;
  `BrowserPane` `preventDefault`s the keys it forwards; `useStepFlow` pins the
  cursor to the shown step id so a late-applying step can't bounce the user; plus
  assorted small robustness fixes across core/cli/plugins. Also replaced bare
  `Function`-typed test casts with proper signatures (net lint improvement).

  This is the last audit cluster — every finding in
  `.claude/audits/quality-sweep-findings.json` is now either fixed or consciously
  resolved with a rationale.

- Updated dependencies [897a1fc]
- Updated dependencies [897a1fc]
  - @moxxy/workflows-builder@0.1.9
  - @moxxy/runner@0.2.8
  - @moxxy/plugin-vault@0.0.21
  - @moxxy/sdk@0.14.4
  - @moxxy/cli@0.13.1
  - @moxxy/client-core@0.7.1
  - @moxxy/desktop-host@0.5.7
  - @moxxy/ipc-server-ws@0.1.15
  - @moxxy/plugin-stt-whisper-codex@0.0.21
  - @moxxy/chat-model@0.2.1
  - @moxxy/desktop-ipc-contract@0.7.6
  - @moxxy/plugin-channel-mobile@0.1.16
  - @moxxy/client-platform-web@0.1.16

## 0.9.0

### Minor Changes

- 27bfaf6: feat(collaborative): agentic collaborative mode — a team of separate agents working in parallel

  A new selectable `collaborative` mode runs a _team_ of full, **separate** agent
  runner processes on one task (instead of in-process subagents). An **architect**
  agent designs the plan + shared **contracts** and proposes the roster (you
  approve/adjust); **implementer** agents then build in parallel, each in its own
  git **worktree**, coordinating over a new cross-process **collaboration hub**:

  - **`@moxxy/plugin-collab`** — the hub: a unix-socket message bus, a task board
    that doubles as an exclusive **file-lock** arbiter, a **contract registry**
    (publish → propose-change → ack → commit), **peer-read** (one agent reads
    another's in-progress files), crash detection, and **human step-in**
    (pause / resume / directive) — plus the peer `collab_*` tools and the
    `/collab_say` `/collab_direct` `/collab_pause` `/collab_resume` commands.
  - **`@moxxy/mode-collaborative`** — the coordinator (`collaborative`) + the
    internal `collab-architect` / `collab-peer` modes, the peer-process supervisor,
    the git worktree + **staged, ownership-resolved merge** engine (the user's
    branch is only advanced on a clean, atomic promote; conflicts never leave
    markers), and a user-configurable `CollabConfig`. Falls back to a **sequential
    single-workspace** run when git is unavailable (e.g. desktop users without git).
  - **`moxxy agent`** — an internal headless peer-runner subcommand.
  - **UI** — a folded `CollaborationBlock` in `@moxxy/chat-model`; an inline
    team-summary card in chat; and a dedicated **Collaborate** desktop workspace
    (agents · tasks · contracts rail, a `# All` / `@agent` channel selector, and a
    step-in composer) plus a compact TUI `collab` view.

  No runner-protocol bump (the hub has its own versioned protocol; collaboration
  events ride the existing `plugin_event` stream).

### Patch Changes

- 0c86701: fix(surfaces): make the terminal a real PTY + offer to install the browser engine

  **Terminal — the root cause it never accepted input.** node-pty ships its macOS
  `spawn-helper` binary without the executable bit, and several install/repack
  paths (npm into the desktop's CLI prefix, pnpm's content store) keep it that way.
  node-pty then loads fine but `pty.spawn` throws `posix_spawnp failed`, which was
  silently swallowed into the piped fallback — a shell with no TTY line discipline,
  so a viewer's Enter (`\r`) never reaches it and nothing echoes. The pane looked
  alive (it showed a prompt) but ignored every keystroke. This affected dev and
  packaged builds alike, which is why earlier UI/sizing/ref-count fixes didn't
  help. Fix: `pty.ts` now repairs the `spawn-helper` exec bit before spawning and
  retries once; the installer chmods it after `npm install` too. When a real PTY
  genuinely can't start, the pane shows an honest "Terminal unavailable" status
  instead of a silently-dead box.

  **Browser — offer to install Playwright instead of erroring.** When the
  `playwright` npm package is missing, the browser surface now reports a distinct
  `needs-install` state and shows an **Install browser engine (~200MB)** button.
  On click it installs the npm package + the Chromium engine with live progress in
  the pane, restarts the sidecar, and resumes — no manual `npm i playwright` in the
  install dir.

- Updated dependencies [27bfaf6]
- Updated dependencies [0c86701]
  - @moxxy/cli@0.13.0
  - @moxxy/chat-model@0.2.0
  - @moxxy/client-core@0.7.0
  - @moxxy/desktop-host@0.5.6
  - @moxxy/client-platform-web@0.1.15

## 0.8.9

### Patch Changes

- 5f20dab: Quality sweep, wave 6 (god-file decomposition — atomic modules)

  Behavior-preserving structural refactor: the largest god-files are split into
  focused, single-responsibility sibling modules and re-exported from their
  original paths, so every existing import and the public API are byte-identical
  (verified by typecheck + check:deps + the existing test suites).

  - runner: `RemoteSession` (1145→789 LOC) → per-surface `client-views/*`;
    `RunnerServer` (781→509 LOC) → per-domain `handlers/*`. Wire protocol unchanged.
  - `@moxxy/sdk`: `mode-helpers.ts` (797 LOC) → `mode/{project-messages,collect-stream,single-shot,stuck-loop,stable-hash}.ts`, barrel exports byte-identical.
  - plugin-workflows DAG executor, plugin-webhooks tools, plugin-self-update
    core-tools split into per-concern/per-tool modules.
  - desktop: electron `main/index.ts`, `WorkflowCanvas.tsx` (→ `canvas-graph` +
    camera/drag hooks), `Composer.tsx` decomposed; pure helpers now unit-tested.
  - `desktop-ipc-contract` barrel split into per-domain files (re-exported).
  - cli `setup/builtins.ts` + `setup/workflows.ts` decomposed into composables.
  - core `PluginHost` registration/unregistration is now driven by one
    `REGISTRY_KINDS` table (was 2 parallel hardcoded 16-entry lists); shared
    `PluginHostOptions` extracted to a leaf to keep the host/table dependency
    one-directional (no import cycle).

  Cross-package moves (e.g. relocating voice tools to a new package) were
  deferred — they change package boundaries and belong in their own PRs.

- Updated dependencies [5f20dab]
  - @moxxy/sdk@0.14.3
  - @moxxy/cli@0.12.8
  - @moxxy/chat-model@0.1.5
  - @moxxy/client-core@0.6.5
  - @moxxy/desktop-host@0.5.5
  - @moxxy/desktop-ipc-contract@0.7.5
  - @moxxy/ipc-server-ws@0.1.14
  - @moxxy/plugin-channel-mobile@0.1.15
  - @moxxy/plugin-stt-whisper-codex@0.0.20
  - @moxxy/plugin-vault@0.0.20
  - @moxxy/runner@0.2.7
  - @moxxy/workflows-builder@0.1.8
  - @moxxy/client-platform-web@0.1.14

## 0.8.8

### Patch Changes

- e070b38: feat(desktop): Files explorer in the context rail

  Adds a **Files** option to the context-rail dropdown — a workspace file explorer
  that browses the full directory tree and previews any file's contents (via
  `workspace.readFile`). Unlike the existing **Files changed** option, it is always
  available (no git repo required) so you can read/preview workspace files in any
  project. Clicking a file opens the shared menu to Add it to the agent or Open it
  in the viewer.

  The click menu + list chrome shared by the two file panes are factored out into
  `FilePaneShared.tsx` so "Files changed" and "Files" can't drift apart.

- ff73468: Quality sweep, wave 5 (safe longtail — coverage + mechanical consistency/perf)

  The additive/mechanical slice of the audit's low-severity long-tail; subjective
  nitpicks and anything behavior-risky were deferred (tracked in `archived backlog`).
  Behavior-preserving except the small fixes noted, each covered by a test.

  - **Coverage:** focused unit tests for previously-untested pure logic —
    command-palette parsers, chat suggestions, prompt reducer + escape-sequence
    matcher, slash-command matcher, config appliers, provider-admin `configure`,
    url-safety scheme table, vault placeholder resolution, and more.
  - **Mechanical consistency/perf:** resolve vault object properties concurrently
    (key-order preserved), hoist per-row `stdout.columns`/`descWidth` reads out of
    the TUI tool list, drop a no-op identity `useMemo`, and a few small bounded
    fixes. A desktop latest-block cache-key bug (64-char-prefix collision) was
    fixed while adding its test.

- Updated dependencies [ff73468]
  - @moxxy/cli@0.12.7

## 0.8.7

### Patch Changes

- 091ef41: Quality sweep, wave 4 (Tier-3 safe subset — coverage + mechanical cleanup)

  Largely additive and behavior-preserving (every behavioral change is tested):

  - **Test coverage** for previously under-tested critical subsystems: core surface
    host multiplexer, runner surface RPC + `surface.data` broadcast, desktop-host
    git porcelain/diff + provider-discovery + prefs + onboarding + surface relay,
    config loader, skill-draft fence extraction, and more.
  - **Real bugs found while adding coverage:** desktop-host git `-z` rename parsing
    emitted a phantom `ChangedFile`; untracked-file diff used a hardcoded POSIX
    `/dev/null` (now `os.devNull`); `fetchProviderModels` could hang (now a 15s
    `AbortSignal.timeout`).
  - **Mechanical cleanup:** removed proven-dead exports/params, tightened weak
    types (dropped `as never` / unchecked double-casts, exhaustive switches),
    consolidated duplicated `<NAME>_API_KEY` slug + config up-walk helpers.

  Risky/voluminous Tier-3 (god-file decomposition, the long-tail review/test-gap/
  consistency/perf clusters) remains tracked in `archived backlog` as the standing
  journal.

- Updated dependencies [091ef41]
  - @moxxy/sdk@0.14.2
  - @moxxy/cli@0.12.6
  - @moxxy/chat-model@0.1.4
  - @moxxy/client-core@0.6.4
  - @moxxy/desktop-host@0.5.4
  - @moxxy/desktop-ipc-contract@0.7.4
  - @moxxy/ipc-server-ws@0.1.13
  - @moxxy/plugin-channel-mobile@0.1.14
  - @moxxy/plugin-stt-whisper-codex@0.0.19
  - @moxxy/plugin-vault@0.0.19
  - @moxxy/runner@0.2.6
  - @moxxy/workflows-builder@0.1.7
  - @moxxy/client-platform-web@0.1.13

## 0.8.6

### Patch Changes

- 640d036: perf(chat-model): incrementalize the per-turn block fold (kill the O(n²)/turn re-fold)

  Both the desktop Transcript and the TUI ChatView re-folded the ENTIRE growing
  event array via `pairToolEvents` on every committed event — k full O(n) walks
  per turn, degrading to O(n²) over a session. The fold body is now lifted into a
  reusable `stepFold(state, event)` (the verbatim old loop body) shared by the
  batch `pairToolEvents` and a new `IncrementalFold` that keeps the folded block
  tree alive across renders and re-folds only the unsettled tail past a
  `(version, prefixLength)` high-water mark. `syncTo` extends the prefix on a pure
  append and rebuilds only when it shifts (scroll-up prepend, /clear). A golden
  test feeds many recorded sequences (skill scopes, live tools, subagents, orphan
  results, reasoning, file diffs) one event at a time and asserts the incremental
  tree is byte-identical to `pairToolEvents(fullPrefix)` after EVERY event, plus a
  counter assertion that a k-event turn does O(k) — not O(k²) — step work.

  Also: the TUI settled-prefix scan resumes from its high-water mark instead of
  re-walking from index 0; `WorkflowCanvas` memoizes `topoOrder` on a geometry-free
  topology signature so a node drag no longer recomputes the O(V+E) fold per
  mousemove; and `usage.perCall` is head-capped at 200 entries (lossless for the
  meter — totals still fold every call).

- 640d036: Performance pass (audit-driven, golden-tested for byte-identity)

  Algorithmic-complexity fixes; every algorithm-shape change is guarded by a test
  asserting the new path is byte-identical to the old, so behaviour is unchanged.

  - **Event log / projection (`@moxxy/sdk`, `@moxxy/core`, `@moxxy/runner`):**
    index `EventLog.ofType`/`byTurn` (O(n) filter → O(matches), property-tested
    equal to the old filter); `applyLazyTools` single-partition + index-backed
    loaded-tool scan; `projectMessages` binary-cursor compaction-range lookup;
    `computeElisionState` fused passes + no redundant sort; `surfaceInputParamsSchema`
    O(keys) size guard instead of `JSON.stringify` per frame.
  - **Chat-model block fold (`@moxxy/chat-model`, `@moxxy/client-core`, TUI,
    desktop):** the O(n²)/turn re-fold is now incremental — only the unsettled tail
    re-folds, keyed on a high-water mark — with a golden test feeding events one at
    a time and asserting deep-equality with a full re-fold after every event. Bounds
    the live in-memory log / `seenIds` / `usage.perCall`; memoizes the workflow
    canvas topology so a node drag no longer recomputes it per pointer-move.
  - **Quadratic / unbounded hotspots:** `UsagePanel` peak via reduce (was a
    `Math.max(...series)` spread that RangeError'd on long sessions), `grep` file
    size cap + binary skip, `StreamingPreview` incremental last-line (fixed an
    infinite loop on leading-newline content), terminal sentinel-regex compiled
    once + tail scan, webhooks parse-body-once, scheduler batched schedule
    reconcile, `runProcess` concat-once, and a one-time session-log `ensureReady`.

- Updated dependencies [640d036]
- Updated dependencies [640d036]
  - @moxxy/chat-model@0.1.3
  - @moxxy/client-core@0.6.3
  - @moxxy/sdk@0.14.1
  - @moxxy/cli@0.12.5
  - @moxxy/client-platform-web@0.1.12
  - @moxxy/desktop-host@0.5.3
  - @moxxy/desktop-ipc-contract@0.7.3
  - @moxxy/ipc-server-ws@0.1.12
  - @moxxy/plugin-channel-mobile@0.1.13
  - @moxxy/plugin-stt-whisper-codex@0.0.18
  - @moxxy/plugin-vault@0.0.18
  - @moxxy/runner@0.2.5
  - @moxxy/workflows-builder@0.1.6

## 0.8.5

### Patch Changes

- 1e1b1d3: Fix the desktop agentic surfaces being undrivable: you couldn't type into the
  terminal and the browser wouldn't navigate.

  - **Surfaces were destroyed out from under their viewer (core).** A surface is
    shared (the agent's tool + the viewer drive one PTY/page), but `SurfaceHost`
    tore the instance down on the first `close`. React StrictMode (dev) makes that
    routine: it mounts → unmounts → remounts, so the first mount's late-resolving
    `open` fires a `close` that destroyed the instance the remount had just
    attached to. Output kept flowing (from the snapshot) so it looked alive, but
    `surface.input`/`surface.resize` then hit a missing instance and were silently
    dropped — no typing, no navigation, no resize, no error. Fixed with viewer
    ref-counting: the instance is only torn down when the last viewer detaches.
  - **Terminal mounted at the wrong width (desktop).** The context rail animated
    its width open, so xterm's `fit()` measured a mid-slide sliver and the shell
    drew its prompt hard-wrapped narrow (which xterm won't reflow). The rail now
    snaps open so the pane is full-width at mount; the fit is rAF-debounced +
    width-guarded, and the terminal is focused on attach.

- Updated dependencies [1e1b1d3]
  - @moxxy/cli@0.12.4

## 0.8.4

### Patch Changes

- e1fb6a6: Quality sweep, wave 2 (audit-driven, all gates green)

  Continues the 2026-06-18 monorepo sweep (`.claude/audits/`). Behavior is
  unchanged except for the documented bug fixes; every fix ships with a test.

  - **Dedup/generics onto shared homes:** route home-path derivations through the
    SDK `moxxyHome`/`moxxyPath` (fixes a latent `MOXXY_HOME` mismatch), one shared
    `refreshAndStore` for OAuth, a shared external-store helper in client-core, and
    one-shot provider calls routed through the shared SDK collector.
  - **Confirmed logic/correctness fixes (~50):** workflows (yaml block-scalar
    comment corruption, loop-exit determinism, hard-failure wave break, nested
    awaitInput, resume re-emit, sibling-name run resolution, paused-run reporting),
    desktop/client (SkillsView edit-clobber, command-palette dispatch, StrictMode
    double-IPC, ask-respond failure recovery, onboarding unhandled rejection, mic
    stream leak), and assorted fixes across core/cli/channels/providers/isolators.

- Updated dependencies [e1fb6a6]
- Updated dependencies [e1fb6a6]
- Updated dependencies [e1fb6a6]
  - @moxxy/sdk@0.14.0
  - @moxxy/cli@0.12.3
  - @moxxy/chat-model@0.1.2
  - @moxxy/client-core@0.6.2
  - @moxxy/desktop-host@0.5.2
  - @moxxy/desktop-ipc-contract@0.7.2
  - @moxxy/ipc-server-ws@0.1.11
  - @moxxy/plugin-channel-mobile@0.1.12
  - @moxxy/plugin-stt-whisper-codex@0.0.17
  - @moxxy/plugin-vault@0.0.17
  - @moxxy/runner@0.2.4
  - @moxxy/workflows-builder@0.1.5
  - @moxxy/client-platform-web@0.1.11

## 0.8.3

### Patch Changes

- 89ad994: Repo-wide quality + performance sweep (audit-driven, all gates green)

  A monorepo audit (report in `.claude/audits/quality-sweep-2026-06-18.md`) drove
  three test-backed waves. Behavior is unchanged except for the bug fixes below.

  **SDK (new public helpers):** `assertNever`, `writeFileAtomicSync`,
  `compareSemver`/`parseSemverCore`, and `countNodes` are now exported from
  `@moxxy/sdk` as the single home for those patterns.

  **Dead code & consistency:** removed the orphaned CDP screencast plumbing in
  `plugin-browser` and ~16 other proven-unused exports/modules; replaced the only
  banned private-field-poke cast with a DI seam; deduped repeated helpers onto
  shared homes (SearchBox, diff helpers, token estimate, semver, countNodes).

  **Security / correctness fixes:** view-spec `isSafeViewUrl` whitespace XSS
  bypass (parser + renderer walls); capability-broker SSRF-via-redirect,
  symlink/TOCTOU, and unbounded-buffer hardening; permission deny-rules now fail
  closed on an invalid regex; OAuth refresh race + stale-token-field fixes;
  isolator SIGKILL escalation, cwd, and abort-signal wiring; bounded validation on
  remote-reachable IPC commands; refusal to overwrite a built-in provider; an
  unbounded `completedTurns` leak; and several resource/timer/listener leaks.

  **Generics & atomicity:** extracted `ActiveDefRegistry`/`DefMapRegistry` bases
  (8 copy-paste registries → thin subclasses) and `defineOpenAICompatProvider`
  (per-vendor copy-paste collapsed); closed invariant-#5 gaps by adding
  per-instance mutexes + atomic writes to the file-backed stores that lacked them.

  Larger/riskier items (the O(n²) chat-model fold rewrite, a generic JSON store,
  god-file splits, and the long-tail findings) are tracked in `archived backlog` for
  focused follow-up PRs rather than bundled here.

- Updated dependencies [89ad994]
  - @moxxy/sdk@0.13.0
  - @moxxy/cli@0.12.2
  - @moxxy/chat-model@0.1.1
  - @moxxy/client-core@0.6.1
  - @moxxy/desktop-host@0.5.1
  - @moxxy/desktop-ipc-contract@0.7.1
  - @moxxy/ipc-server-ws@0.1.10
  - @moxxy/plugin-channel-mobile@0.1.11
  - @moxxy/plugin-stt-whisper-codex@0.0.16
  - @moxxy/plugin-vault@0.0.16
  - @moxxy/runner@0.2.3
  - @moxxy/workflows-builder@0.1.4
  - @moxxy/client-platform-web@0.1.10

## 0.8.2

### Patch Changes

- 0b8ec6f: Desktop terminal surface: fix the prompt rendering one character per line (and
  being hard to type into). The earlier fix guarded xterm's `fit()` but left the
  context rail's width _animation_ in place, so `fit()` still measured a mid-slide
  sliver and pushed ~2 columns to the PTY as its first size — the shell drew its
  prompt hard-wrapped to that width, and since xterm only reflows its own
  soft-wraps (not shell-hard-wrapped output) it stayed stacked even after the pane
  was full width. Drop the rail's width transition so the pane is at its real width
  the instant it mounts (the first fit — and the PTY's first resize — is therefore
  correct), keep the rAF-debounced, width-guarded fit for later user resizes, and
  focus the terminal on attach. Verified in a headless-chromium harness: the
  prompt's draw width goes from ~10 cols (animated) to the full 53 (snap-open).

## 0.8.1

### Patch Changes

- a50685b: fix(desktop): correct self-update feed asset names + modernise the native build

  - **Self-update 404 on macOS and Windows.** `productName` ("MoxxyAI Workspaces") has a space, and with no explicit `artifactName` the mac/win artifacts inherited it. electron-builder wrote that space as a hyphen into `latest-mac.yml`/`latest.yml` while GitHub rewrote it to a dot in the uploaded asset, so electron-updater built a download URL that didn't exist (e.g. `…/desktop-v0.8.0/MoxxyAI-Workspaces-0.8.0-arm64-mac.zip`). Mac and Windows now use a space-free `artifactName` (`moxxy-desktop-*`), matching Linux, so the feed path, the on-disk file, and the GitHub asset name all agree and `app.updateShell` resolves. (Releases ≤ 0.8.0 keep the broken names; this only fixes forward.)
  - **node-gyp modernised.** Pinned `node-gyp` to `^11.5.0` via root `pnpm.overrides` (was 9.4.1, which `@electron/rebuild` drives to compile `node-pty`) and removed the CI Python 3.11 pin — node-gyp 11 is Python-3.12-native. The Windows leg stays on `windows-2022` because no released node-gyp detects Visual Studio 2026 yet.

- 22b2c3c: Fix three bugs in the desktop agentic surfaces (terminal / browser / resizable rail):

  - **Rail wasn't resizable.** The drag handle is absolutely positioned, but
    `.col-rail` had no `position`, so it anchored to a far ancestor and landed
    off-screen — the divider looked draggable but nothing grabbed it. Anchor the
    handle to the rail, keep it inside the clip box, and drop the width transition
    mid-drag so the rail tracks the pointer 1:1.
  - **Terminal was shredded and unusable.** xterm's `fit()` ran synchronously on
    mount while the rail was still sliding open (≈0 width), locking the terminal —
    and the PTY it resized — to ~1–2 columns, so every character wrapped. Fit only
    once the pane has real layout (deferred + `ResizeObserver`-driven, width-guarded),
    and focus the terminal once the surface is attached so typing works immediately.
  - **Browser was stuck on "Loading…".** The CDP `Page.startScreencast` push emits
    no frames for a blank/static/headless page and swallowed its own failure, so the
    pane spun forever. Stream the page by polling a JPEG `frame` (always yields a
    frame, works on any Playwright browser) and surface a real error/launch status
    instead of an indefinite spinner.

- de7c7d3: desktop: the Skills settings tab now matches the MCP and Vault tabs. Its empty state uses the shared compact icon + text `EmptyState` instead of a bespoke hero with an oversized animated logo and duplicate create buttons; the create/generate actions already live in the shared tab header.
- Updated dependencies [22b2c3c]
  - @moxxy/cli@0.12.1

## 0.8.0

### Minor Changes

- 33e9640: Agentic surfaces: repurpose the desktop context rail into a dropdown of shared,
  agent-drivable panes.

  - New swappable **Surface** block in the SDK (`defineSurface`, `SurfaceRegistry`,
    `SurfaceHost`) + runner protocol **v8** (`surface.*` methods + `surface.data`
    stream) so a runner-owned interactive resource (a PTY, a browser page) streams
    to a thin client and takes its input back — no reverse RPC.
  - **Terminal** (`@moxxy/plugin-terminal`): a shared shell the user and the agent
    drive together via a new `terminal` tool; rendered live with xterm.js. Ships a
    real PTY via node-pty (optional native dep, N-API) with a dependency-free
    piped-shell fallback.
  - **Browser**: a live, in-window view of the agent's Playwright page on
    `@moxxy/plugin-browser`, streamed over a CDP screencast (`Page.startScreencast`)
    — the user and agent share one page; clicks/keys/scroll/navigation are proxied
    to it.
  - **Files changed**: a git-aware file list with the diff on the right; clicking a
    file opens a dropdown to Add it to the agent or Open it (diff/content). New
    `workspace.readFile` + `git.{isRepo,status,diff}` desktop IPC.
  - The context button now opens a dropdown (Terminal / Files changed / Browser)
    instead of toggling; the rail is drag-resizable with a persisted width.

- 143264a: Desktop OAuth providers now sign in for real instead of showing a "run `moxxy login` in a terminal" hint.

  Settings → Providers (and the onboarding wizard) drive a shared `OAuthSignIn` flow that spawns `moxxy login <provider>`, opens the browser, and — for out-of-band providers like `claude-code` — collects the pasted `claude setup-token` or `code#state` in the UI (browser-authorize primary, token paste as a fallback). Loopback providers (openai-codex) keep their automatic browser+callback flow.

  Mechanics: `moxxy login --stdin-prompts` relays each interactive prompt to the host as a NUL-bracketed marker on stdout (new `encodeLoginPrompt` / `createLoginStreamScanner` in `@moxxy/sdk`) and reads answers as stdin lines, so a GUI host can drive the paste flow without a TTY. The desktop exposes this via new `provider.login.start` / `answer` / `cancel` IPC commands and `provider.login.prompt` / `output` / `done` events; the dead `onboarding.runProviderLogin` command was removed. `onboarding.providerAuthKind` now derives a provider's auth kind from the runner's registry (fixing `claude-code` being mis-detected as an API-key provider) instead of a hardcoded list.

- 951f374: Make the model's reasoning visible, and redesign sub-agents as a collapsible group.

  **Reasoning preview (per-provider, Codex-style between calls).** When enabled, the model's
  thinking now streams live (replacing the silent "thinking…" dots) and is kept as a dim,
  collapsible "Thinking" block interleaved with the tool calls it precedes — so you can see what
  the model is doing instead of waiting out a multi-second pause. Because reasoning is finalized
  once per provider round, summaries land naturally between tool batches.

  It's gated per provider/model via a new `ModelDescriptor.supportsReasoning` capability and turned
  on with `config.context.reasoning` (`true`, or `{ effort: 'low' | 'medium' | 'high' }`):

  - **Anthropic / Claude Code** — adaptive thinking with summarized display; the signed thinking
    block round-trips so interleaved-thinking tool-use continuations stay valid.
  - **OpenAI Codex** — surfaces the reasoning summary it already requests (previously discarded).
  - **OpenAI** — `reasoning_effort` for the gpt-5 family plus the `reasoning_content` summary that
    OpenAI-compatible reasoning backends stream.

  New SDK surface: a `reasoning` `ContentBlock`, `reasoning_delta`/`reasoning_signature`
  `ProviderEvent`s, `reasoning_chunk`/`reasoning_message` events, a `ProviderRequest.reasoning`
  knob, and `ModelDescriptor.supportsReasoning`. No runner protocol bump — reasoning events ride
  the existing event channel.

  **Grouped sub-agents view.** A `dispatch_agent` fan-out now renders as one collapsible group —
  a header (`N Explore agents finished`) over a tree of per-agent rows showing each agent's tool-use
  count, **token usage**, and status — instead of one block per child. Per-agent token totals and the
  agent kind are forwarded on the `subagent_*` events; both the desktop and TUI render the new tree.

### Patch Changes

- 7366a09: Add a cross-channel file-diff preview for the Write/Edit tools. Every surface
  now shows what changed when the agent writes a file — a classic diff of the
  changed slices (±2 context lines) with line numbers, `+`/`-` markers, and
  green/red line backgrounds, plus a "Added N lines, removed M lines" summary.

  - The tools return a structured, channel-agnostic payload (`ToolDisplayResult`
    = `{ forModel, display }`); the model still sees only a short summary line, so
    the diff never bloats the context window.
  - TUI: an inline highlight preview; `Ctrl+O` expands the changed files.
  - Desktop: a diff card; click to expand the full set of hunks.
  - Web / Telegram / mobile each render the same payload natively.

  New public SDK surface (`@moxxy/sdk` and the dependency-free `@moxxy/sdk/tool-display`
  subpath for browser/React-Native consumers): `FileDiffDisplay`, `DiffHunk`,
  `DiffLine`, `DiffRow`, `ToolDisplay`, `ToolDisplayResult`, and the helpers
  `isToolDisplayResult`, `isFileDiffDisplay`, `fileDiffSummary`, `fileDiffVerb`,
  `diffGutterNo`, `toDiffRows`.

- Updated dependencies [33e9640]
- Updated dependencies [143264a]
- Updated dependencies [7366a09]
- Updated dependencies [951f374]
  - @moxxy/sdk@0.12.0
  - @moxxy/cli@0.12.0
  - @moxxy/desktop-ipc-contract@0.7.0
  - @moxxy/desktop-host@0.5.0
  - @moxxy/chat-model@0.1.0
  - @moxxy/client-core@0.6.0
  - @moxxy/ipc-server-ws@0.1.9
  - @moxxy/plugin-channel-mobile@0.1.10
  - @moxxy/plugin-stt-whisper-codex@0.0.15
  - @moxxy/plugin-vault@0.0.15
  - @moxxy/runner@0.2.2
  - @moxxy/workflows-builder@0.1.3
  - @moxxy/client-platform-web@0.1.9

## 0.7.2

### Patch Changes

- Updated dependencies [9f86a7b]
  - @moxxy/cli@0.11.0

## 0.7.1

### Patch Changes

- c15a45a: "Requires full update" releases now install themselves. New `app.updateShell` IPC drives electron-updater against a generic feed pinned at the exact `desktop-v<version>` release assets (GitHub latest/atom discovery can't parse `desktop-v*` tags), streaming download progress over `app.update.progress` and quit-and-installing on completion; the banner/Settings CTA becomes "Update app" with the release page kept as a fallback once an automatic attempt fails. macOS builds add a `zip` target so Squirrel.Mac can apply them, and desktop releases are no longer marked "Latest" on GitHub (`make_latest: false`).
- cc698ca: Two desktop fixes. (1) Fresh OAuth sign-up no longer strands the window on the Account Portal profile page: the portal-recovery net now also watches in-page (SPA) navigations — the portal's post-transfer router push to `/user` never fired `did-navigate` — and puts a 30s watchdog on the automatic `#/sso-callback` leg so a dead transfer page recovers into the app (where the boot sweep completes the sign-up) instead of requiring a restart. (2) Installing a full app update now actually runs it: the bootstrap's bundle gate gained a floor-version check (`older-than-floor` reject + active-pointer cleanup), so a hot-update override staged by a PREVIOUS install can no longer outrank the freshly installed shell — previously a stale 0.6 override kept booting over a newly installed 0.7.0, which then re-demanded the full installer forever.
- Updated dependencies [c15a45a]
- Updated dependencies [cc698ca]
  - @moxxy/desktop-host@0.4.1
  - @moxxy/desktop-ipc-contract@0.6.1
  - @moxxy/client-core@0.5.1
  - @moxxy/ipc-server-ws@0.1.8
  - @moxxy/plugin-channel-mobile@0.1.9
  - @moxxy/client-platform-web@0.1.8
  - @moxxy/cli@0.10.0

## 0.7.0

### Minor Changes

- aacdf1d: Desktop: live registry refresh + interactive provider management.

  The runner now broadcasts `info.changed` after every completed turn, so registry changes made by tools inside a conversation (provider_add, mcp_add, workflow_create, skill writes, …) reach attached clients; the desktop forwards the push to the renderer (`session.info.changed` → `SESSION_INFO_REFRESH_EVENT`) and the Settings panel re-fetches live — no more app restart to see an agent-added provider.

  Settings → Providers is now interactive: enable/disable any provider (runner protocol v7 `provider.setEnabled`, persisted to `preferences.json#disabledProviders` and honored by boot's activation walk; disabling the ACTIVE provider is refused), and a Configure sheet sets the API key (vault + live readiness re-probe via `provider.refreshReady`) and, for runtime-registered providers, the stored baseURL/default model (`provider.configure` through the new `SessionLike.providerAdmin` view). OAuth providers get a `moxxy login` hint instead of a key form.

### Patch Changes

- 358a565: Sidebar polish: workspace rows now carry a single color-tinted folder icon (replacing the grid glyph), row actions ([+] new session, ⋯ menu) are hover-only and overlay the right edge of the name with a gradient fade instead of reserving width — so workspace and session names use the full row when idle — and the sidebar widened 232px → 272px for readable first-prompt titles. desktop-ui gains a `folder` icon.
- Updated dependencies [aacdf1d]
- Updated dependencies [358a565]
  - @moxxy/sdk@0.11.0
  - @moxxy/cli@0.10.0
  - @moxxy/desktop-ipc-contract@0.6.0
  - @moxxy/desktop-host@0.4.0
  - @moxxy/client-core@0.5.0
  - @moxxy/desktop-ui@0.1.0
  - @moxxy/plugin-stt-whisper-codex@0.0.14
  - @moxxy/chat-model@0.0.14
  - @moxxy/ipc-server-ws@0.1.7
  - @moxxy/plugin-channel-mobile@0.1.8
  - @moxxy/plugin-vault@0.0.14
  - @moxxy/runner@0.2.1
  - @moxxy/workflows-builder@0.1.2
  - @moxxy/client-platform-web@0.1.7

## 0.6.0

### Minor Changes

- 0e1fb70: Sidebar redesign: every workspace is now a collapsible folder with its sessions nested beneath it (collapse state persists per workspace), a new-session [+] sits on each workspace row, and sessions are auto-titled from their first prompt (display-only, derived from the runner's meta sidecar at list time — also served to mobile via sessions.list) while staying renameable inline. client-core's useDesks gains desk-scoped session ops (createSession/setActiveSession/renameSession/removeSession) so the tree can operate across all workspaces at once.

### Patch Changes

- Updated dependencies [0e1fb70]
  - @moxxy/desktop-host@0.3.0
  - @moxxy/client-core@0.4.0
  - @moxxy/client-platform-web@0.1.6

## 0.5.4

### Patch Changes

- d3c1e26: Fix desktop sign-in never creating accounts for new users ("External account not found"). The account-portal recovery net no longer kills the portal's `/sign-in` + `/sign-up` pages — the OAuth sso-callback leg that converts a new-user sign-in into a sign-up runs there — and the renderer now sweeps up any dangling transferable OAuth attempt on boot and completes the sign-up + sign-in itself (`OAuthTransferBridge`), with a `clerk-captcha` mount node so bot-protection challenges can render outside the prebuilt components.
- Updated dependencies [d3c1e26]
- Updated dependencies [1450973]
- Updated dependencies [fee0523]
- Updated dependencies [5ab6c78]
  - @moxxy/desktop-host@0.2.1
  - @moxxy/cli@0.9.0

## 0.5.3

### Patch Changes

- Updated dependencies [54526cc]
  - @moxxy/plugin-channel-mobile@0.1.7
  - @moxxy/cli@0.8.2

## 0.5.2

### Patch Changes

- e2cea1b: The chat transcript sticks to the bottom while the agent streams a reply. If you scroll up, autoscroll pauses and a floating ↓ button appears (with a dot when new content arrives below); clicking it — or scrolling back down yourself — jumps to the latest message and re-enables autoscroll.

## 0.5.1

### Patch Changes

- ef314cb: Sidebar redesign: the WORKSPACES tree is replaced by a Slack-style workspace switcher — a roomy card showing the current workspace (name wraps instead of truncating, with a session count) that opens a dropdown to switch, remove, or create workspaces — and the active workspace's sessions become a flat, full-width list under a "Sessions" header with a [+] button. Row actions (rename/delete) move behind a hover-only ⋯ menu instead of always-visible icons. The Workflows view also gains a "Generate with AI" button — like Skills/MCP/Providers, it opens the ask-moxxy prompt box and the agent builds the workflow in the background via the `workflow_create`/`workflow_validate` tools, refreshing the list on completion. The switcher is text-only (no monogram tiles), and the sidebar can be collapsed/expanded (button in the rail, expand affordance in the main-pane header, Cmd/Ctrl+B, persisted across restarts).

## 0.5.0

### Minor Changes

- d0e0bd2: Desktop workspaces now hold multiple sessions: desks persist a session list (v1 docs migrate so the first session keeps the desk's id and resumes its existing logs), the runner pool is keyed by session id (one `moxxy serve` per session), new `sessions.list/create/setActive/remove/rename` IPC commands (list/create/setActive/rename remote-allowed for mobile; remove host-only), and the sidebar shows the active desk's sessions with new/rename/delete affordances — `session.newSession` keeps its reset-current semantics. The desktop also gains dark mode (light/dark/system in Settings → Appearance, persisted in prefs, nativeTheme-synced, Clerk modals themed; designed `darkTokens` palette with CI-enforced light/dark parity), the workflow builder becomes a true infinite canvas (pan both axes unbounded, cursor-anchored zoom 10–400%, zoom-to-fit, persisted viewport), and self-update is honest about runner-protocol bumps: such releases report "requires full update" with a release-page link instead of staging a bundle the bootstrap would refuse and claiming success, update diagnostics explain boot-time refusals, and floor boots after a relaunch no longer inherit the previous override's identity.

### Patch Changes

- Updated dependencies [d0e0bd2]
  - @moxxy/desktop-host@0.2.0
  - @moxxy/desktop-ipc-contract@0.5.0
  - @moxxy/client-core@0.3.0
  - @moxxy/design-tokens@0.2.0
  - @moxxy/desktop-ui@0.0.3
  - @moxxy/ipc-server-ws@0.1.6
  - @moxxy/plugin-channel-mobile@0.1.6
  - @moxxy/client-platform-web@0.1.5
  - @moxxy/cli@0.8.2

## 0.4.3

### Patch Changes

- 4c594d8: Wave of desktop/mobile fixes. Runner protocol v6 (additive): clients can supply the turn id (`runTurn.turnId`) so renderer per-turn filters actually match — fixing the silently-broken "generate skill with AI" flow and hidden-turn leaks — and `attach` gains a replay policy (`'full' | 'none' | { tail }`) with EventLog rebase so the desktop no longer replays full session history on app start/desk switch (history comes from the paginated NDJSON log). Desktop settings gain a shared "ask moxxy to do it" background-agent modal: the skill generator is refactored onto it and MCP servers and Providers get Add buttons driving `mcp_add_server`/`provider_add`, with permission asks surfaced in-modal (plus a global ask fallback outside the chat view). Subagents now inherit the parent's resolved model: hallucinated model ids warn and fall back, workflow-trigger spawns use the session's last resolved model, and hardcoded model-id fallbacks are gone. Clerk sign-in returns to the app instead of stranding on the hosted My-account page (explicit fallback redirect URLs + a main-process account-portal recovery handler). Workflow canvas: Delete/Backspace removes the selected node and dropping a connector on empty canvas opens an insert-node menu. Mobile: reconnects re-prime the connection store (fixes the deaf "Connected" state after a runner restart), gateway URL commits on blur, the redundant header actions toggle is gone, menu entries are chips, executed tools open a diagnostics panel on tap, and the QR scanner starts scanning immediately.
- Updated dependencies [4c594d8]
  - @moxxy/runner@0.2.0
  - @moxxy/desktop-host@0.1.8
  - @moxxy/cli@0.8.2
  - @moxxy/ipc-server-ws@0.1.5
  - @moxxy/plugin-channel-mobile@0.1.5

## 0.4.2

### Patch Changes

- 35754ad: Fix packaged-app Google sign-in doing nothing (eternal button spinner): clerk-js's prebuilt sign-in buttons run the provider flow as a TOP-FRAME redirect, not a popup, and the navigation lockdown silently blocked it. `lockDownNavigation` gains an explicit `allowOriginPatterns` allow-list; the main window passes the OAuth hosts plus its own loopback serving origins so the frame can round-trip app → provider → Clerk FAPI → back, while everything else (and the focus window entirely) stays blanket-denied. Also adds `challenges.cloudflare.com` to CSP connect-src per Clerk's documented Turnstile requirements so the sign-up captcha can't dead-end.
- Updated dependencies [35754ad]
  - @moxxy/desktop-host@0.1.7

## 0.4.1

### Patch Changes

- ad989eb: Workflow builder UX: the canvas pans by dragging the background (grab cursor; node drag / connection drag / click-to-deselect unaffected), the header controls (Back / validity badge / Save) align to the name/description input row instead of floating centred, and schema validation errors read as plain English anchored to the step — `step "greet": prompt must not be empty` instead of `steps.0.prompt: String must contain at least 1 character(s)` — so the builder can pin them to the offending node card.
- Updated dependencies [ad989eb]
  - @moxxy/cli@0.8.1

## 0.4.0

### Minor Changes

- b5c0f79: Desktop shell: Chat, Workflows and Settings now share one unified 64px header with a Chat|Workflows switcher in the main pane (the sidebar MENU group is gone — only Settings remains there, and picking a workspace returns to chat). The settings tabs moved into the header (right-aligned; the redundant Refresh button is removed). The workflow builder canvas gains zoom (40–200%): a −/100%/+ control cluster plus pinch / ctrl+wheel zooming anchored at the cursor.

## 0.3.0

### Minor Changes

- be7d33a: Workflow builder: the skill and tool name fields are now dropdowns of what the session actually has registered (with an explicit "(not installed)" marker for saved names that no longer exist, an empty-state message when there are no skills/tools, and a free-text fallback while no session is attached). Also fixes the macOS Dock "exec" ghost: the runner and other run-as-node children are spawned via the app's LSUIElement Helper binary, so they no longer register a second Dock icon.

## 0.2.2

### Patch Changes

- cfff99f: Self-heal the terminal "Update needed to continue" (protocol-incompatible) connection screen: when the spawned runner CLI is older than the app, the screen now offers a primary "Update CLI & reconnect" button that updates the bundled CLI in place (via `app.updateCli`) and re-runs the supervisor connect so the now-newer runner attaches cleanly — no hand-running npm. It shows an in-progress state while updating, surfaces failures with the exact manual `npm install --prefix "<userData>/cli" @moxxy/cli@latest` fallback, and when the app is the older side (a CLI update can't help) shows reinstall-the-app guidance instead of an update button.

## 0.2.1

### Patch Changes

- 270a9a1: Fix the desktop release build: bump `FLOOR_RUNNER_PROTOCOL` to 5 to match `RUNNER_PROTOCOL_VERSION` (the workflow.resume bump in #151 raised the runner protocol to 5 but left the desktop floor at 4, so the release-time lockstep assertion in `build-app-bundle.mjs` failed and the desktop release was skipped). Adds a unit test asserting `FLOOR_RUNNER_PROTOCOL === RUNNER_PROTOCOL_VERSION` so a forgotten floor bump fails normal CI instead of only the release.

## 0.2.0

### Minor Changes

- 218359b: fix(desktop): serve the packaged renderer from `https://desktop.moxxy.ai:<port>` so Clerk **production** keys work.

  A Clerk production key (`pk_live_`) is domain-locked: its Frontend API rejects any `Origin` that isn't `moxxy.ai` or a subdomain. The packaged renderer was served from a loopback IP origin (`http://127.0.0.1:<port>`), which a `pk_live_` key can never accept, so packaged sign-in with a production key silently failed.

  The loopback server now serves over **HTTPS** at `https://desktop.moxxy.ai:<port>` (a `moxxy.ai` subdomain that resolves to `127.0.0.1` via DNS, so traffic stays on-box). HTTPS uses a **self-signed cert** minted on first run and cached under `userData` (no key in the repo/bundle); the main process **scope-trusts** it via a session-level `setCertificateVerifyProc` (the reliable mechanism for loopback HTTPS under Electron's network service — `app.on('certificate-error')` does not fire here and is kept only as a fallback), trusting the cert only for that host + a matching fingerprint (not a blanket `ignore-certificate-errors`). The Host allow-list, CSP, and `allowedRedirectOrigins` now include the `desktop.moxxy.ai` origin; the DNS-rebinding guard stays intact for every other host. Dev (Vite + `pk_test_`) and the file:// fallback are unchanged.

  **Owner setup required** (one-time): add a DNS A-record `desktop.moxxy.ai → 127.0.0.1`, and register the four origins `https://desktop.moxxy.ai:{51789,51790,51791,51792}` in the production Clerk instance's allowed origins. See `docs/desktop-clerk-loopback-subdomain.md`.

- 2796066: feat(workflows): human-in-the-loop awaitInput — resume RPC + operator reply UI (un-gate)

  A workflow step can set `awaitInput: true` to pause and ask the operator a
  question, then continue with their reply. #146 gated this at validate/save time
  because the resume path hadn't shipped. The resume path now ships, so the gate
  is removed.

  - **Un-gate:** `awaitInput: true` is accepted again on **prompt/skill steps**
    (rejected on tool/workflow/logic/loop steps and on a loop body); `draft.ts`
    teaches the mid-run pause flow again with a worked example.
  - **Resume RPC (additive, protocol v5):** new `RunnerMethod.WorkflowResume`
    (`workflow.resume`) — server handler → `session.workflows.resume(runId, reply)`;
    `WorkflowsView.resume` (SDK) + CLI impl over the existing `resumeWorkflowRun`;
    `RemoteSession` client method gated on server protocol `>= 5` with the actionable
    "update the CLI" error (mirrors the v4 builder gate). `MIN_COMPATIBLE` stays at 1.
  - **Desktop / mobile / TUI:** `workflows.resume` added to the desktop IPC contract
    (+ host handler), the MobileSessionHost bridge, and `REMOTE_ALLOWED_COMMANDS`
    (RESPOND-only — answering a question the workflow asked, like `ask.respond`).
    Operator reply UI: desktop paused-workflow card (new client-core
    `usePausedWorkflows` hook) and TUI inline reply in the `/workflows` panel.
  - **Correctness:** the `workflow_paused` event now carries the workflow name +
    step label + question; vars set before a pause survive the checkpoint round-trip;
    `runNow` keeps treating a `paused` result as non-terminal (and the resume side
    delivers the now-completed run to the inbox); the stale-checkpoint sweeper +
    `clearRetainedChildren()`-on-shutdown are kept.

- c050573: Workflow builder canvas: drag-to-connect step wiring. You can now draw the
  dependency DAG directly on the canvas instead of only typing into the
  inspector's NEEDS field — and those connections ARE the workflow's execution
  order (an A→B edge means A runs before B).

  - Each node card gets connection handles: a left INPUT and a right OUTPUT
    (plain `needs`). Condition nodes expose labeled `then`/`else` output handles;
    loop nodes expose an `exit` output handle plus a distinct lower-half "body"
    drop region (upper-half input = the loop's own `needs`).
  - A pointerdown on a HANDLE starts a connection drag (live temp line following
    the cursor); a pointerdown on the card BODY still moves the node. Dropping on
    another node's card dispatches the matching shared op (`connect-needs`,
    `set-branch`, `set-loop-body`, `set-loop-exit`); dropping on empty canvas or
    the source's own card cancels cleanly.
  - Existing edges are interactive: click the edge or its midpoint ✕ to remove the
    dependency (routes through `disconnect-needs` / the relevant set-\* op).
  - Self-connects and cycle-closing connections are refused (the latter with a
    brief inline rejection), so the canvas can't author an invalid DAG.
  - Each node shows its 1-based topological execution order so the flow reads
    source→target.

  workflows-builder: `connectNeeds` now also rejects edges that would create a
  cycle, and exports a pure `wouldCreateCycle(state, from, to)` guard for
  interaction layers to check a gesture before dispatching.

### Patch Changes

- 5ab8629: fix(runner): tolerate additive protocol skew + stop the desktop hot-update reconnect loop

  A desktop Tier-1 hot-update ships only the JS bundle, so it advances the bundled
  `@moxxy/runner` client past the separately-bundled CLI's runner. The strict
  `protocolVersion !==` handshake then rejected the (purely additive) skew and the
  supervisor respawned the SAME pinned CLI forever — an infinite "Reconnecting…".

  - **Tolerant negotiation (contract change):** new `MIN_COMPATIBLE_PROTOCOL_VERSION`
    (bumped only on a BREAKING protocol change). The server accepts any client
    `>= MIN_COMPATIBLE` and returns its own version; the client records the server
    version and gates the v4-only `workflow.validateDraft/save/getRun` builder methods
    on it, degrading with a clear "update the CLI" error instead of a raw
    method-not-found. Additive skew now attaches cleanly.
  - **Desktop lockstep:** the signed app-bundle manifest carries a `runnerProtocol`
    stamp; the bootstrap refuses to activate (reverts to floor) any JS bundle whose
    stamp exceeds the spawnable CLI's protocol.
  - **No infinite loop:** a persistent mismatch surfaces a terminal
    `protocol-incompatible` connection phase with an actionable message after one
    failed recovery, rather than retrying into the same dead end.

- Updated dependencies [218359b]
- Updated dependencies [5ab8629]
- Updated dependencies [2796066]
- Updated dependencies [c050573]
  - @moxxy/desktop-host@0.1.6
  - @moxxy/runner@0.1.0
  - @moxxy/desktop-ipc-contract@0.4.0
  - @moxxy/sdk@0.10.0
  - @moxxy/cli@0.8.0
  - @moxxy/plugin-channel-mobile@0.1.4
  - @moxxy/client-core@0.2.0
  - @moxxy/workflows-builder@0.1.1
  - @moxxy/ipc-server-ws@0.1.4
  - @moxxy/chat-model@0.0.13
  - @moxxy/plugin-stt-whisper-codex@0.0.13
  - @moxxy/plugin-vault@0.0.13
  - @moxxy/client-platform-web@0.1.4

## 0.1.0

### Minor Changes

- cdc2cc5: Desktop: new Settings → **Mobile** tab to enable a mobile gateway and pair a phone by scanning a QR — the mobile app then drives the desktop host exactly like the TUI does.

  - **Runtime bridge control.** The opt-in WebSocket bridge (`@moxxy/ipc-server-ws`) can now be started and stopped at runtime, not only at boot. A new `MobileGatewayManager` (`apps/desktop/electron/main/ws-bridge.ts`) owns the lifecycle: start (binds the LAN-advertised interface — `0.0.0.0` — so a phone on the same Wi-Fi can reach it), stop (closes the listener + terminates clients), status (running/host/port/token/connectUrl/clientCount), and token rotation (re-keys the live server, dropping every existing client). The on/off preference is persisted to the desktop prefs file (`DesktopPrefs.mobileGatewayEnabled`) so the gateway survives a restart. The env-gated boot path (`MOXXY_WS_BRIDGE=1`) still works for back-compat.
  - **New IPC commands** (`@moxxy/desktop-ipc-contract`, all Zod-validated): `mobileGateway.status`, `mobileGateway.setEnabled(enabled)`, `mobileGateway.rotateToken`, plus a `mobileGateway.changed` event for live status updates. These control the bridge, so they are **host-only** — added to `REMOTE_DISALLOWED_COMMANDS`, the WS bus refuses them so a remote client can never toggle the gateway or read/rotate the pairing token.
  - **The QR payload IS the connect URL** (`ws://host:port/?t=<token>`), built with the mobile-channel's pure pairing helpers (split into `@moxxy/plugin-channel-mobile/pairing` so the desktop main can import them without the tunnel-provider deps). A test imports the shipped app's own `parsePairingQrPayload` and asserts the desktop's `connectUrl` round-trips through it — proving the QR the desktop emits is exactly what the app accepts.
  - **Security:** the gateway is OFF by default and only starts on explicit user action; the LAN bind is the user's opt-in, surfaced with a prominent honest warning in the tab; bearer-token auth via the `Sec-WebSocket-Protocol` subprotocol and Origin default-deny stay in force; token rotation invalidates existing connections.

- a1e5df1: Workflows visual builder GUI (phase 2 of 2): a drag-canvas on desktop + an outline editor on mobile, both built on one shared, DOM-free model.

  **New shared model — `@moxxy/workflows-builder`.** A genuinely DOM-free, RN-safe package (zero React, zero DOM, zero node built-ins — proven by the Expo iOS export) that both apps import. It holds: the canvas `BuilderState` + a typed `builderReducer`; pure operations (`addStep`/`removeStep`, `connectNeeds`/`disconnectNeeds`, `setBranchTargets`/`setSwitchCase`, `setLoopBody`/`setLoopExit`/`setLoopConfig`, `moveNode`/`setViewport`/`renameNode`/`updateNode`/`updateMeta`); a `serialize`↔`hydrate` pair that builds a `Workflow` object + `ui.layout` from the canvas and re-derives the node graph (incl. an auto-layout when `ui.layout` is absent); a dependency-free YAML codec scoped to the workflow shape (chosen over the `yaml` package, which reaches for `node:process`, so the RN bundle stays clean — authoritative validation is server-side); and the validate/save bridges that map `workflows.validateDraft` issues back onto the offending nodes. 32 unit tests cover operations, the serialize↔hydrate round-trip (loop body + exit + branches + layout), validation-error mapping, and the loop node's body/exit modeling.

  **The loop node's two-region visual model.** A `loop` node exposes (1) a BODY region — the steps that run inside the loop each iteration, toggled in the inspector and rendered as dashed "body" edges — and (2) a single EXIT edge to the next step, taken when the condition is met OR a body step errors, labeled "on done / error → next". The exit is modeled as the body-excluded step that `needs` the loop, so there's always exactly one exit edge and the on-disk schema is unchanged.

  **Desktop canvas (`apps/desktop/src/workflows/`).** `WorkflowsPanel` becomes a list↔builder switcher (keeping enable/disable + run-now + last-run, adding per-row Edit + New). The builder is a hand-rolled SVG drag-canvas (no react-flow — the graph is ≤40 nodes, so a graph lib's bundle cost wasn't justified): color-coded node cards per step kind, derived `needs`/branch/loop edges with labels, draggable nodes that persist x/y to `ui.layout`, a node inspector (edits each kind's action fields incl. the loop's body/exit/condition/maxIterations), an add-node palette, live validation that decorates the offending node, and Save (`validateDraft`→`save`). 7 testing-library tests.

  **Mobile editor (`apps/mobile/`).** New `app/workflow-edit.tsx` screen + `WorkflowEditor` component + `useWorkflowEditor` hook, consuming the same shared model over the mobile frame bridge (new `buildWorkflowValidateFrame`/`buildWorkflowSaveFrame`/`buildWorkflowDetailFrame`, wired to the `MobileSessionHost` handlers the engine added). v1 is an OUTLINE editor (a node list with the same operations, incl. the loop's body/exit/condition), not a touch-drag canvas — a graphical touch canvas was disproportionate for v1.

  **Shared IPC glue.** `client-core` gains `useWorkflowBuilder` (DOM-free) that drives `workflows.getRun`/`validateDraft`/`save` over the injected transport — the Electron preload bridge on desktop, the WebSocket bridge on mobile — so the validate/save flow is identical across platforms.

### Patch Changes

- 00d7425: Desktop mobile gateway: deny-by-default remote command allow-list + gateway hardening.

  **Security fix (critical/high).** The runtime mobile gateway (Settings → Mobile, PR #141) wired the desktop's COMPLETE IPC handler set onto the WebSocket bus and bound the LAN wildcard. The only per-command filter for remote clients was a blocklist that omitted host-mutating commands — so a paired phone (or anyone on the LAN with the bearer token) could invoke `session.setAutoApprove` (disable the desktop's approval prompts, then run any tool unattended), `desks.create`/`rename`/`remove`, `onboarding.saveProviderKey`/`openExternal`, `app.updateCli`/`checkUpdate`/`updateDashboard`, vault/settings/prefs writes, and more — a privilege-escalation / RCE-adjacent hole.

  The model is now **allow-by-default-deny**. `@moxxy/desktop-ipc-contract` exports `REMOTE_ALLOWED_COMMANDS` — the single source of truth for the remote/mobile trust surface (the exact commands a paired chat client needs: session info/runTurn/abort/setMode/newSession/runCommand, transcribe, ask RESPOND, connection discovery/retry, the per-workspace transcript log, and `workflows.list`/`run`/`getRun`). `@moxxy/ipc-server-ws`'s `WebSocketCommandBus` rejects any command not on the list with a coded error, regardless of what handlers the host registered. The Electron (renderer) bus keeps full access — only the WS/remote bus is restricted. `REMOTE_DISALLOWED_COMMANDS` is kept (deprecated) for renderer affordance-gating but no longer drives enforcement.

  **Finding 2 (medium).** Workflow AUTHORING is host-only: `workflows.save`, `workflows.validateDraft`, and `workflows.setEnabled` are NOT on the remote allow-list — a paired phone cannot rewrite or re-enable the host's workflows. Read + run (`list`/`getRun`/`run`) stay allowed.

  **Finding 3 (medium, stability).** `MobileGatewayManager` start/stop/setEnabled/rotate/resume now serialize through a lifecycle lock, so a rapid off→on toggle (or a boot resume racing a user toggle) can't double-bind the port or leak a LAN-bound listener.

  **Finding 4 (medium).** Token rotation is now coherent with a pinned `MOXXY_WS_TOKEN`: rotation is a no-op-with-warning when the env token pins the credential (it can't be rotated from here without diverging the advertised connectUrl from the live accepted token), and `status()`/`connectUrl` always reflect the live accepted token.

  **Finding 5 (medium, security UX).** The Mobile tab warning now states plainly that the connection is unencrypted plain `ws://`, so anyone on the network can passively intercept the pairing token and all traffic without the QR — use only on trusted networks.

  The standalone `moxxy mobile` host (`@moxxy/plugin-channel-mobile`) is its own trust surface (it registers a curated single-session subset) and opts out of the contract allow-list via `new WebSocketCommandBus({ allowedCommands: null })`. The wave-5 hardening (Origin default-deny, bearer subprotocol auth, connection caps, slow-reader eviction) is unchanged and still applies on the runtime-gateway path.

- 01a509b: Replace the logo on the desktop cold-start splash and loading screen with a plain ring spinner. The brand mark read poorly blown up on those large, empty surfaces; a neutral brand-pink ring is cleaner. The load-bearing `#splash-fallback` element (the self-update boot-probe health signal) is unchanged — only the visual inside it.
- Updated dependencies [1e4ed09]
- Updated dependencies [00d7425]
- Updated dependencies [cdc2cc5]
- Updated dependencies [e606178]
- Updated dependencies [a1e5df1]
- Updated dependencies [4a8ec5d]
- Updated dependencies [6afc4c0]
  - @moxxy/sdk@0.9.0
  - @moxxy/plugin-vault@0.0.12
  - @moxxy/desktop-host@0.1.5
  - @moxxy/desktop-ipc-contract@0.3.0
  - @moxxy/ipc-server-ws@0.1.3
  - @moxxy/plugin-channel-mobile@0.1.3
  - @moxxy/workflows-builder@0.1.0
  - @moxxy/client-core@0.1.3
  - @moxxy/runner@0.0.12
  - @moxxy/cli@0.7.3
  - @moxxy/chat-model@0.0.12
  - @moxxy/plugin-stt-whisper-codex@0.0.12
  - @moxxy/client-platform-web@0.1.3

## 0.0.35

### Patch Changes

- Updated dependencies [cf2f651]
- Updated dependencies [cf2f651]
- Updated dependencies [cf2f651]
- Updated dependencies [cf2f651]
  - @moxxy/sdk@0.8.1
  - @moxxy/cli@0.7.2
  - @moxxy/desktop-host@0.1.4
  - @moxxy/chat-model@0.0.11
  - @moxxy/client-core@0.1.2
  - @moxxy/desktop-ipc-contract@0.2.2
  - @moxxy/ipc-server-ws@0.1.2
  - @moxxy/plugin-stt-whisper-codex@0.0.11
  - @moxxy/plugin-vault@0.0.11
  - @moxxy/runner@0.0.11
  - @moxxy/client-platform-web@0.1.2

## 0.0.34

### Patch Changes

- 95222e1: Fix packaged-app boot crash: bundle `@moxxy/ipc-server-ws` into the main-process output and load it lazily.

  PR #120 added a top-level static import of `@moxxy/ipc-server-ws` to the Electron main but never added the package to `BUNDLED_WORKSPACE_DEPS`, so `externalizeDepsPlugin` left a bare specifier in `dist-electron/main/index.js` that cannot resolve in the packaged app (electron-builder ships only `dist`/`dist-electron`, no node_modules). Every packaged 0.0.33 build — and the Tier-1 hot-update bundle built from the same tree — crashed at main-process load with MODULE_NOT_FOUND, which would also have re-poisoned self-update overrides.

  Two-layer fix: `@moxxy/ipc-server-ws` is now in `BUNDLED_WORKSPACE_DEPS` (with `ws`'s optional native accelerators `bufferutil`/`utf-8-validate` kept external — `ws` falls back to JS implementations), and the bridge is loaded via a guarded dynamic `import()` only when `MOXXY_WS_BRIDGE=1` (the shell-updater pattern), so the opt-in bridge can never take down boot again. Verified on a real packaged build: boots clean, and with `MOXXY_WS_BRIDGE=1` the bridge listens.

- 0326fb0: Harden the desktop/mobile WebSocket bridge (2026-06-09 audit, wave 5):

  - Reject browser-Origin upgrades unless allow-listed (`allowedOrigins`, default deny; native clients are unaffected).
  - Move the pairing token out of the URL: `Authorization: Bearer` or a `Sec-WebSocket-Protocol` bearer entry are the supported presentations; the legacy `?t=` query is opt-in (`allowQueryToken`, kept on only for the mobile channel's already-paired apps). The QR still carries the token, but the app strips it before connecting.
  - Token rotation end to end: `rotateChannelToken` (sdk, persisted with `createdAt` + 90-day staleness warning), `rotateAuthToken` on the live server (drops existing connections), `rotateWsBridgeToken` (desktop) and `MobileChannel.rotateToken`.
  - Backpressure + lifecycle: connection cap (default 8), slow-reader eviction (backlog above 4 MB past a 10s grace terminates the socket), and `close()` now terminates clients so desktop quit doesn't burn its shutdown timeout.
  - `WsRpcClient` no longer replays abandoned requests after reconnect (outbox cleared, queued requests rejected on disconnect) and stops reconnecting after a capped exponential backoff, surfacing a terminal `disconnected` status.
  - Hygiene: empty `MOXXY_WS_PORT` no longer binds an ephemeral port, the server reports the actually-bound port, and the desktop bridge reuses the shared sdk token persistence (userData location kept).

- Updated dependencies [2e4bc37]
- Updated dependencies [f3c798f]
- Updated dependencies [0326fb0]
- Updated dependencies [05d643a]
- Updated dependencies [2e4bc37]
- Updated dependencies [05d643a]
- Updated dependencies [0326fb0]
- Updated dependencies [2e4bc37]
- Updated dependencies [f3c798f]
- Updated dependencies [2e4bc37]
- Updated dependencies [f297da0]
- Updated dependencies [0326fb0]
  - @moxxy/cli@0.7.1
  - @moxxy/sdk@0.8.0
  - @moxxy/desktop-host@0.1.3
  - @moxxy/plugin-vault@0.0.10
  - @moxxy/runner@0.0.10
  - @moxxy/ipc-server-ws@0.1.1
  - @moxxy/chat-model@0.0.10
  - @moxxy/client-core@0.1.1
  - @moxxy/desktop-ipc-contract@0.2.1
  - @moxxy/plugin-stt-whisper-codex@0.0.10
  - @moxxy/client-platform-web@0.1.1

## 0.0.33

### Patch Changes

- 5fcaaa7: Fix desktop self-update failing to load every override ("Cannot use import
  statement outside a module").

  The hot-update bundle ships only `dist/**` + `dist-electron/**`, so a staged
  bundle under `<userData>/app/<version>/` had **no `package.json` above its
  main**. The real main (`dist-electron/main/index.js`) is emitted as an ES module
  (`import` syntax), and Electron's bundled Node (v20, no ESM syntax
  auto-detection) decides ESM-vs-CJS from the nearest `package.json#type` — with
  none reachable it defaults to CommonJS and the bootstrap's `import()` threw
  `Cannot use import statement outside a module`. Every staged version
  (0.0.28/29/31/32) loaded this way got poisoned and the app silently reverted to
  the baked floor. The floor itself loads fine only because the packaged `.app`
  carries the desktop `package.json` (`"type":"module"`).

  `buildAppBundle` now ships a minimal `{"type":"module"}` `package.json` at the
  bundle root (signed into the bundle), and the stager writes the same marker at
  extract time when a bundle lacks one — so already-published bundles are also
  rescued on re-stage. The single marker is sourced from one constant shared by
  the producer and the stager so they can't drift.

- 85f9b91: Share the desktop client layer across platforms and expose the IPC over a WebSocket.

  The desktop renderer's hooks, state stores, chat model, and IPC client are now
  transport- and platform-agnostic so a future mobile app can reuse them:

  - **`@moxxy/client-core`** — the `use*` hooks + chat/connection/ask stores + chat
    model + the transport singleton + a platform-capability registry. DOM-free; the
    desktop renderer consumes it via thin `@/lib/*` shims (no behavior change).
  - **`@moxxy/client-platform-web`** — the Web implementations of those capabilities
    (mic capture/PCM16, Web Speech TTS, localStorage, window event bus).
  - **`@moxxy/design-tokens`** — framework-neutral tokens + a `:root` CSS generator.
  - **`@moxxy/client-transport-ws`** — a `MoxxyApi` over the global `WebSocket`
    (no Node deps), for remote clients.
  - **`@moxxy/ipc-server-ws`** — serves the same `IpcCommands`/`IpcEvents` contract
    over an authenticated WebSocket (loopback by default, bearer-token gated). The
    desktop's IPC handler registration is now transport-neutral (a `CommandBus`/
    `EventSink` seam + a shared `dispatch` core in `@moxxy/desktop-ipc-contract`), so the
    same handler bodies serve Electron IPC and the WebSocket; events fan out to both.
  - **`@moxxy/plugin-channel-mobile`** — a `mobile` channel that serves the bridge from
    the CLI backed by the runner's single session: `moxxy mobile` (and `moxxy serve --all`)
    expose it with no desktop needed. It can reach beyond the LAN via a cloudflared/ngrok
    tunnel (`channels.mobile.tunnel`) and prints a **QR code** (URL + token embedded) to
    pair. The desktop bridge stays opt-in via `MOXXY_WS_BRIDGE`.
  - **`@moxxy/sdk`** — adds `resolveChannelToken` + `bearerGuard`: the standard channel
    auth-token resolution (env → `channels.<name>.token` → a persisted secret) and a
    pre-connection bearer handler, so channels gate connections uniformly. The mobile
    bridge + WS server adopt them.

  A new `apps/mobile` Expo proof-of-concept drives the chat loop (and permission prompts)
  through the shared hooks over the WebSocket bridge — against either backend. First launch
  shows a QR scanner that pairs by scanning `moxxy mobile`'s code. Desktop behavior is
  unchanged.

- Updated dependencies [5fcaaa7]
- Updated dependencies [85f9b91]
  - @moxxy/desktop-host@0.1.2
  - @moxxy/sdk@0.7.0
  - @moxxy/desktop-ipc-contract@0.2.0
  - @moxxy/client-core@0.1.0
  - @moxxy/client-platform-web@0.1.0
  - @moxxy/ipc-server-ws@0.1.0
  - @moxxy/design-tokens@0.1.0
  - @moxxy/cli@0.7.0
  - @moxxy/runner@0.0.9
  - @moxxy/chat-model@0.0.9
  - @moxxy/plugin-stt-whisper-codex@0.0.9
  - @moxxy/plugin-vault@0.0.9

## 0.0.32

### Patch Changes

- c421ab5: Desktop: make Clerk sign-in work in the packaged app, and add a `moxxy://`
  deep-link.

  Sign-in failed in the packaged build with `prohibited_redirect_url`: the
  renderer was served from `file://`, so clerk-js derived a `file://` OAuth
  redirect, which Clerk rejects (only `http(s)` schemes are allowed). It worked
  in dev only because Vite serves `http://localhost`.

  The packaged renderer is now served from a hardened in-process loopback HTTP
  server (`http://127.0.0.1:<port>`, 127.0.0.1-only, fixed port list, GET/HEAD
  only, path-traversal + Host-header guards, SPA fallback). A loopback origin is
  a Chromium _secure context_ and an allowed OAuth redirect scheme, so the
  existing `clerk.openSignIn()` modal + OAuth popup work as they do on the web.
  The CSP gate now matches the loopback origin (directives unchanged — clerk-js
  still loads from the instance's Frontend API host), the focus widget loads from
  the same origin, and OAuth popups get a clean desktop-Chrome user-agent (no
  Electron/app tokens) to avoid Google's embedded-webview block. If every
  loopback port is taken, it falls back to `file://` (the window still renders).

  Also adds a `moxxy://` custom-protocol deep-link as general-purpose transport
  (single-instance lock + protocol registration + `open-url`/`second-instance`
  capture → a typed `deepLink:received` IPC event, with cold-start links buffered
  and drained via `deepLink:drain` on mount). Nothing routes on it yet — it's the
  plumbing for notification + action links.

  Owner action: add the loopback origins (`http://127.0.0.1` and
  `http://localhost` on the configured ports) to the Clerk dashboard's allowed
  origins / redirect URLs for the production instance.

- Updated dependencies [c421ab5]
  - @moxxy/desktop-ipc-contract@0.1.1
  - @moxxy/desktop-host@0.1.1

## 0.0.31

### Patch Changes

- 4c997f6: Fix desktop self-update never sticking ("downloads but stays on the old version").

  The boot-probe required the renderer's `app.appBooted` IPC heartbeat to land within
  15s to mark a hot-updated bundle healthy; in packaged builds that heartbeat doesn't
  reliably land, so the probe poisoned **every** healthy update and reverted to the
  floor (confirmed from on-disk state: `bad.json` had poisoned every staged version and
  `confirmed.json` never existed). The probe now confirms a healthy render from the
  **main process** by inspecting the renderer DOM — `index.html` ships a static
  `#splash-fallback` inside `#root` that React replaces on mount, so its absence is a
  renderer-cooperation-free health signal. The IPC heartbeat is kept only as a fast
  path; a genuine white-screen (never renders) is still poisoned and reverted.

## 0.0.30

### Patch Changes

- fab0fb4: Update flows: a real `moxxy update`, a TUI "new version" nudge, and observable desktop self-update.

  - **CLI** — new `moxxy update` command: checks the npm registry, detects how the
    CLI was installed (npm/pnpm/yarn/bun, global or local), and runs the matching
    upgrade after a confirm. `--check`/`--dry-run` report-only, `--yes` to skip the
    prompt. Source checkouts get git advice instead of an install.
  - **TUI** — surfaces a newer published `@moxxy/cli` as a one-line, auto-dismissing
    banner and shows the running version in the status line. The check is cached
    (~12h) and fully non-blocking on startup. (Also fixes the `version` prop being
    dropped before it reached the view.)
  - **Desktop self-update** — the previously-silent fall-back-to-the-floor is now
    observable: a persistent boot-decision log under `<userData>/app/boot-log.json`,
    a reason for every gate that rejects a staged bundle, and a Settings → Dashboard
    → Diagnostics readout. The renderer's boot confirmation is hardened (retry +
    reported failure) so a flaky heartbeat can't make the boot-probe revert a
    healthy update. Adds the `app.updateDiagnostics` / `app.bootHeartbeatFailed` IPC.

- Updated dependencies [fab0fb4]
  - @moxxy/cli@0.6.0
  - @moxxy/desktop-ipc-contract@0.1.0
  - @moxxy/desktop-host@0.1.0

## 0.0.29

### Patch Changes

- e9ef74d: Desktop: fix sign-in doing nothing with a production (`pk_live_`) Clerk key.

  The packaged app's CSP and OAuth-popup allow-list only permitted Clerk's
  dev/test hosts (`*.clerk.accounts.dev` / `*.clerk.com`). A production
  publishable key serves clerk-js from the instance's OWN Frontend API domain
  (encoded in the key, e.g. `clerk.<your-domain>`), so the script was
  CSP-blocked, clerk-js never initialised, and `clerk.openSignIn()` silently
  rendered no modal.

  The Frontend API host is now decoded from the publishable key and folded into
  the CSP (`script-src`/`connect-src`/`frame-src`/`img-src`) plus the OAuth popup
  allow-list. The key is baked into the main bundle via electron-vite `define`
  (the renderer already read it via `import.meta.env`). Test keys are unaffected.

- Updated dependencies [e9ef74d]
  - @moxxy/desktop-host@0.0.10

## 0.0.28

### Patch Changes

- Updated dependencies [eac83e5]
  - @moxxy/sdk@0.6.0
  - @moxxy/chat-model@0.0.8
  - @moxxy/cli@0.5.5
  - @moxxy/desktop-host@0.0.9
  - @moxxy/desktop-ipc-contract@0.0.9
  - @moxxy/plugin-stt-whisper-codex@0.0.8
  - @moxxy/plugin-vault@0.0.8
  - @moxxy/runner@0.0.8

## 0.0.27

### Patch Changes

- cc62060: Stop the desktop chat-log from growing without bound on every restart. The runner
  replays a conversation's full event history to the renderer on each attach, and the
  renderer re-appended every replayed event to its NDJSON mirror
  (`~/.moxxy/chats/<workspace>.jsonl`), so the file grew by a complete copy of the
  conversation per restart — which also shifted `loadSegment`'s line-index cursors and
  corrupted scroll-up pagination. `appendEvents` is now idempotent by event id, so the
  log keeps exactly one copy and its pagination cursors stay stable.

## 0.0.26

### Patch Changes

- Updated dependencies [9a789fe]
  - @moxxy/cli@0.5.4

## 0.0.25

### Patch Changes

- a2d551f: Desktop: resume a workspace's conversation + model context across app
  restarts, and make `/new` actually start a fresh session.

  The desktop owns and kills its `moxxy serve` child on quit, and each launch
  spawned a bare `serve` that minted a brand-new empty session — so the model
  forgot the whole conversation and the transcript collapsed to just the
  post-restart message (the TUI didn't have this because its long-lived daemon
  survives a window close). Now each per-workspace runner is given a sticky
  session id (its desk id) so it resumes `~/.moxxy/sessions/<id>.jsonl` if present
  and starts fresh under that id on first run.

  - New `SetupOptions.sessionId` / `BuildSessionArgs.sessionId`: "resume-if-present"
    (distinct from `resumeSessionId`, which errors when the log is missing — for
    an explicit `moxxy resume <id>`).
  - `serve` reads `MOXXY_SESSION_ID`; the desktop `RunnerSupervisor`/`RunnerPool`
    pass the workspace's desk id through to it.
  - Renderer: the runner replays its FULL history on every attach (and re-attach
    after a reconnect), so the chat runtime now de-dupes ingested events by id
    (`seenIds`, kept in lockstep across live append, replay, and pagination). This
    makes a resumed replay idempotent and also fixes a latent bug where a transient
    reconnect to a still-alive runner could duplicate the transcript.
  - `/new` now works on its own (previously it did nothing in the desktop — only
    `/clear` was handled). It clears the transcript AND resets the runner via a
    new `session.newSession` IPC → `RunnerSupervisor.resetSession()`, which wipes
    the persisted session log and restarts so the model context truly resets and
    doesn't resurrect on the next launch.

- Updated dependencies [a2d551f]
  - @moxxy/cli@0.5.3
  - @moxxy/desktop-host@0.0.8
  - @moxxy/desktop-ipc-contract@0.0.8

## 0.0.24

### Patch Changes

- Updated dependencies [b928391]
  - @moxxy/sdk@0.5.1
  - @moxxy/cli@0.5.2
  - @moxxy/chat-model@0.0.7
  - @moxxy/desktop-host@0.0.7
  - @moxxy/desktop-ipc-contract@0.0.7
  - @moxxy/plugin-stt-whisper-codex@0.0.7
  - @moxxy/plugin-vault@0.0.7
  - @moxxy/runner@0.0.7

## 0.0.23

### Patch Changes

- Updated dependencies [fad9d6b]
  - @moxxy/cli@0.5.1

## 0.0.22

### Patch Changes

- Updated dependencies [ad26425]
- Updated dependencies [e64aa0e]
- Updated dependencies [2615cbf]
  - @moxxy/cli@0.5.0
  - @moxxy/sdk@0.5.0
  - @moxxy/chat-model@0.0.6
  - @moxxy/desktop-host@0.0.6
  - @moxxy/desktop-ipc-contract@0.0.6
  - @moxxy/plugin-stt-whisper-codex@0.0.6
  - @moxxy/plugin-vault@0.0.6
  - @moxxy/runner@0.0.6

## 0.0.21

### Patch Changes

- Updated dependencies [b014c3a]
  - @moxxy/cli@0.4.0
  - @moxxy/sdk@0.4.0
  - @moxxy/chat-model@0.0.5
  - @moxxy/desktop-host@0.0.5
  - @moxxy/desktop-ipc-contract@0.0.5
  - @moxxy/plugin-stt-whisper-codex@0.0.5
  - @moxxy/plugin-vault@0.0.5
  - @moxxy/runner@0.0.5

## 0.0.20

### Patch Changes

- f75a85f: Fix self-update never taking effect: the immutable bootstrap read
  `app.getPath('userData')` before `app.setName('MoxxyAI Workspaces')` ran (that
  call lives in the later-loaded `index.js`). In a packaged build Electron derives
  `getName()` from the package `name` (`@moxxy/desktop`), not electron-builder's
  `productName`, so the loader looked for staged updates under a different userData
  directory than the one the updater writes to — making every downloaded update
  invisible and silently booting the baked floor instead. The bootstrap now sets
  the app name before resolving `userData`, so it and the updater agree. (Takes
  effect after one fresh installer; subsequent hot-updates then apply.)

## 0.0.19

### Patch Changes

- a2087c0: Desktop: redesign sign-in, loading, focus mode, and onboarding; add one-click Node install.

  - **Sign-in** now opens Clerk's own modal from the sidebar profile pill — the
    dedicated onboarding "Sign in" step and the heavily-customized embedded
    `<SignIn>` are gone. The pill shows only **Sign in** or your profile (no more
    "Guest" state).
  - **Loading screen:** the connecting screen is now a friendly, branded surface
    on the app's near-white background (continuous with the splash and chat) — no
    more greyish "Starting moxxy serve…" with socket/pid rows. Failures show a
    short message + Retry with the diagnostics tucked behind a "Technical details"
    disclosure.
  - **Focus widget:** the mini-text panel is drag-resizable, renders the full
    latest message as scrollable Markdown, and stopping a voice recording now
    opens the panel to show the transcript + streaming answer.
  - **Onboarding:** refreshed two-column look (near-white pane, lighter step rail)
    plus a one-click **"Install automatically"** button that downloads the
    official Node LTS into the app's data dir — no admin or package manager — with
    the manual nodejs.org download as a fallback.
  - Swapped the moxxy loader/avatar animation.

## 0.0.18

### Patch Changes

- f7c236a: fix(desktop): a hot-update that failed to boot once could never be installed
  again. The bootstrap poisons a bundle version (adds it to `bad.json`) when its
  renderer doesn't confirm a healthy mount in time, but nothing ever cleared that
  mark — so every later "download + restart" re-staged the same version,
  `resolveActiveBundle` rejected it as poisoned, and the app silently fell back to
  the packaged floor ("downloads, but restart still shows the old version").
  `downloadAndStage` now clears the poison mark for the version it installs, since
  an explicit user (re)install is a deliberate retry; the boot-probe still
  re-poisons a genuinely broken bundle, so this only ever grants one fresh attempt.

## 0.0.17

### Patch Changes

- 0dad297: chore(ci): collapse the release pipeline into one changeset-driven workflow.
  The desktop installers now build + ship as gated jobs inside `release.yml`
  (folding in `release-desktop.yml`), removing the auto-PR machine and the
  cross-workflow dispatch. `@moxxy/cli` is now a declared desktop dependency, so a
  CLI/SDK release cascades a patch bump and cuts a desktop release automatically.
  A `Changeset present` CI job now fails any PR that lacks a changeset (use
  `pnpm changeset --empty` for no-release changes).

## 0.0.16

### Patch Changes

- Updated dependencies [d362a6b]
  - @moxxy/sdk@0.3.0
  - @moxxy/chat-model@0.0.4
  - @moxxy/desktop-host@0.0.4
  - @moxxy/desktop-ipc-contract@0.0.4
  - @moxxy/plugin-stt-whisper-codex@0.0.4
  - @moxxy/plugin-vault@0.0.4
  - @moxxy/runner@0.0.4

## 0.0.7

### Patch Changes

- Fix voice transcription returning "No speech detected": grant the renderer microphone access (macOS `NSMicrophoneUsageDescription` + audio-input entitlement + a media permission handler that triggers the system mic prompt), since macOS otherwise hands `getUserMedia` a silent stream. A captured-but-silent clip now reports an actionable microphone-access message instead.

## 0.0.6

### Minor Changes

- Self-update: the desktop now hot-updates its JS layers (renderer + main + preload + IPC contract) as one Ed25519-signed app bundle, activated by an immutable bootstrap loader — no reinstall. Rare native/Electron bumps fall back to electron-updater (Tier 2). Signature + SHA-256 + host-pin verified in the immutable floor; a boot-probe reverts a bundle that fails to render. See `docs/desktop-self-update.md`.

## 0.0.5

### Patch Changes

- 6dea644: Fix tool calls getting stuck "running" forever (flipping to error only on the next message). When the stuck-loop detector tripped, `mode-tool-use` (the default mode) and `mode-goal` ended the turn after emitting `tool_call_requested` but before running the call — orphaning it with no `tool_result`. The turn still completed (re-enabling the composer), so the orphaned call spun indefinitely until the next `user_prompt` swept it into an error. Both modes now synthesize a failed result for every already-emitted request before bailing, matching the abort path and the already-correct plan-execute/developer modes. This also stops the provider from rejecting the unresolved tool-use block on the following turn.

## 0.0.4

### Patch Changes

- f3e3f1e: Fix tool calls getting stuck "running" forever (flipping to error only on the next message). When the stuck-loop detector tripped, `mode-tool-use` (the default mode) and `mode-goal` ended the turn after emitting `tool_call_requested` but before running the call — orphaning it with no `tool_result`. The turn still completed (re-enabling the composer), so the orphaned call spun indefinitely until the next `user_prompt` swept it into an error. Both modes now synthesize a failed result for every already-emitted request before bailing, matching the abort path and the already-correct plan-execute/developer modes. This also stops the provider from rejecting the unresolved tool-use block on the following turn.

## 0.0.3

### Patch Changes

- Updated dependencies [0afd61d]
  - @moxxy/sdk@0.2.0
  - @moxxy/chat-model@0.0.3
  - @moxxy/desktop-host@0.0.3
  - @moxxy/desktop-ipc-contract@0.0.3
  - @moxxy/plugin-stt-whisper-codex@0.0.3
  - @moxxy/plugin-vault@0.0.3
  - @moxxy/runner@0.0.3

## 0.0.2

### Patch Changes

- Updated dependencies [93d9a2d]
  - @moxxy/sdk@0.1.3
  - @moxxy/chat-model@0.0.2
  - @moxxy/desktop-host@0.0.2
  - @moxxy/desktop-ipc-contract@0.0.2
  - @moxxy/plugin-stt-whisper-codex@0.0.2
  - @moxxy/plugin-vault@0.0.2
  - @moxxy/runner@0.0.2
