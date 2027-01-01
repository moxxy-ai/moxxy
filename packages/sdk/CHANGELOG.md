# @moxxy/sdk

## 0.56.0

### Minor Changes

- cd916ea: A conversation goes on in the agent's own session whenever that session can still be opened. When it is gone, one sentence in the chat says so and the agent goes on with the whole conversation; when it cannot be opened right now, Moxxy asks whether to try again or to start a new one.

  For plugin authors: an agent connection yields `session_replaced` with a `notice` for the chat (`agentSessionReplacedNotice` reads it from an event), asks under `SESSION_QUESTION_ID`, and finds `unattended` in the request of a turn that a schedule, a webhook or a workflow started.

- 9712c69: Claude Agent, Codex and OpenCode know the whole conversation after a stopped or failed turn, after a switch from another connection and when they carry out an approved plan. A message you stopped before the agent got to it is not lost: the agent learns of it with your next one. `/new` starts them afresh in every client, also in the middle of a turn, and Stop ends a turn at once while an agent is still starting.

  For plugin authors: the `onReset` hook runs before a conversation is cleared, `renderMissedTurns` takes `{ taken, budgetChars }`, and `PLAN_MODE_PLUGIN_ID` and `isPlanHandedOverEvent` find a plan that was handed over.

- a8eb123: Updating an agent goes through the tool that installed it, in the folders that tool really uses, so the copy you work with is the one that changes. That holds for pnpm too, whose newer versions keep commands in another folder. After an update that ended with an error Moxxy looks at the agent and says whether the old version still works, the new one does, or it has to be installed again. A copy installed by hand, or with a tool Moxxy does not know, is left to you, and Moxxy says that this is why and what to do.

  An agent that is on this computer and does not start says so on its card, in Settings, in the first-run question, in `moxxy agents` and in `moxxy doctor`, each with what brings it back: an update, an install, or the step that is yours. OpenCode from bun is updated together with its install script.

  For plugin authors: `AgentCliReport` has `repair`, which says what brings back an agent that does not start.

- 07235a8: On Windows Moxxy starts PowerShell, taskkill, Explorer, winget, ffmpeg, ffplay and the git behind "Files changed" by their whole path, so a file with such a name in a project is never run in their place.

  For plugin authors: `windowsPowerShell`, `windowsTaskkill` and `windowsExplorer` from `@moxxy/sdk/server` give those paths, and `installedProgram` the one of a program the person installed.

## 0.55.1

### Patch Changes

- 54efba6: Media opens at once, however many large pictures a chat has: small copies are made in the background, and a clicked picture shows right away and sharpens a moment later. Pictures a message shows from your computer appear in the chat, one on the web is a link that opens it, and chats with large pictures open faster.

  For plugin authors: `isWorkingScreenshot` and `WORKING_RETENTION` are now in `@moxxy/sdk/tool-display` too, for code that runs in a browser.

## 0.55.0

### Minor Changes

- a7af989: The app, its chats and the terminal open sooner. You can write while a chat starts, and the message goes out by itself when the chat is ready.

  For plugin authors: `loadOnce` from `@moxxy/sdk` loads a library on first use. `startSkillDiscovery` from `@moxxy/core` begins with the skill folders it knows and takes the plugins' folders later. Plugins stay separate packages, imports stay the same, and browser and mobile builds still get the separate files.

- a7af989: Your skills reach Claude Code, Codex, OpenCode and Antigravity from `~/.moxxy/skills`, the project, the folders in `skills.extraDirs` and the plugins you installed. A skill you save or change counts from your next message.

  For plugin authors: `Skill` says which `plugin` it came with, and `skillInstructions` gives the text of a skill with its folder. `discoverSkills` and `startSkillDiscovery` take `cwd`. `@moxxy/sdk/server` gains `projectFolder`, `repositoryRoot`, `isInsideFolder`, `leadsInto` and `staysInFolder`. An `McpToolHandler` can offer `skills` (`McpSkillSource`) to an agent that takes skills from an MCP server. `buildSynthesizeSkillPlugin` takes `rescanBeforeTurns` instead of `rescanBeforeAgentTurns`.

- a7af989: The Agents pane shows what the background commands of Claude, Codex and OpenCode 2 print while they run, and you can stop them there.
- 658f3ef: A chat with nothing to do for 15 minutes gives its memory back and stays in the list. Open it or write to it, and it goes on in the same mode, on the same connection and with what you allowed.

  For plugin authors: with the `onIdleCheck` hook of `@moxxy/sdk` a plugin says whether it still needs the process of its chat. A plugin with an `onShutdown` and without this hook keeps that process running.

- a7af989: Auto-approve is one switch for a conversation, in the desktop, the terminal, Telegram and Discord. With it off, OpenCode asks before it runs a command, changes a file or opens a web page.

  For plugin authors: `waitUpTo` from `@moxxy/sdk` waits for a piece of work, but no longer than the time you give it.

### Patch Changes

- a7af989: In the terminal, `↑` opens a message waiting in the queue: Enter saves it in its place, Esc leaves it as it was. `/model` switches both the provider and the model.

## 0.54.1

### Patch Changes

- a82e594: Dependencies move to newer releases, which closes the advisories in Baileys 6 (WhatsApp) and in the bundled Python's pypdf and soupsieve. The desktop app moves to Electron 43.10.1.

  - WhatsApp: messaging yourself keeps working when WhatsApp addresses that chat by your anonymous id instead of your number, and an allow-listed person is recognised by either one. The per-message secrets the new Baileys offers to store are not written to disk.
  - Anthropic: requests use the current API version, which no longer accepts `temperature`, so it is left out there. Anthropic-compatible servers (z.ai, company gateways) keep getting the key header, API version and `temperature` they got before.
  - Anonymizer: a copy that fails no longer shows "Copied".

## 0.54.0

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

## 0.53.1

## 0.53.0

### Patch Changes

- 8040fdd: The Signal and iMessage channels are gone. The desktop Channels place no longer lists Signal or iMessage, the plugin catalog no longer offers `@moxxy/plugin-channel-signal` or `@moxxy/plugin-channel-imessage`, and `moxxy onboard` no longer offers Signal. Conversations those channels recorded still read back.

## 0.52.0

### Minor Changes

- 0c5189b: Moxxy's own harness now follows the project's `AGENTS.md` (or `CLAUDE.md`) and loads skills from `.agents/skills` and `.claude/skills` in the project (and, when turned on, in the home folder), like Claude Code, Codex and OpenCode. Instruction files are read from the repository root down to the chat's folder, plus `~/.moxxy/AGENTS.md`, up to 32 KiB, and picked up again when they change. The desktop Skills view shows any workspace's own skills in a box with a workspace picker, apart from the global ones, and shows the skills of the `.claude/skills` and `.agents/skills` folders read-only, with their folder. Agent connections are not sent these files twice; each agent is offered only the shared skills it does not read itself (Claude Code gets `.agents/skills`, Codex gets `.claude/skills`).
- 9769ca1: The home skill folders of Claude Code and Codex (`~/.claude/skills`, `~/.agents/skills`) are now loaded only when `skills.includeHomeFolders: true` is set, because each skill there is listed in every message. The project's `.claude/skills` and `.agents/skills` are still always read. The desktop Skills view has a switch for it, findable from the command palette, and the terminal has it in `/settings`; changing it restarts the open chats, which keep their conversation. The Skills view also lists a skill saved in several folders once, as the copy the agent loads, instead of showing it two or three times.

  Skill and memory frontmatter now reads YAML block values (`description: >-` or `|` followed by indented lines), the way Claude Code and Codex skills often write a long description; before, such a skill reached the agent with the description `>-`.

### Patch Changes

- 7311945: Moxxy now asks Codex, Claude Code and OpenCode to use feminine forms such as “sprawdziłam” and “jestem gotowa” when speaking about themselves. The same rule in chat and voice now explicitly preserves quotes and text repeated verbatim.

## 0.51.0

### Minor Changes

- 31d5aa3: Long conversations with many screenshots open with a fraction of the memory. A restored conversation no longer holds every picture: a screenshot is read from the disk when the chat, Media, the model or `recall` needs it, and each one is checked so a changed log shows no picture rather than a wrong one. New pictures, also in existing chats, are kept as files of their own under `~/.moxxy/sessions/<id>.media/` with their original bytes, so the transcript stops growing with every screenshot; existing transcripts are not changed. A chat opened before its runner is ready reads only the pictures of the page it shows, so that first page needs less time and memory. `MOXXY_SESSION_IMAGES=inline` keeps new pictures in the transcript as before. The Media pane no longer opens another picture under a tile after a transcript was rewritten. Runner protocol 38 sends older desktops through the full installer, so the app they can fall back to reads the new files too.
- f31e2fc: Screenshots that Computer Use and Moxxy Browser take while the agent works no longer pile up in a conversation. While a turn runs, the agent sees every screenshot. When a regular turn finishes or Goal mode reports success, the newest screenshot stays in the chat and in Media. The files of the other working screenshots are deleted, and the model sees a note in their place. An interrupted turn or a goal that still needs input keeps its screenshots so the agent can continue with them. Plan, Research and other modes leave cleanup to a later regular turn or completed goal in the same chat. Pictures you attach, pictures from other tools and existing chats keep their images. `MOXXY_WORKING_SCREENSHOTS=keep` keeps every screenshot.

### Patch Changes

- e3b63ab: Agent connections can see an earlier attached picture when they recall it after a conversation is summarized or reopened. Moxxy uses the saved attachment in the current conversation and reports when the image is unavailable.

## 0.50.5

## 0.50.4

### Patch Changes

- f5fc936: Show the latest progress comment until the first words of the answer arrive, then keep all comments inside the work history. Stream the answer in place so finishing a turn does not move the text being read. Keep citation labels stable, hide the markers of unfinished bold text and code spans, and smooth incoming text while the answer is being written, including text that arrives with the end of the answer, which is all on screen within 150 ms.

## 0.50.3

### Patch Changes

- 7705890: When Codex, Claude Code or OpenCode has its own MCP server with the same name as one in Moxxy, MCP settings can now pick which copy new chats use. The agent's own copy stays the default. If the agent reports that its copy failed or needs a sign-in, the chat uses Moxxy's copy (Codex and Claude Code report this; OpenCode does not). Moxxy now also reads OpenCode 2's own MCP servers, which it used to miss.

  Claude Code's spelling of its server names is kept across restarts, so a server moved to Moxxy's copy is hidden from Claude even when the two names differ only in case. While the agent is still being asked, the settings show a placeholder where the picker will be.

  Add MCP servers by pasting a configuration or endpoint into Settings. Assisted setup shows progress, approvals and the result in the dialog and leaves the chat history intact.

## 0.50.2

## 0.50.1

## 0.50.0

### Minor Changes

- 13507cf: Request credentials with Env Share in desktop and terminal conversations, or use the private `moxxy env share NAME` prompt. Shared values go directly to the encrypted vault and integrations use their references.

## 0.49.2

## 0.49.1

### Patch Changes

- 15bc6b1: Opening a conversation reads only its own history instead of every saved conversation, avoiding memory exhaustion and repeated reconnects for large session libraries. Session readers process JSONL incrementally so files over Node's whole-string limit (about 512 MiB) remain readable. Repairs retain atomic replacement and write event-sized chunks through the atomic writer, which now accepts iterables. Conversation content, metadata selection and history paging remain unchanged.

## 0.49.0

### Minor Changes

- ee0e285: Settings → Providers: one "Check for updates" button now sits on the "SDK · OAuth login" heading instead of hiding in each agent's menu, and the agents are checked again on their own when a sign-in from Settings ends and when you come back to the window (at most every 30 seconds), so a sign-in done in a terminal shows without a click. A signed-in agent's menu has "Sign out", which asks first and then signs Claude, Codex or OpenCode out the same way the terminal does (`provider.logout` runs `moxxy login logout <provider>`). In the chat list, a run that waits on you for an approval or a question says "Needs you" beside its name, with an amber dot on its avatar, so it no longer looks the same as a finished one.

  Signing out first ends the agent's live sessions on every runner (runner protocol v34, `provider.closeAgentSessions`, backed by the new `agentCli.closeSessions` hook and `AgentSessionPool.endAll`): a running `codex app-server` holds the account and wrote it back after `codex logout`, so the agent stayed signed in. A sign-out waits while a turn runs.

### Patch Changes

- 2a163eb: A met goal shows its list of steps as done. An agent can end its goal before it ticks the last step of its list, which left "Goal complete" next to "2 of 3 done" with a step still in progress. Once the goal is met, every step it left in progress or waiting shows as done, on the desktop, in the terminal and in Discord and Telegram; a step it cancelled stays cancelled, and a paused goal leaves the list as it was.

## 0.48.4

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

## 0.48.2

## 0.48.1

## 0.48.0

## 0.47.1

### Patch Changes

- 89457c4: On Windows, Moxxy runs pnpm 11 and later when it was installed with npm. That pnpm ships a native `pnpm.exe` behind its `pnpm.cmd`, with no JavaScript file beside it, and Moxxy refused it with "Cannot resolve pnpm JavaScript entry beside Windows shim". Moxxy now runs that `pnpm.exe` directly, still without a shell.

## 0.47.0

### Minor Changes

- 1e49040: A time window no run falls inside is refused instead of saved. "Every 5 minutes from 03:47 to 03:49" would never run, because the next run is 03:50: the `schedule_create` tool, `moxxy schedule add` and the desktop's New schedule form now say so, and the form's sentence no longer promises runs. `firstFireBetween` in `@moxxy/sdk/cron` finds the first fire inside a window.

  An idle scheduler no longer touches `schedules.json`. Every running Moxxy rewrote the file on each 30-second tick while syncing skill schedules, even with nothing to change. It now compares first, and takes the file lock and writes only when something changed.

### Patch Changes

- 5f83fb5: A time window that opens inside a minute (`startAt` at 23:00:30) no longer fires at 23:00:00, before the window: its first run is the next whole minute (23:01).

  Two processes taking over a schedules lock left behind by a dead process can no longer both change `schedules.json` at once and lose one change. Only the waiter holding `<file>.lock.takeover` may remove the stale lock, and only if it is still stale then. The lock code moved into its own module, `packages/sdk/src/file-lock.ts`.

- 3879896: Create schedules from the desktop. Automations → Schedules has a New schedule button that opens a form: what Moxxy should do, how often (every few minutes or hours, every day, weekdays, every week, once, or a cron), optionally between two dates, a name filled in from the prompt and the chat it runs in. It says in one sentence what will happen, points at what is missing under each field, and never saves a schedule that could not run. The screen itself is redrawn as cards in the Settings look instead of a table: each schedule says its repeat in words ("Every 30 minutes"), then its window, next and last run; a schedule can be deleted (after a confirmation), and the list refreshes itself every 30 seconds.

  Behind it: the new `scheduler.create` IPC command, checked in the host by `scheduleDraftProblem`, the scheduler's shared rules for a new schedule (`@moxxy/plugin-scheduler`); `useScheduler` gains `create` and an optional `refreshEveryMs`, and keeps one list for the whole window, so the Automations sidebar no longer misses a schedule created, paused or deleted on the screen; `Modal` takes a `className`.

  Fixed: a running Moxxy no longer misses schedules created, paused or deleted by the desktop or `moxxy schedule`, and no longer writes its old copy back over them. Each process kept its first read of `schedules.json` for good; the store now reads the file again before every read and every change (`sharedWithOtherProcesses` in `createJsonFileStore`).

- 24bd7f3: One set of rules for a new schedule, wherever it comes from. The `schedule_create` tool, `moxxy schedule add` and the desktop's New schedule form now check a draft with the same `scheduleDraftProblem` (split into `scheduleShapeProblem` and `scheduleTimingProblem`). A one-shot time more than a minute in the past is refused everywhere: the tool tells the model to ask the user for a new time, and the CLI exits with code 2 instead of only warning. A time set for the current minute still runs.

  Two processes changing the schedules file at the same moment no longer lose each other's change: a store created with `sharedWithOtherProcesses` takes a short-lived `<file>.lock` around each change, and takes over a lock left behind for more than 10 seconds by a process that died.

  The New schedule form starts with "Runs in" set to the chat you are in. It checks a custom cron as you type and shows an example when it is wrong. When the host refuses a save, the reason appears under the field it is about, in the form's own words; anything else shows as a sentence at the bottom of the form. The Schedules screen says "Next run: starting now" instead of "due now", and reads the list again a few seconds after the soonest run starts instead of waiting for the next 30-second refresh.

## 0.46.0

### Minor Changes

- 546836d: Replace the retired ChatGPT-token connection and transcription with official OpenAI API-key voice and Codex agent migration. Add shared Voice settings sections, concrete agent progress, and the stateless Responses API: always on OpenAI's own API; every other OpenAI-compatible server tries it first and falls back to Chat Completions when the server has no Responses route (Z.ai stays on Chat Completions; `api` in a provider's config pins either protocol). No paid-use confirmation dialog.

  A config that still names the retired ChatGPT sign-in is saved as "ChatGPT — Codex agent" once the Codex agent starts, so the move and its notice happen once; without Codex the config is left alone and provider recovery explains the removal with the real reason. Startup no longer stops when installing the Codex agent fails offline for a profile that had the sign-in only as a fallback.

  Expose the existing shared secret redactor at `@moxxy/sdk/redact` for browser consumers; voice progress masks credentials in commands, task descriptions and plan steps before shortening them.

  Wait for the first plugin preparation before provisioning a provider, so saving an OpenAI key on first launch cannot race the installer's writes.

## 0.45.0

### Minor Changes

- 71f8aa8: Claude and Codex now say how much of the person's plan is left. From three quarters of a window used, a line above the message box says so ("Claude has used 94% of its weekly limit · resets Sat at 08:00"); once the limit is used up, the turn ends with a note saying which limit and when it resets, instead of the agent's raw error, and the line turns red until then. The terminal shows the same line and note, and the phone app, Telegram and Discord the note, all from the same record in the conversation. The SDK adds the `account_limit` agent step event, `AgentAccountLimit`, `recordedAccountLimit`, `accountLimitOfEvent`, `accountLimitInForce`, `sameAccountLimit`, the `@moxxy/sdk/agent-account-limit` entry and `LLMProvider.agentName`.
- db33b95: The agent can ask you a Question when a decision is genuinely yours (`ask_user`): one to four questions, each with two to four suggested answers and room for an answer of your own. The Question is part of the conversation, so every place you talk to it shows the same one: a card above the composer in the desktop, a dialog in the terminal UI, a message with answer buttons in Telegram and Discord (a plain reply counts as your own answer), and a card on the phone. The first answer, from any of them, closes it everywhere, and the conversation keeps it: the transcript shows each question and what you chose ("You answered") in the desktop, the terminal UI and on the phone, and the bot's message is edited to say it. The focus window shows the Question too, beside the mark and in the Mini Chat. A Question never asks leave to act and auto-approve never answers it; with nobody to answer (a headless run) the agent is told to decide on its own and say what it chose. Goal mode runs unattended, so it does not offer the Question at all: the agent picks the sensible default and lists those choices in its final summary. A Question left open by a run that stopped is closed when the conversation resumes, so none is offered for an answer nobody waits on.

  For plugin authors, `@moxxy/sdk` adds the Question types and helpers (`QuestionItem`, `QuestionOutcome`, `openQuestionsFromEvents`, `questionAnswersProblem`, the draft helpers) and `ToolContext.ask`, `ToolDef.notInModes` (the opposite of `modes`), plus a `question-answer` tool display (`QuestionAnswerDisplay`, `isQuestionAnswerDisplay`, `questionAnswerLines`) for showing what the person chose. Runner protocol 26 adds `question.answer`; a newer client on an older runner gets an "update the CLI" error.

- 71e90e5: You can now see what Claude's and Codex's background work does. The desktop's work panel has an Agents pane listing the chat's helpers and the commands the agent left running. Picking one opens its mini chat (the helper's task, what it said and the tools it called, its answer) or what a command printed when it ended, with Stop while it runs. "Agent continued" in the chat opens the work that ended there instead of repeating its name in a box, the pane can point back at that entry, and a line above the message box says what runs in the background. A helper's steps now show as they happen, not at the agent's next turn, and work the person stopped on Codex opens no empty "Agent continued" turn. Every surface reads the same records: the list of what runs now is part of the session's info, so a restarted runner shows nothing stale running.

  The SDK adds the `subagent_message`, `background_work` and `background_work_ended` agent step events, `subagent_completed.stopped`, `AgentBackgroundWork`, `AgentWorkEnd`, `AgentActivity`, `agentActivityRecord`, `isAgentWorkEvent`, `isSubagentEvent` (also in the browser-safe `@moxxy/sdk/agent-work` entry), `LLMProvider.onAgentActivity` and `stopBackgroundWork`, `AgentTurnStart.workId`, `TriggerOrigin.workId`, `SessionInfo.backgroundWork` and `ClientSession.stopBackgroundWork`. Runner protocol v29 adds `session.stopBackgroundWork`. `@moxxy/agent-connection-kit`'s `AgentSessionPool` gains `onActivity`, `activity` and `running`.

- b6c11c4: Keep the Claude, Codex and OpenCode CLIs installed and up to date. Moxxy checks them at start and every hour (installed, signed in, and against the vendor's latest on npm) and keeps the answer in the session, so every surface says the same: a line above the prompt in the TUI, a line above the message box in the desktop (closable for an optional update until the next version), connection rows in Settings → Providers and in first-run setup with install and update and a progress bar, `moxxy doctor`, and the new `moxxy agents status|install|update`. Installs use the vendor's installer and updates the agent's own command; a CLI older than the versions Moxxy was checked against must be updated first, and the desktop never updates one during a turn. The SDK adds `ProviderDef.agentCli`, `AgentCliReport`, `fetchNpmLatest` and `killTree`; runner protocol 28 adds `provider.checkAgents`.
- 02119e8: Shared parts for agent connections, in the new private `@moxxy/agent-connection-kit`: the MCP server through which a vendor agent calls Moxxy tools (local only, with a token, browsers refused), a JSON-RPC client for agents that speak it over stdio, a pool that keeps one live agent per conversation, the mapping from Moxxy modes to the agent's own plan and goal, and a check of the installed agent CLI's version and how to update it. `@moxxy/sdk` adds `toolOutputForModel`, the one reading of a tool output for a model, now shared by the projection and agent connections.
- 29841af: Show a completion note when an agent-initiated turn finishes without a reply or tool activity, consistently across desktop, terminal, mobile and messaging channels.
- 211f80c: A file that Claude, Codex or OpenCode creates or edits now shows in the conversation as a diff, like an edit Moxxy makes itself: the path inside the project, the added and removed lines with their numbers, and a little context. Before, the chat showed only the agent's text, such as "The file has been updated successfully". The SDK exports the diff builders the connections use: `fileDiffFromText`, `fileDiffFromPatch`, `parseUnifiedDiff` and `diffPathIn`.
- 49dd789: Agent connections close four gaps found in the final check. A one-off request (a summary, a skill draft, memory, the research plan) gives the agent its instructions as instructions, no longer as words the person said. An agent the person comes back to hears the turns another connection ran meanwhile (`AgentStepRequest.missedTurns`, `renderMissedTurns` in `@moxxy/sdk`). A skill file saved while the conversation runs reaches the agent at its next turn. An MCP server set up both in Moxxy and in the agent reaches the agent once, through its own setup.
- 90ab0bb: The images a tool returned now show in the conversation: in the desktop as thumbnails under the tool's line, every image of the call, each opening in the image preview; in the terminal as a line naming how many came back, their kind and size. An image sent twice shows once. That covers Moxxy's own screenshot tools and what Claude, Codex and OpenCode look at while they work: a screenshot taken while controlling the computer, an image file read, the file Codex's `view_image` names. Before, the agent connections dropped the image, and the desktop showed the image of a Moxxy tool as base64 text. Every image is also handed to the model after a switch to an API connection. The SDK exports `toolImagesOf` and `imageToolOutput`.
- cb494ef: The Claude, Codex and OpenCode agent connections offer the models the agent itself offers: with the hourly CLI check Moxxy asks Claude (`supportedModels()`), Codex (`model/list`) and OpenCode (`opencode models`), so GPT-6.1 Sol, Haiku 5.5 and every OpenCode model show as they do in the CLIs, also while another connection runs the conversation. The usage bar shows the context window the agent reports it runs the model with (Codex `modelContextWindow`, Claude `modelUsage`, OpenCode `usage_update`), recorded in the log as a new `context_window` agent step event. The built-in lists, used until the agent answers, add `gpt-6.1-sol` (500k), start the other GPT-6 models at Codex's 272k, and replace Claude Haiku 4.5 with 5.5 (1M window, 128k output); an unknown Claude or Codex model starts at 400k, an OpenCode model at 200k. The desktop's context bar on an agent connection shows how full the agent's context is (Claude's last call, OpenCode's `usage_update.used`, Codex's last call, as a new `context_used` agent step event and `provider_response.contextTokens`) instead of the usage the whole turn added up, which showed 100% after a few tool steps.
- b6c11c4: Auto-approve on an agent connection is the truth from the first moment and the person's switch always wins. A conversation on the Claude connection reads how the person's Claude runs on its own (its settings, merged and trust-filtered the way Claude does) as it starts, so the switch shows on for a Claude that defaults to bypass permissions before the first message; once the person turns it off, Claude starts asking even over that default, also after a restart. Codex and OpenCode no longer turn on auto-approve the person turned off before their first message. The SDK adds `ProviderDef.ownAutoApprove`, `AgentStepRequest.autoApproveRecorded` and `autoApproveRecorded`.
- 887b8b7: Claude, Codex and OpenCode can now use the person's Moxxy skills. Moxxy lends them one more tool, `load_skill`, whose description lists the person's skills (project, user and synthesized) and the skill of a Moxxy feature whose tools the agent is lent (Moxxy Browser, Computer Use); the agent reads a skill's instructions by name. Claude and Codex see the tool upfront instead of behind their tool search (Codex sees all of Moxxy's tools upfront). A skill the agent has itself under the same name is left to the agent, and a skill saved during the conversation reaches the agent at its next message. Reading a skill no longer asks the person for permission, also in API conversations. When an agent says again that its limit is used up without saying when it resets, the reset it gave before still shows. The SDK adds `AgentStepRequest.skills` and `withKnownReset`.
- a8e8418: Claude Agent: the times Claude sets itself to come back (ScheduleWakeup, `/loop`, CronCreate) show above the message box ("Back at 22:59 · in 3 min") and under "Scheduled" in the Agents pane, read from Claude's own list (`SessionInfo.scheduledWakeups`, runner protocol 31); the turn it comes back in reads "Scheduled check-in". The Agents pane and the background line are drawn with the app's own pieces, and the desktop's close, warning, check, fit and broadcast marks are icons rather than text glyphs. The cron parser moved to `@moxxy/sdk/cron`.
- 322f2ce: An agent's list of steps now shows as one list per turn, updated in place as it works: done, in progress, waiting. Claude's task tools (`TaskCreate`, `TaskUpdate`, `TaskList`, or `TodoWrite` on older Claude Code), Codex's plan updates and OpenCode's `todowrite` (or an ACP plan) all feed it. Codex's checklist tool, off by default since Codex 0.152, is turned on for the conversations Moxxy starts unless the person's Codex config sets it either way. In the desktop it is a card in the conversation and, while the turn runs, a bar above the message field saying which step the agent is on; in the terminal it is a list of lines marked ✓, ● and ○. Before, every change to the list showed as a separate tool line with raw text. The SDK exports the `step-list` display and `stepsFromTodos`, `stepListOutput`, `stepListProgress`.
- 7868760: Groundwork for agent connections, where a vendor's own coding agent does the turn. A provider can now implement `agentStep`: the shared loop hands it each round and records what the agent did (its text, its tool calls marked `executedBy: 'provider'`, its session id for resuming, its approval policy as the conversation's auto-approve) as ordinary events, so every mode and surface shows it. The agent reaches Moxxy through `host.runTool`, `host.approve` and `host.ask`. Moxxy's end-of-turn reminders stay out of such turns unless a checkpoint sets `agentConnections`. Providers without `agentStep` behave exactly as before.
- 4af5560: Helpers an agent starts itself now show as sub-agents, the same row as Moxxy's own: Claude's `Agent` tool (with the helper's tool calls and answer), Codex's subagents (their tool calls, answer and tokens from their own thread) and OpenCode's `task` (its answer; OpenCode does not report the helper's tool calls, so the row does not count them). A helper still working when its turn ends says "in the background" on its row, and what it does later shows in a row of its own where it happened. Before, Claude's helper's tool calls showed as the main agent's, and a Codex subagent finishing its turn ended the Moxxy turn before Codex answered. The SDK adds the `subagent_started`, `subagent_tool_call` and `subagent_completed` agent step events and `SUBAGENTS_PLUGIN_ID`.
- ee669b7: Claude, Codex and OpenCode now always see Moxxy's tools. Each agent reads its tool list once, as its session opens, so Moxxy lists every tool of the conversation from the start and keeps the list the same across modes; a tool the current mode does not offer runs nothing, and the agent is told why ("ask_user is not available in goal mode…"), which the conversation shows like any tool result. A plugin added partway through a conversation reaches the agent too: Claude and OpenCode re-read the list, and Codex restarts its app-server and resumes the same thread. Claude's tools are listed before it starts instead of a moment later, and a Claude conversation no longer hangs on the message after a goal turn.

  For connection authors, `@moxxy/sdk` adds `ModeContext.allTools` and `AgentStepRequest.allTools` (every tool of the session, in any mode).

- 3c1527c: When Claude's background helper finishes between the person's messages, Moxxy now opens a turn for Claude at once, marked "Agent continued", with the helper's work and Claude's report. Before, that report waited for the person's next message and mixed into its answer. Moxxy's rules now apply to a helper's commands between turns as well (before, only Claude's own approvals did). The phone app folds helpers the same way as the desktop, including "in the background", and shows these turn notes. The runner no longer treats a turn started later from within a client's finished turn as that client's. The SDK adds the `'agent'` trigger origin, `LLMProvider.onAgentTurn`, `AgentTurnStart` and `AgentStepRequest.continuesAgentTurn`.
- 178a215: When Claude, Codex or OpenCode uses the person's computer with its own tools, Moxxy now says so: the desktop shows the Computer Use strip at the top of the conversation ("Codex is using your computer", the app it last named, Stop to stop the turn), and the terminal a line above the prompt (Esc stops it). It shows from the agent's first computer call in the turn until the turn ends. The SDK exports `agentComputerUseOf`, and a provider can name its agent (`agentName`), which session info reports.
- 7cc93a2: "Always allow" on a request for access to an app now saves just that request: full access to Safari is let through later, also in a new conversation, but a request for Terminal or for more control still asks. Before, the answer was saved for the whole tool and every later request passed unasked. Within the conversation the answer covers the same request only, and Telegram and Discord now keep "Allow session" to the same request too for such a tool.

  For tool authors: the permission file takes `inputEquals` (exact values per input field), the SDK adds `alwaysAllowRule` and `createSessionGrants`, and runner protocol 32 carries `inputEquals` in `permission.addAllow` (a client never sends it to an older runner).

- 6e54a6b: Claude Agent connection: the `claude-code` provider now hands each turn to Claude Code itself through the Claude Agent SDK (installed into `~/.moxxy` the first time the connection is used), on the Claude Pro/Max sign-in. Claude keeps its own prompt, tools, skills and settings; Moxxy shows what it does, asks before each of its tools with the permission rules applied, shows its questions, runs plan and goal mode through Claude's own, and lends it Moxxy's tools over a local MCP server. The text mode and its `<moxxy_tool_calls>` protocol are gone. The SDK adds `req.sessionId` to `agentStep`, a `goal` event, and `onAgentGoal`, through which goal mode ends when the agent says its goal is met. `@moxxy/agent-connection-kit` is now published, since the connection installs from npm.
- 8472068: ChatGPT — Codex agent connection: the new `codex-agent` provider (`@moxxy/plugin-provider-codex-agent`) hands each turn to Codex itself through `codex app-server`, on the ChatGPT sign-in of the person's installed Codex CLI. Codex keeps its own instructions, config, tools, skills and MCP servers; Moxxy shows what it does and its approvals, turns its plan-mode questions into Moxxy questions and its plan into the plan card, runs goal mode through Codex's own thread goal (ending when Codex says it is met), and lends it Moxxy's tools over a local MCP server. Auto-approve gives only the current conversation's Codex full access; `~/.codex/config.toml` is never edited. The SDK adds a `plan` agent event and `onAgentPlan`, through which plan mode shows an agent's own plan in its card. `@moxxy/agent-connection-kit` gains `Inbox`, `untilStopped` and `transcript`. The `openai-codex` provider is now labelled "ChatGPT — Moxxy".
- deeeeea: ChatGPT — Codex agent: Moxxy's fast mode now runs the conversation's Codex on its fast tier (Codex's `/fast`, the `priority` service tier) and hands it back to the person's own setting when turned off; `agentStep` requests carry `fast`. When the person declines one of Codex's tools, their reason reaches Codex in its running turn (`turn/steer`), or in its next message when the turn can no longer take input, since Codex's approval answer has no room for it.
- 9bfe644: Codex and OpenCode show their real auto-approve from the moment a conversation opens, not from the first message. Codex is asked for the folder's config by a short-lived `codex app-server` (no thread is started) and OpenCode for its build agent's rules. Work outside the project still asks the person while auto-approve is the one OpenCode's own rules turned on, also after a new OpenCode loads the session; once the person chose auto-approve it no longer asks. The SDK adds `AgentStepRequest.autoApproveFromAgent` and `autoApproveFromAgent`.
- d2de3a1: A question the agent asks can no longer leave the conversation stuck.

  - A question Codex asks while it works is shown at once instead of when its turn ends. An answer given while Codex works goes into its running turn. When Codex finishes without the answer, the question closes with the note that Codex went on. When Codex ends its turn on the question (plan mode), it still waits for the answer as before.
  - A new message from the person closes any question an earlier turn still waits on, so that turn ends and the new message runs. A message an agent or a trigger started does not.
  - An open question stays on screen while any turn runs, not only while the turn that asked it runs.
  - The question card on Telegram and Discord says why a question closed: the agent went on, or a new message was sent.
  - Desktop and terminal history keep the reason a question closed without an answer. A new message interrupts a Codex turn blocked on native user input before that turn can keep waiting on an empty answer.
  - `@moxxy/sdk`: `QuestionAsker` callers can pass `{ signal }` to `ModeContext.ask` and `AgentStepHost.ask`; aborting it with `QUESTION_CLOSED_AGENT_WENT_ON` closes the question with that note. A dismissed `QuestionOutcome` and the `question_resolved` record carry an optional `note`. New exports: `QUESTION_CLOSED_AGENT_WENT_ON`, `QUESTION_CLOSED_NEW_MESSAGE`, `questionCloseNote`, `QuestionCloseNote`, `QuestionAskOptions`.

- 7d718f6: A conversation on the Claude, Codex or OpenCode agent connection now lasts until you delete it. When the agent starts a new session of its own while the conversation already has turns (its earlier session is gone, or you switched agents partway), the session starts from Moxxy's record of the conversation: the latest turns word for word, a line for each older turn, and a note that this is history rather than a new request. Claude no longer fails every message of a conversation whose Claude session was cleared. `recall` now searches the whole conversation (`query`) and reads any turn by its number (`turn`), and the three agents get it, so a detail from long ago is still found. The SDK adds `AgentStepRequest.earlierConversation`, `renderEarlierConversation`, `searchConversation` and `conversationTurns`.

  Codex now sees Moxxy's tools (`ask_user`, `recall`, the browser and the others it is lent): Codex reads the tool list once, as a thread opens or resumes, and Moxxy now has the list ready by then instead of only once the turn starts.

- 6f4d652: A new conversation no longer starts on the provider's biggest model when no default model is chosen. It starts on the provider's light starter model instead: Haiku 5.5 for Claude, GPT-6 Luna for Codex (both the agent connection and the ChatGPT sign-in). A default model chosen in Settings → Default model still comes first, and a conversation keeps the model it last ran on. Settings → Default model, the chat's effort and fast controls, a bot's "Default" model and the terminal's header now show the model that really runs, not the first one listed. The helper calls Moxxy makes by itself, outside the conversation, run on the starter model too instead of the biggest one: merging memories (`memory_consolidate`), drafting a workflow (`workflow_create`, unless the host sets a draft model) and the post-turn reflection.

  The SDK adds `LLMProvider.starterModel`, `ProviderDef.starterModel`, `ProviderInfo.starterModel` and `startingModel()`. The runner protocol goes to v30 (`ProviderInfo.starterModel`, additive); an older runner leaves it out and surfaces fall back to the first listed model.

- d118b03: OpenCode agent connection: the new `opencode` provider (`@moxxy/plugin-provider-acp`, an Agent Client Protocol adapter with OpenCode as its first agent) hands each turn to OpenCode itself through `opencode acp`, with the person's own OpenCode setup, permission rules and models (the picker offers what `opencode models` lists). Moxxy shows what OpenCode does, answers its permission asks through the usual approval (by itself while auto-approve is on, standing deny rules still applying), shows its real approval state in auto-approve (on with OpenCode's defaults, which ask for nothing; turning it off restarts that conversation's OpenCode once with the person's rules made to ask, for that process only, denials kept), hands it the person's reason after a refusal, cancels its prompt on Stop, loads its session after a restart, and lends it Moxxy's tools over a local MCP server, which now tells an agent that read the tool list once (OpenCode reads it when its session opens) that a turn brought other tools; OpenCode's config is never edited. Providers now say through `agentOwns` whether their agent keeps its own plan and goal (Claude, Codex); for an agent without them, Moxxy's plan and goal modes lend `plan_complete` and the goal tools and nudge it like any model, and a round in which the agent ran its own tools counts as work.
- 2160501: OpenCode agent: work outside the project folder, which OpenCode asks about even on its defaults, still goes to the person while auto-approve is the one Moxxy turned on for a new conversation; once the person switches auto-approve themselves, Moxxy answers it too. Agent approvals take `askPerson` for this (`AgentApprovalRequest.askPerson`, `PermissionContext.askPerson`), which lets the person answer even while auto-approve is on; standing rules still decide first.
- a06de31: A tool can now narrow what "allow for this session" grants: `PermissionRule.sessionScope` names the input keys a session grant is tied to, so only the same request passes unasked later. The desktop honours it. `computer_request_access` uses it, because approving it grants access by itself: allowing one request for the session lets that same request through again, while another app, full control, the clipboard or system chords still ask.

### Patch Changes

- 84ff880: The desktop finds the agent CLI the terminal runs even when the login shell does not answer: folders added only as a fallback (`/opt/homebrew/bin`, ...) come after the vendor installer's copy, so an old Homebrew `claude` no longer wins over a current `~/.local/bin/claude`. The version check, a conversation and Update now use the same copy, also one named by `CLAUDE_CODE_EXECUTABLE`, `CODEX_EXECUTABLE` or `OPENCODE_EXECUTABLE`. Of nvm's node versions the default one is searched first and the rest newest first (not by name), so an OpenCode under an old node no longer wins. A login shell that does not answer in time is stopped together with whatever its profile started. A failing shell makes way for the account's own shell and then launchd's PATH on macOS. Notices, `moxxy agents status` and `moxxy doctor` name the file checked and where it came from; a Homebrew copy updates with `brew upgrade`, and a copy inside an app (the Codex in ChatGPT.app) is left to that app.
- 072b8b5: An agent that comes back to a conversation, or goes on in a new session of its own, acts on the person's new message again instead of taking it for part of the earlier turns Moxxy hands it. Moxxy's record of the conversation now ends by saying that the person's newest message comes next, and Claude gets the record in a message of its own before the person's message, as it already did before a goal; on the first message after a switch Claude answers a few seconds later.
- 318d476: An agent that joins a long conversation, or whose own session is gone, now searches the conversation before it answers about something older. Moxxy hands it the latest turns word for word and one line for each older turn; that record now says it is incomplete and tells the agent to call `recall` before answering and never to say it does not know without searching. Before, Codex answered "I only have a short summary of that turn" and offered to look instead of looking.
- 1329245: Reading an agent CLI's version and trimming the project folder of a diff path take time linear in the text, instead of quadratic on a long run of digits or separators. Collaborative-mode tests on real git get a longer timeout on Windows.
- 46b20d3: On Windows, a conversation with Codex no longer opens an empty console window beside Moxxy. Behind an npm install's `codex.cmd`, Moxxy ran Codex's `codex.js` with Node, and that script starts Codex's own `codex.exe` without hiding its window, so Windows gave it a console of its own for as long as the conversation ran. Moxxy now starts that `codex.exe` itself, hidden, with the environment `codex.js` would give it (`CODEX_MANAGED_BY_NPM`, `CODEX_MANAGED_PACKAGE_ROOT`), and falls back to `codex.js` only when the program is not where npm puts it. An `ExecutableTarget` that runs a program directly can now carry environment for it.
- 2b9c87f: Plan mode hands in the plan without asking for approval: a tool a mode offers only for its turn (`plan_complete`) now has its declared permission honoured, as the tool call carries the offered tool's rule to the resolver (`PermissionContext.toolPermission`). Standing deny rules still refuse it.
- 332e4c2: Collaborative mode is gone. The desktop no longer has a Collaborate tab, the terminal no longer has `/collab`, and the CLI no longer has the internal `moxxy collab` and `moxxy agent` commands. The `@moxxy/mode-collaborative` and `@moxxy/plugin-collab` packages are no longer bundled and were removed from the repo and from the install catalog. The `collab.*` desktop IPC commands and events and the `CollabRunSummary` type were removed, along with `CollaborationBlock` and its views in `@moxxy/chat-model`. Collaboration events in old saved runs are no longer shown.
- 066a949: Skills installed with `npx skills` now load: a skill description may be up to 1024 characters (was 240, which silently dropped most third-party skills). The desktop Skills view lists folder skills (`<name>/SKILL.md`) and shows why a skill cannot load, and a new built-in `install-skill` skill tells the agent to copy installed skills into `~/.moxxy/skills` and check them before reporting success.
- fa44b8c: Move to zod 4.6.6, the fix for GHSA-mrhx-c7xc-m3w5 (a crafted value could make validation use up memory). Moxxy keeps zod 3's API from it: every import is now `zod/v3`, and `z` from `@moxxy/sdk` is zod 3's API as before, so schemas, validation and the tool schemas models see are unchanged. The SDK's `zod` peer range is now `^4.6.6`. A plugin should build its tool schemas with `z` from `@moxxy/sdk` or `zod/v3`: one built with zod 4's API reaches the model with no fields. Also pick up undici 8.12.3, 7.30.1 and 6.29.1 (GHSA-xjj6-f33q-929c, GHSA-4qv8-2p9j-2685, GHSA-f72v-6w45-q472) and fast-uri 3.1.9 (GHSA-w74x-v6f9-j3xg and three more).

## 0.44.0

### Minor Changes

- d70839e: Large attachments no longer lock a chat in a reconnect loop. The runner keeps a client that is still taking a large frame (it drops only one that takes nothing for the grace window), sends clients large attachments by name and size only, and caps each history page; a client reads an attachment's bytes back in slices with the new `session.readAttachment` (runner protocol 26). Each model request carries at most 20 MB of attachments: the newest go in full, older ones become a note, and `recall({ attachment })` (a file name or the note's key) shows one to the model again, even from a summarized turn. The Anthropic provider now sends an image or document returned beside a tool result inside that result instead of dropping it. The desktop re-attaches to a runner that is still alive instead of restarting it, stops with a clear error after repeated failures, logs a runner that fails to start instead of crashing, and attaches any file: one the model cannot take whole goes as a note with its path on disk. A chat already stuck this way opens again after the update, with its history intact.

## 0.43.0

### Minor Changes

- a501dbd: A turn that ends right on a step that did not get done is reminded once to take another way or to say what stops it. A run of browser or Computer Use steps that stops short now says so in its result (`shortfall`), and the default mode asks once before the turn closes — not after a later step that worked, a hand-over to the user, a refused permission, an error or Stop. Switch it off with `context.unfinishedStepCheck: false`.

### Patch Changes

- 7b24827: The agent stops less often at the first failed step to ask whether it should go on. Every model request now carries a rule (in `AGENT_CONDUCT`) to try another route before ending the turn and to take the next step instead of offering it, while still asking for what only the user has and before anything that cannot be undone. The built-in `self-heal` skill now covers only Moxxy's own broken parts — a plugin, MCP server, provider or permission rule — so an ordinary error in a task no longer ends in a proposal that waits for approval. On macOS, Computer Use no longer ends the turn when the app it was asked to use has no open window; it opens one and carries on.
- 45f501a: Avoid false cookie handoffs for footer settings buttons and recognize necessary-only consent choices, including IKEA's Polish label.
- 1c4d5aa: Keep observed section headings with repeated browser action labels so product-specific buttons can be distinguished without guessing. Include descriptions when validating learned targets so a same-named button in a different section is not reused.
- 889810e: Preserve completed, provider-owned reasoning items through the event log and replay them to ChatGPT OAuth on stateless tool continuations. Keep replay independent of visible reasoning summaries, retain multiple items without forwarding another provider's state, and ignore unfinished streamed state.
- 3b0fcdf: Bind cookie rejection to a confirmed banner and its control UID, preserve mixed checkbox states, and distinguish Computer Use user/access blocks from failures and uncertain effects so continuation never suggests bypassing a block or blindly repeating an unconfirmed action.

  Preserve human consent handling for full terms-agreement labels independently of the exact cookie-decline match.

- 0a44449: A tool now declares that the user's refusal ends the turn with `refusalEndsTurn` (Computer Use tools set it), instead of the SDK matching `computer_` names. Only the user's answer ends the turn: a `permissions.json` rule or a plugin hook refusing such a tool comes back to the model as a failed step, and a standing rule's refusal is now recorded as `policy` rather than `resolver`.
- 235ae19: End the current turn after a Computer Use permission denial, cancelling remaining batch actions without retries, alternate tools or continuation reminders. New user turns retain normal permission checks.

## 0.42.1

## 0.42.0

### Minor Changes

- 1bde2f6: The agent checks live facts — prices, timetables, availability, news — before stating them, and says so plainly when it has not. Redoing earlier work keeps every choice you already settled (dates, one-way or return), and the record of an older turn now keeps your own words, so such a choice survives once the turn is summarized. Moxxy speaks of herself in one form in Polish ("sprawdziłam") in both the chat and Voice Mode, instead of switching between "sprawdziłam" and "sprawdziłem". The chat no longer shows "Context compacted" after nearly every reply: the routine record of a finished turn only moves the context meter, and a compaction the context forced is still announced. `Sleep` no longer invites waiting on an app or page the agent acted on, or retrying a lasting condition such as a Wayland session.

  `@moxxy/sdk` adds `AGENT_CONDUCT`, `SELF_REFERENCE_NOTE`, `withAgentConduct`, and an optional `routine` flag on `CompactionEvent`.

- ac81f33: The agent now waits on events instead of sleeping on a clock. `Bash` takes `background: true` to start a long command (a dev server, a watcher, a slow build) as a job and return its id at once; the new `Wait` tool wakes the instant that job finishes or prints output matching `until`, and `StopJob` ends it. Closing a conversation stops its jobs. A collaborative run's coordinator now resumes the moment an agent finishes or its process exits instead of on a 500 ms poll. `Sleep` accepts `ms: 0` next to `seconds` (models sent it and every such first sleep failed). The SDK exports `waitFor` / `wakeAfter` for event-driven waits with a deadline. `moxxy -p` now closes its session on Ctrl+C / SIGTERM before exiting, so neither background jobs nor a running foreground command are left behind as orphans.
- f44cf63: The browser costs far fewer tokens on large pages. A page read has a size limit and says what it left out; a list that empties reports one line instead of every row that went; `browser_find` looks words up on the page and returns only the matching rows (a matching label brings its field); a run of steps ends with a short read; and once a tab is read whole again, its earlier reads are sent as a one-line marker that `recall` can expand (a new `supersede` contract in `@moxxy/sdk` any tool result can use). `web_fetch` can wait for a service that was just deployed to come up (`untilUpMs`) instead of reporting it broken while it starts.
- 54d629a: A tool can be marked `alwaysLoaded` to stay in the request when the tool list is loaded lazily. Computer Use marks `computer_request_access` and `computer_run`, so a task no longer spends a model round on `load_tool`.
- ca9a67f: Approving a `computer_run` call on an app that is not granted yet now grants that app for the conversation at its default level, so a task no longer spends a model round on `computer_request_access`. Approvals record whether the call was decided now (`decidedNow`); a standing "always allow" rule grants no new app.
- 467542f: Computer Use: the control snapshot can now carry the agent cursor (its phase — idle, moving, executing, delivered or failed — and its place as a fraction of the target window) and the target the human sees (app and window title). The cursor disappears from the snapshot once Computer Use is stopped or its helper has failed. On macOS, observing an app shows Moxxy's own pointer in a click-through overlay ordered just above that app's window, kept out of screen sharing; the real mouse pointer does not move. The pointer glides along a short arc (it jumps under Reduce Motion), can mark a press and frame the element it is about to use. A window on another Space gets no overlay, but its cursor position is still reported.
- 808bbfd: Computer Use status reaches every attached client as it changes, and the user can take over. The runner pushes a `computer.changed` notification (protocol 23) instead of being polled, the desktop forwards it to the chat, and the control strip names the app and window under control, shows the state as text with an icon, and offers Stop, Take over and Resume from the keyboard. Take over pauses the agent, lets go of any held key or button and hides the agent cursor until the user resumes. SDK: `ComputerControlService.subscribe` and the `takeover` control command.
- c329313: Allow selecting custom model IDs with an explicit or 200,000-token context window.
- bd8473c: Moxxy now requires Node.js 22.19 or newer; Node 24 LTS is the recommended and default version. Node 20 reached end of life in April 2026, and the updated `openai`, `undici`, `officeparser` and `vitest` no longer support it.

  Dependencies are updated in one batch: `@modelcontextprotocol/sdk` 1.31 (fixes a high-severity advisory), `openai` 7, `undici` 8, `officeparser` 8, `vitest` 5 with `@vitest/coverage-v8` 5, plus the non-major group (Anthropic SDK, turbo, typescript-eslint, Expo patch releases and others). Document text extraction drops an option officeparser 8 removed; behavior is unchanged.

  Stopping `moxxy mobile` on macOS and Linux now ends the Expo server too, not only the npm process that started it; before, Expo could keep running in the background and hold port 8081.

- 40b40f4: Add Google Gemini Flash-Lite speech synthesis with configurable cloud voices, interruption-aware sentence playback, and speech cleanup for links and file paths. Settings → Voice now holds everything voice in one place: the Voice Mode engine (Local / GPT-Live) and, for the Local engine, the spoken voice (Gemini Flash-Lite or Local Piper).
- 194abc6: Desktop Voice Mode can now talk through GPT-Live over the existing ChatGPT login (Settings → Voice). GPT-Live holds the conversation itself with the chat as context; when the user explicitly asks for a task, the user's own transcribed words run as an ordinary agent turn and GPT-Live reads back that turn's real result. Conversation it answers itself is recorded into the chat through the new runner method `session.recordExchange` (runner protocol v20). While a task runs, GPT-Live hears the agent's progress and answers status questions itself; the agent works on one task at a time, so a task asked for by voice while it is busy is not started (voice never feeds the chat queue). Nothing is sent to GPT-Live while it is speaking, so its answers are no longer cut off mid-sentence. Voice conversation spoken while the agent works is appended after that turn ends as one collapsed "Voice conversation" block (new `TriggerOrigin` kind `voice` in the SDK), so it never enters the running task's context. In both voice engines the Voice Mode rail now shows "Agent thinking · m:ss" or "Agent writing a reply" while the agent works between tool calls, instead of "No tools running".
- 40d310e: A session with more than 200 tools now sends the model only the core tools and an index of the rest, without being asked to (`context.lazyTools` unset; `true` and `false` still force it either way). With several MCP servers connected, every request used to carry all tool schemas (513 tools and 410 KB in the measured setup), which cost 7–9 s per request. Tools that share a name prefix are listed as one family and loaded with one call: `load_tool({ name: "computer_*" })`.

  SDK: `ToolDef.liveState` marks a tool that looks at state outside the session (a screen, an app). Its repeated calls count toward the stuck-loop guard only when they come back to back. New exports: `shouldGateTools`, `matchLoadableTools`, `LAZY_TOOLS_AUTO_THRESHOLD`.

- 5ca8fbe: Fast mode: `context.fast` (and the desktop's model panel) asks OpenAI for its priority tier on models that offer it (`supportsFast`). The conversation's reasoning effort and fast mode live in the session, reported in `SessionInfo` and switched with `session.setFast` (runner protocol v24), so every client shows the same values; reasoning that is on without a set effort shows as **Default**, not Off. Effort and fast switches made in quick succession reach the runner in order, the last one winning. The desktop sets both under the model list in **Model & usage** instead of in Settings → Providers.
- c273722: Fix channel bots answering every message with "No active provider" right after pairing (Discord, Telegram, Slack, Signal, WhatsApp). The pair flow ran the bot on the setup probe session, which never activates a model; a successful pairing now stops that bot and starts the channel for real with the configured model (or hands back to `moxxy onboard` as before). Adds `finishPairing` to `@moxxy/sdk` for channel pair flows.
- 5a18a15: Reasoning effort has a new level, `xhigh`, in `context.reasoning.effort`, in the desktop's provider settings and in the SDK's `ReasoningEffort` type. Anthropic models receive it as `high`. `context.reasoning` from the config is now applied when a session starts; before, it only took effect after the config was edited while Moxxy was running, so one-shot runs always used the provider's default effort.
- 97c44bd: The agent no longer reports on work that has not finished. A browser read lists what the page itself marks as still working (`aria-busy`, a progress bar with no amount) and an action says when the page was still changing as it returned; any tool result can say so through the new `Progress` contract in `@moxxy/sdk`. The default mode then asks the agent once, at the end of its turn, to wait and look again before it reports. Turn-end checkpoints can declare `applies` to be skipped without a trace on turns they do not concern.
- 8a10b7d: Auto-approve belongs to the conversation: switching it from Discord (`/auto-approve`) shows in the desktop's chat with the bot, and switching it in the desktop applies to the bot's own turns. The switch is recorded in the session log (runner protocol v21 adds `session.setAutoApprove`; `SessionInfo.autoApprove` reports it). A new conversation starts with it off.
- a34b1d7: `@skill-name` in a chat prompt calls that skill for the request, on every surface (desktop, terminal UI, channel bots, mobile): the skill rides on the prompt as an attachment, so every client and every replay sees it, and a prompt a trigger wrote calls nothing. Skills gain `aliases:` (other names to mention them by; `_` reads as `-`) and `disallowed-tools:` (tools withheld from a request that mentions the skill, and from the sub-agents it starts). `@computer_use` calls Computer Use and keeps Moxxy's in-window Browser out of that request; the browser skill no longer tells the agent to use the in-window Browser when the user names another browser such as Arc. The SDK exports `mentionedSkills`, `skillAttachment`, `withoutTools` and `toolPatternMatches`. In the desktop, typing `@` in the composer opens a menu of the tools a prompt can call (Computer Use and Moxxy Browser first, labelled by the skills' new `label:` field), narrowed as you type; arrows, Enter/Tab and Escape drive it (Escape closes it for that @ word only), and `@moxxy_browser` keeps Computer Use out of its request. The SDK also exports `mentionQueryAt`, `mentionOptions` and `insertMention`, `SessionInfo.skills` carries each skill's description, label and aliases, and `@moxxy/client-core` has `useMentionPicker` for any composer.
- 1e5cb75: A skill that lists `allowed-tools` is no longer offered to the model when none of those tools exists in the session (an MCP server that is not connected, a plugin that was replaced). `load_skill` by name still loads it. SDK: new export `skillsWithinReach`.

  Computer Use on macOS sends the model a shorter state for web pages: the context menu every page element offers, empty groups and nodes that only repeat their parent's name are left out. A YouTube channel page went from 55,000 to 22,000 characters.

- fe2eb5a: A tool can name the modes it is for (`modes` on `defineTool`); other modes do not offer it to the model. Goal mode's goal*complete/goal_abandon and the collaboration's collab*\* tools are now offered only there — in a plain browser task the model took goal_abandon and gave the task up. New `toolsForMode` in the SDK. The browser skill says plainly that allowing a site is a step the agent takes, never a reason to stop.
- a34b1d7: Commands the agent runs get a UTF-8 character type when the environment sets none, so `pbcopy` keeps Polish letters instead of writing mojibake ("pamińôńá" for "pamięć"); the SDK exports `utf8Locale`. The shared terminal sources a long or multi-line command from a private temporary file instead of typing it in, so a heredoc script no longer leaves the shell at `heredoc>`, and a shell still waiting for the rest of a command when the timeout comes gets Ctrl-C and says so.

### Patch Changes

- 2f408fa: On Windows a settings change — such as turning a provider off — is no longer lost when another process happens to be reading the same file at that moment. The atomic file writer now waits briefly for the reader instead of failing.
- 9cb28d6: Pick up patched electron 43.7.7, undici, ip-address 10.7.1, brace-expansion, axios 1.20.0 and image-size 2.0.4 (with the metro patch that hands it a buffer). The dependency audit now keeps a reviewed list of advisories that have no upstream fix yet; it holds one entry, node-forge GHSA-86w9-cpqp-85rv, reached only through the Expo CLI's local iOS signing helper, and fails again as soon as a fix is published or the package appears anywhere else.
- e825fa1: A conversation no longer gets stuck on `No tool call found for function call output` after a long-running tool finishes late. When a tool call was answered only after later turns had begun, the `segments` compactor could summarize the call while leaving its result behind, and every following request was rejected by the provider. The compactor now stops its window before such a call, and the projection drops a result whose call was summarized away (and answers a visible call whose result was), so sessions already in that state recover on their next message.
- bf368a0: The desktop shows Stop while another client of a conversation runs a turn — such as the Discord bot's agent working on a Discord request in Channels → Discord — and stopping it there stops the bot's turn. A runner now lists every running turn in `SessionInfo.runningTurns`, including turns a channel bot runs inside it, and `abort` reaches them (runner protocol v22). Browser tabs in the workbench stay open when you collapse the workbench or switch to another pane, until you close them.

## 0.41.3

### Patch Changes

- 6fefc59: Pick up patched undici (GHSA-3wwx-pv8p-q78v) and ip-address (GHSA-rpw4-54j3-4h4q, GHSA-2vr4-cq9g-pvrc).

## 0.41.2

## 0.41.1

## 0.41.0

### Minor Changes

- b01809e: Record optional provider-call stage timings on response events to distinguish context preparation, hooks, local stream handling and adapter/network/provider waiting without changing model requests or tool execution.
- 46136ab: Add an independent Windows x64 Computer Use helper with explicit window and observation targets, bounded UI Automation, capture metadata, input cancellation and desktop ownership. Preserve existing macOS operations and clean screenshot files after conversion failures.

  Preserve unchanged window identities, reject changed control values, explicitly restore minimized windows, support verified background EDIT value changes, and wait locally for focus without replaying interrupted input. Native protocol v2 separates active execution deadlines from human waiting and supports explicit pause/resume. An independent guardian retains the injected-input ledger across worker termination.

  Move accessible pause/resume/stop controls into a non-activating native guardian panel. Add an installed-application catalog and explicit reuse/new-instance launching with correlated window results instead of command-text interpolation.

  Expose session/turn-owned Computer Use state and human controls through an optional SDK service, runner protocol v12 and validated workspace-specific desktop IPC. Preserve stopped-turn tombstones and ordinary chat compatibility when the service is absent.

  Add filtered, observation-scoped accessibility reads and Windows-specific request guidance. Offer a consent-based offline Computer Use upgrade from full Windows installers with private dependencies, hash checks, backups, npm ledger alignment, isolated runtime verification and interrupted-update recovery; leave other extensions and user credentials untouched.

  Add semantic UIA action receipts with modal-safe execution, bounded accessible text reading and literal selection, and explicit window typing that rejects protected focus. Distinguish native-panel Stop from a process failure and present exact-turn human controls in the desktop chat surface.

- ba473d9: Persist workflow-scoped approvals and expose decisions/revocation in the desktop. Gate direct workflow tool steps with the shared dispatcher and cancel work before shutdown disposers. Coordinate permission-window focus without replaying input (native Computer Use protocol 4, runner protocol 13).

### Patch Changes

- 9039517: Preserve model-facing schema bounds and null alternatives, ship Windows Computer Use schemas with the extension, and distinguish invalid observation references from focus changes. Add installed-tool and real Notepad typing regression coverage.
- c6ee82d: Update bundled OpenAI connections transactionally with private dependencies, consent for local changes, and rollback; preserve workflow cancellation distinctly in execution results, persisted history, cron and desktop instead of reporting Stop as a failure.
- f13cda7: Add confirmed workflow deletion with schedule tombstones and prefer the bundled CLI over stale writable copies.

## 0.40.0

### Minor Changes

- 7e47604: Raise the supported Node floor from 20.10 to 20.19. Node 20.10 through 20.18 are no longer supported; upgrade to Node 20.19 or newer (22.x and 24.x remain supported). The floor moved so the toolchain can take security-patched dependencies that require `node:util.styleText`, which landed in Node 20.12.

## 0.39.0

### Minor Changes

- 1d983d9: Fix Windows desktop packaging, shell-free command launchers across supported Node versions, first-launch plugin readiness, optional Local Piper installation without Git with accurate progress and automatic recovery, OAuth browser handoff, reliable provider activation, and live local-model discovery with persistent exact model selection and Ollama runtime context-window accounting.

## 0.38.0

### Minor Changes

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

## 0.37.2

### Patch Changes

- 84dd2c5: Harden network caches, browser launching, managed configuration, HTTP errors, and client view state against unsafe input.

## 0.37.1

### Patch Changes

- e80b9d6: Replace vulnerable regular-expression parsers with bounded linear-time input scanners.
- abd9482: Harden HTML, URL, command argument, and frontmatter sanitization across user-facing runtimes.
- 5e4ca9f: Patch vulnerable dependencies, enable continuous security scanning, and harden Metro image parsing.

## 0.37.0

### Minor Changes

- 78938f8: Introduce the developer-alpha product contract and personal golden path, redesign the TUI around a one-time workspace welcome, contextual work status, consequence-first approvals, responsive Runs, Models, and product-facing Extensions, progressively disclose CLI and TUI commands by capability, auto-allow real-path-safe reads inside the workspace, and add bounded data-only client chrome slots for extensions.

## 0.36.1

## 0.36.0

### Minor Changes

- bc7844e: Bound a session's context by policy instead of by how long it has been running, and give the desktop a real keymap.

  A new default compactor (`segments`) records every finished turn as one dense sub-session record (Asked / Did / Outcome / Facts / Open) that replaces the turn's raw events in context. Once the index of records passes its cap the oldest fold into a chapter, so the index is bounded too. Nothing is lost: the event log keeps every original event, the new `session_recall` tool searches the records, and `recall({ turnId })` restores one sub-session verbatim. `summarize-old-turns` stays registered as the protected floor and is selectable via `plugins.compactor.default`.

  SDK: compaction ranges now supersede any earlier range they fully contain (`activeCompactionRanges`), which is what lets a compactor re-compact its own summaries; projection and the token estimate share that one decision. `summarizeWithProvider` is extracted so compactors don't each re-implement the summarize-or-degrade-but-never-on-abort contract.

  Desktop: one registry-backed keymap with a single window dispatcher: ⌘K palette, ⌘L composer, ⌘F search, ⌘. interrupt, ⌘N session, ⌘⌥↑/↓ session switching, ⌘B sidebar, ⌘J workbench, ⌘1-5 destinations, ⌘, settings, ⌘/ for the shortcut sheet, which renders from the live registry so it cannot drift from what is bound.

  Also fixes a pre-existing name drift: the CLI's compactor floor and built-in default referred to `summarize`, but the def is named `summarize-old-turns`, so neither ever matched.

## 0.35.4

## 0.35.3

## 0.35.2

## 0.35.1

## 0.35.0

### Patch Changes

- 57f0810: Refresh the Claude catalogs: `claude-opus-5` replaces the retired `claude-opus-4-8`, and `claude-sonnet-5` is added.

  Opus 4.8 is retired, so offering it meant a picker entry that cannot serve a request. `claude-opus-5` takes its place in both the Anthropic API catalog and the Claude Code subscription catalog, and becomes the Anthropic plugin's recommended `defaultModel`. `claude-sonnet-5` is added alongside `claude-sonnet-4-6` rather than replacing it, because 4.6 is not retired and is still the default. `claude-fable-5` was already listed in both and is unchanged.

  The new row copies the opus line's shape (1M context, 128k output, tools, images, documents, adaptive thinking, hosted web search) rather than being verified against the Models API, because the catalog is still hardcoded (archived backlog P3 #8).

  Removing 4.8 surfaced that the Claude Code catalog is enforced rather than advisory: a test passing a model outside it never reached the CLI at all. Tests that enumerate real catalog models were updated with it. One deliberately keeps `claude-opus-4-8` as its example of an unlisted id, which is now more accurate than before.

## 0.34.0

### Minor Changes

- ae16897: Ship the audit trail to a central collector: `moxxy security audit-export`, plus a built-in OTLP exporter.

  The local trail answered "what happened on this machine". A fleet needs one place to ask, and a chain head the workstation cannot rewrite. Configure `audit.export.endpoint` and run the command from cron; it exits 1 when it could not drain, so a collector unreachable for a week is visible rather than silently logging "sent 0".

  An exporter is a READER of the already-written trail, driven by a checkpoint, not a second write path. That is what makes shipping survivable: a network sink has to decide mid-turn whether to block, drop, or buffer when the collector is down, while an exporter just retries from the checkpoint. The local hash-chained file stays the system of record, and configuring an export does not weaken it.

  The checkpoint advances only after a batch is durably accepted, so a crash or failure re-sends rather than skips, and each record carries its chain hash to deduplicate on. A 200 carrying `partialSuccess.rejectedLogRecords` counts as a failure: checkpointing past records the collector discarded is the invisible gap this exists to prevent.

  Records map to OTLP logs rather than traces, spoken over plain `fetch` with no `@opentelemetry/*` dependency, which would have added megabytes to a CLI whose bundle budget is enforced at build time. `auditExporter` is a new registry kind, so another destination is a plugin; like audit sinks, a discovered exporter never activates on its own.

  Exporting needs no model provider and boots no session, so a machine with an expired API key still exports.

  `moxxy doctor` gains an `audit-export` row so a scheduled export that silently stopped (broken cron, expired token, moved collector) is visible: the local trail keeps being written either way, so nothing else would look wrong. The backlog excludes the diagnostic's own session, since booting one to ask the question writes a record and a check that always warns teaches people to ignore it.

- d9ae119: Add an audit trail: a tamper-evident record of what was done and for whom.

  `audit log` previously appeared in this codebase only in comments. What existed was the event log: the conversation, complete and local, with no retention, no export, no tamper evidence, and full of payloads nobody wants forwarded to a SIEM.

  `AuditSink` is a new swappable block, registered like every other, with a protected hash-chained local floor writing owner-only JSONL under `~/.moxxy/audit/`. Each record commits to its predecessor's hash, so removing or editing one breaks every hash after it. `moxxy security audit-log` verifies the chains and exits 1 on a break, so a scheduled compliance check can gate on it. Chaining is tamper-EVIDENT, not tamper-proof: it catches silent selective deletion, which is the realistic threat.

  Records are bounded and redacted at the projection boundary, so a single line is safe to forward. Prompt text is recorded only when `audit.includePromptText` is set; the SHA-256 always is, so a given prompt stays provable without the trail disclosing it. Tool inputs are redacted alongside a hash of the original.

  Off unless `audit.enabled` is set. A discovered plugin's sink is registered but never auto-activated: a sink's whole purpose is to send recorded actions elsewhere, so silent adoption would be an exfiltration path.

  Also new in `@moxxy/sdk`: `redactSecrets` / `redactSecretText`, which mask by value SHAPE as well as by field name, so a bearer token inside a Bash `command` is caught.

- 6d8fdcd: Support outbound HTTP proxies, so moxxy runs on networks that require one.

  Node's global `fetch` ignores `HTTPS_PROXY`, and every provider call goes through it, so on a proxied corporate network the first request failed with an opaque error and no setting fixed it. A global dispatcher is now installed at startup from `http_proxy` / `https_proxy` / `no_proxy`, with full `NO_PROXY` semantics (`*`, domain suffixes, port qualifiers, IPv6). `undici` is imported only when a proxy is actually configured.

  A new `network` config block can override the environment: `proxy: 'off'` forces direct connections, and a URL pins a proxy the user cannot route around by clearing their shell profile. `network.noProxy` merges with the environment's rules rather than replacing them.

  `moxxy doctor` reports the effective proxy (credentials masked) and warns when a proxy is in use without `NODE_EXTRA_CA_CERTS`, which is the usual cause of `UNABLE_TO_VERIFY_LEAF_SIGNATURE` behind a TLS-terminating proxy.

- 220673e: Authenticate to an internal plugin registry.

  The install-policy work let an operator point at an internal mirror, but gave no way to authenticate to it, so a mirror behind SSO was unreachable. `hostCredentialName()` derives a canonical secret name from a host (`registry.example.internal` becomes `MOXXY_CREDENTIAL_REGISTRY_EXAMPLE_INTERNAL`), and the registry fetch sends it as a bearer token on both the index and its signature.

  The credential is resolved through whatever `SecretProvider` the machine has active, which is why there is no separate credential registry: a host credential is a named secret plus a convention, so the store an organisation already plugged in serves these too.

  Authentication decides only whether the index is reachable. The Ed25519 verification is unchanged and still decides whether the bytes are trusted, so an authenticated mirror serving an unsigned index is refused exactly like an anonymous one.

  `Session.resolveSecret` exposes the same resolver tool handlers get, so host-side callers go through the active provider instead of reaching past it to the local vault.

- b25850c: Harden local state and the plugin install path.

  Plugin installs now run npm with `--ignore-scripts`, so a package's (or a transitive dependency's) install hooks no longer execute with the user's privileges before its declared capabilities are ever read. `moxxy plugins install --allow-scripts` opts one install back in for native modules that compile or fetch a binding; the `install_plugin` model tool deliberately cannot reach that flag.

  `~/.moxxy` is now created `0700`, and session transcripts, their sidecars, and `permissions.json` are written `0600`. Files left world-readable by an earlier version are tightened in place the next time they are used. A boot-time janitor removes atomic-write temp files abandoned by a killed process.

  New in `@moxxy/sdk/server`: `ensurePrivateDir`, `ensurePrivateFile`, `pruneStaleTempFiles`, `PRIVATE_DIR_MODE`, `PRIVATE_FILE_MODE`.

- 63b1df5: Attribute the event log to a `Principal`, so a transcript records who acted.

  Until now events carried `source` (a category: user, model, tool, …) but no subject, which meant a transcript proved a machine did something rather than that a person did. Audit, role-based policy, and cost attribution all need the subject, and retrofitting it later is far more expensive than adding it now.

  `EventBase.actor` is a new optional field stamped on every appended event, and `AppContext.actor` exposes the same identity to lifecycle hooks so a policy or audit hook can answer "who is asking". The CLI attributes sessions to the local OS account (`os` issuer, worth exactly as much as local account separation); a channel that authenticates its users overrides it with `session.setPrincipal`.

  Runner protocol v11: `attach` carries an optional `principal`, so a thin client's work is attributed on the runner's authoritative log. Additive, so older clients keep working and their events stay unattributed. `moxxy doctor` reports the identity in force.

  The field is optional on purpose: the event log is append-only and persisted, so sessions recorded before this replay unattributed and must keep doing so. Treat absent as unattributed, never as an error.

- 3dfc2f3: Make the secret store a swappable block.

  The built-in vault (AES-256-GCM, OS-keychain unlocked) is a good design for one machine and unusable for a fleet: no central issuance, no rotation, no way to revoke a single workstation. Every organisation already runs something that does those three things.

  `SecretProvider` is a new registry-backed block. The vault is registered by the host as the protected floor, so an external store (HashiCorp Vault, AWS Secrets Manager, Azure Key Vault, 1Password) sits above it and resolution falls back to the vault for anything the provider does not hold. That makes adoption incremental: point `plugins.secretProvider.default` at a store and move secrets over one at a time.

  A provider that throws is not treated as a miss. An unreachable store or an expired token surfaces as a failure, because silently falling through to the local vault would mean a machine running on credentials the operator believes they revoked.

  Deliberately one block, not two: a host-scoped credential is a named secret with a naming convention on top, so a separate `CredentialProvider` registry would be a second overlapping abstraction to keep in sync.

  Known limitation: `${vault:KEY}` placeholders in config still resolve against the local vault, because config is loaded before plugins register. Tool-facing `ctx.getSecret(name)` goes through the active provider.

- e52e2ed: Add signed policy bundles and `moxxy policy`.

  Permission rules could already be pushed from the system config, which works on one machine. Across a fleet every rule change became a file change on every host, and a host that missed one looked exactly like a host that got it. A bundle is a signed document published once and subscribed to by `policy.bundles`, carrying a revision that lands in the audit trail, so `moxxy receipt` proves which revision any past run executed under.

  A bundle carries permission rules and nothing else. Not `registryUrl`, not a key, not a proxy, not `security.enabled`, and one carrying any of them is rejected rather than quietly stripped. It arrives over the network, so the worst case for whoever controls that host stays "they can deny things and break the fleet" instead of "they can loosen us".

  Loading fails closed: a configured bundle that cannot be verified stops the session rather than running without the rules the machine is supposed to enforce. The last verified copy is cached and carries a session through an outage, re-verified against the pinned key on every read. A bad signature is never treated as unavailable, or anyone answering for the URL could pin a fleet to an old revision by serving garbage.

  `moxxy policy` shows the rules in force with each rule's origin; `--check` exits 1 when a host is serving off a stale cache. The Ed25519 verifier moved to `@moxxy/sdk` as `verifyEd25519`, since policy has to bind on a machine with no plugins installed and a control you can disable by uninstalling something is not a control.

- e52e2ed: Add `moxxy receipt <turnId>`: a verified account of one run assembled from the audit trail.

  The trail already recorded what happened, but answering "who ran this, what set it off, which rules were in force, and what did it cost" meant reading raw JSONL. A receipt is a projection over those records, so asking for one writes nothing.

  Two records were missing for this to be answerable, and both are now emitted when `audit.enabled` is set: a `policy` record at session start carrying a fingerprint over the settings that decide what the agent may do (counts and effective values only, no secrets or paths), and a `usage` record per provider response carrying token counts. The request and the reply stay in the event log where they belong.

  The enclosing chain is verified before a receipt prints. A broken chain marks the receipt and exits 1, so a receipt from a trail with a deleted record cannot look complete.

- 06e81f8: Add `ToolDef.icon` and `tui.density`.

  **Tool icons.** A surface could only guess a tool's icon from its NAME, via a heuristic that recognised the handful of built-ins it was written against, so every plugin-contributed tool drew the same wrench with no way for its author to say otherwise. Tools now declare `icon`, the session snapshot carries it, and the desktop renders the declared choice with the old heuristic kept as a fallback.

  The vocabulary is closed (`ToolIcon`) rather than a free string: surfaces render wildly differently, and a name no surface owns would fall back everywhere, making the field decorative. A fixed set means each surface maps it exhaustively, and the desktop's map is typed as a total `Record` so adding a member fails to compile instead of silently drawing a wrench. That fired during development, when `copy` was rejected and `clipboard` was added deliberately.

  The desktop reads the map from one `session.info` fetch held in context, because a transcript can hold hundreds of tool rows and a fetching hook per row would mean hundreds of identical IPC calls per screen.

  **Transcript density.** `tui.density: comfortable | compact` sits next to `tui.theme` and `tui.hints`, and is togglable from `/settings`. `compact` drops the blank line between transcript entries, which is what a short split pane needs: on 24 rows, half the screen is otherwise separator. Default is unchanged. All 18 separators across the chat components route through one helper, with a test that fails naming any component that hardcodes one again, since a single stray separator would make compact look half-broken rather than absent.

  Also hardens `useActionCatalog`: `api()` throws synchronously when no transport is configured, which the hook's promise `.catch` could not see. Unguarded that escaped the effect and took down whatever rendered the consumer, so a component that merely enriched its output made a configured transport a hard requirement for rendering. It now degrades to the `loaded: false` state it already models.

## 0.33.0

### Patch Changes

- b241085: Keep text-only Claude turns honest and render clear, settled tool and skill activity in the TUI.

## 0.32.0

### Minor Changes

- 3b0c14a: Add provider-hosted web search capabilities with automatic Codex/Claude execution and an automatically installed, pluggable local browser fallback.

## 0.31.0

### Minor Changes

- 43926ab: Move provider credential resolution and onboarding metadata to provider-owned contracts and manifests. Unbundled configured providers are installed automatically on first use, while diagnostics now share activation credential semantics and verify both audio capture and transcription readiness.

### Patch Changes

- 8bb26b1: Stream Claude subscription turns through the installed Claude CLI instead of constructing the Anthropic API provider directly.

## 0.30.0

### Minor Changes

- c124a15: `moxxy init`: let OAuth providers with a device-code flow (openai-codex) offer a browser vs. no-browser choice during the wizard, so a headless/remote box can sign in by pasting a URL + code instead of relying on a loopback browser that can't open. Providers advertise the capability via `ProviderAuthDescriptor.supportsHeadless`; `ProviderSetupView.loginOAuth` now accepts an optional `{ headless }`.

## 0.29.0

### Minor Changes

- d99087f: New iMessage channel (`moxxy imessage`): drive moxxy from iMessage via a
  localhost BlueBubbles server (macOS only). v1 sends text with the stock
  apple-script method and receives via the BlueBubbles socket.io `new-message`
  feed; 1:1 text chats only. Trust is a vault-stored server URL + password plus a
  JSON handle allow-list, with your own self-chat allowed via a separate owner-handle
  list; unknown senders are dropped silently and the channel's own echoes are
  filtered. Runs on a dedicated isolated runner with `sessionSource: 'imessage'`.
  Subcommands: `setup` (interactive wizard), `status`, `unpair`. Wires
  `'imessage'` into SDK `SESSION_SOURCES`, the plugins-admin install catalog, and
  the desktop channel catalog.
- f360bf6: New `invariant(condition, message)` and `assertDefined(value, message)` assertion helpers exported from `@moxxy/sdk` (alongside `assertNever`). Both narrow types via `asserts` signatures and fail loudly with the stated assumption — the sanctioned replacement for non-null assertions (`x!`) and deep optional chains (`a?.b?.c`), now codified as a guardrail in AGENTS.md.

## 0.28.1

### Patch Changes

- 6c0af71: Tech-debt backlog cleanup pass.

  - CLI: new `moxxy channels rotate-token <name>` verb wrapping the SDK-only `rotateChannelToken` (SECURITY.md's hardening checklist recommended rotation but nothing exposed it).
  - CLI: standalone `moxxy mobile` now stamps `MOXXY_SESSION_SOURCE=mobile` (via a declared `sessionSource` on the channel def) so the empty pre-first-prompt session is no longer mis-stamped `tui` and dropped from the mobile list.
  - SDK: `resolveModelContext` no longer SILENTLY falls back to the first model descriptor on an unrecognized model id — it emits a one-shot `console.warn` (deduped per provider/requested-id/fallback-id) so a wrong context-window calibration is observable.
  - Desktop: compile-time partition of the app-bridge method sets (`RENDERER_DISPATCHED_METHODS` vs the host `BridgeServices` map) so a mis-/un-classified method is now a `tsc` error rather than a runtime-test-only check.
  - Desktop: the keyless `local` provider no longer prompts for a non-existent API key in the Configure sheet.
  - Desktop: stop Vite emitting a ~21 MB orphan ONNX-Runtime wasm into `dist/assets/` on every bundle (the runtime loads ORT from `/ort/`; the emitted copy was dead); the real anonymizer wasm is untouched.
  - Desktop: added a drift guard that fails if the hand-mirrored channel catalog diverges from each plugin's `ChannelDef.config`.

## 0.28.0

### Minor Changes

- 3e4b2b4: Goal mode refactor: deliver the outcome, then get out of the way. Goal runs are now guardrail-free — no iteration cap, no token budget, and a stuck-loop trip steers the model with a nudge instead of killing the run (the only terminals are goal_complete, goal_abandon, an idle stall, user abort, or a genuinely fatal error). Goal mode is also one-shot (`ModeDef.transient`): it arms per objective, hands the session back to the previous mode when the goal concludes, is never persisted as the boot/category default, and channels no longer flip session-wide yolo/auto-approve (the run auto-approves via its own scoped resolver). Also fixes the shared ReAct loop's checkpoint injection budget to be per idle-episode, so long autonomous runs no longer die on their Nth spread-out idle round. SDK additions: `emitRequestsAndNudgeOnStuck`, `stuck.action: 'nudge'` on `runReactLoop`, `StuckLoopDetector.reset()`, `ModeDef.transient`, `ModeContext.previousModeName`.
- e4e2941: Extract the shared ReAct loop core into the SDK (`runReactLoop`) with a turn-end checkpoint gate, and refactor the existing modes onto it.

  - New SDK exports: `runReactLoop`, `TurnCheckpoint`/`CheckpointContext`/`CheckpointResult`, loop hooks (`onIterationStart`, `onProviderSuccess`, `onToolBatchEnd`, `onMaxIterations`), and the retry test seam. A mode can now gate the moment the model claims it is done — run lints, spawn a reviewer subagent and await its verdict — and feed the result back into the same turn (persistent checkpoint-origin `user_prompt`, or a volatile nudge).
  - `mode-default`, `mode-goal`, and the collaborative agent loop now share one hardened copy of the loop plumbing (bounded retry back-off, reactive compaction on overflow, elision, stuck detection, abort handling) instead of three divergent ones. Unified semantics: an un-compactable context overflow is now fatal everywhere (goal mode's rule), the collab agent gained the bounded exponential back-off it lacked, and empty truncated completions warn in every mode.
  - Guardrails: per-turn injection budget, per-checkpoint timeout with fail-open, empty/oversized-feedback guards, checkpoint disarm in subagent sessions (`ModeContext.isSubagent`) as a recursion backstop.
  - `TriggerOrigin` gains `kind: 'checkpoint'`; chat-model treats mid-turn checkpoint prompts as in-turn blocks (not turn boundaries) and the desktop renders them as a compact chip.

## 0.27.0

### Minor Changes

- e791484: New Discord channel (`moxxy discord`): a discord.js gateway bot on a dedicated, isolated runner, built on @moxxy/channel-kit. DM code pairing (bot DMs a one-time code, pasted into the terminal wizard), a paired-principal + per-guild-channel allow-list (vault-persisted, managed via local /allow and /deny), edit-throttled streamed replies (≥1200ms, Discord's ~5 edits/5s limit) with 2000-char splitting, button-based permission/approval prompts, session commands published as Discord slash commands, and voice-message transcription. SDK gains the 'discord' SessionSource; the CLI gains the install-on-first-use hint and session-source stamping for it.
- 49b1d73: Install-time capability consent + third-party requireDeclaration ratchet.
  Installing a plugin now surfaces the package's combined capability surface
  (fs globs, net mode/hosts, env, exec commands, time/memory budgets) in
  human-readable rows shared across every surface. Third-party packages
  (outside the `@moxxy/` scope) require explicit consent to stay enabled:
  the TUI opens a fail-closed post-install picker (ESC = decline = disabled),
  `moxxy plugins install` asks a default-NO confirm on a TTY and headless runs
  need `--yes` (otherwise the package is left installed but disabled), and the
  permission-gated `install_plugin` model tool keeps returning the report
  non-interactively. Undeclared tools are called out loudly — their surface is
  unknown, not empty. New `security.thirdPartyRequireDeclaration: off|warn|enforce`
  ('warn' by default while security is enabled) logs a once-per-tool structured
  warning — or denies with 'enforce' — when a third-party tool has no isolation
  declaration; unattributed tools (e.g. runtime-attached MCP tools) are exempt.
  `moxxy security status` prints the new mode.
- 3b27404: `moxxy onboard` — one guided command from a fresh install to a paired, always-on agent: provider wizard (skipped when configured) → messenger pick from the install catalog → version-pinned install + `moxxy.setup` fields → the channel's own pairing in a new pair-then-return mode (`EXIT_AFTER_PAIR_FLAG` in the SDK, honored by all five pair flows) → a `moxxy serve --all` background unit. Also: channel install hints are now derived from catalog `provides` (telegram/slack/web/http entries gained theirs), Telegram + Slack declare `moxxy.setup` token steps, the `service` catalog's serve unit actually starts channels (`--all`, matching its description), and service units survive Electron-as-node installs (`ELECTRON_RUN_AS_NODE=1` exported into the unit).
- 0b6f40e: Plugin-declared init hooks: plugins can now ship a declarative setup step at
  `package.json#moxxy.setup` (title, required flag, typed fields:
  secret/string/boolean/select). `moxxy init` walks every installed plugin's
  step — secrets go to the VAULT with a `${vault:NAME}` ref written to the
  plugin's `options.<key>` (resolved at boot, never plaintext), other kinds
  persist through the shared schema-validated writer; skipping a
  `required: true` setup leaves the package DISABLED until configured; re-runs
  prefill ("enter to keep"). Installing such a plugin (tool or /plugins picker)
  surfaces `needsSetup` so the user is pointed at the configuration
  immediately. Proof: the HTTP channel declares its bearer token as a required
  secret field.
- 2cff46b: Post-install setup resolves IN the TUI: installing a plugin that declares a
  `moxxy.setup` step now opens a configuration dialog on the spot (masked
  secrets, y/n booleans, select lists) instead of pointing at `moxxy init` —
  values persist through the same shared writer (secrets → vault +
  `${vault:NAME}` option refs). New `/setup [package]` command (re)configures
  any installed plugin and re-enables one left disabled by a skipped required
  setup. New `PluginsAdminView.setupSpec`/`applySetup` seams; the init wizard
  now shares the exact same `applySetupValues` write path.
- 2cef8e1: feat(reflector): swappable `reflector` registry category + `@moxxy/reflector-default` learning loop.

  A new single-active registry category — the learning-loop block that watches a finished turn and _proposes_ memory/skill improvements without ever writing silently. Mirrors the `eventStore` category across all 7 layers (config `plugins.reflector.default`, SDK `ReflectorDef`/`ReflectContext`/`ReflectionProposal` contract + plugin slot, core `ReflectorRegistry`, host registry-kind wiring, session field + `services('reflectors')`, CLI apply/category-swap, catalog), but NULLABLE: core seeds no floor, so reflection is opt-in (like transcriber/synthesizer).

  `@moxxy/reflector-default` (discovery-loaded) ships the default `ReflectorDef` `'default'` AND the driver in one plugin. The driver's `onTurnEnd` runs a cheap gate (≥5 tool results OR ≥1 error OR ≥8 mode iterations) under a one-reflection-per-session budget, then fires the reflection FIRE-AND-FORGET so it never blocks or throws into the turn. The reflector does one cheap side-channel LLM pass over a turn digest and returns 0-2 proposals; those are delivered as a ONE-TIME nudge on the next `onBeforeProviderCall`, phrased so the model MAY call `memory_save` / `synthesize_skill` — which still hit their own permission prompts. No silent writes. Graceful no-provider / provider-error skips; `memory_save` and `synthesize_skill` are declared as optional requirements. User-model injection of proposals is deferred to a follow-up PR.

- 98f545c: Package-level capability aggregation: `moxxy security audit --package <name>` shows one package's tools plus their COMBINED capability surface (widest-wins union via the new `aggregateCapabilitySpecs` in the SDK), `--by-package` prints a declared/total rollup per plugin, and `install_plugin` now reports the just-installed package's capability surface (declared/total + undeclared tool names) next to the registration diff. Tool→plugin attribution comes from the plugin host's loaded records (`PluginHost.ownerOfTool`), which also makes the previously-dormant `security.perPlugin` isolator overrides actually route.
- ee2967d: `/settings` (alias `/config`): a curated in-TUI config panel — reasoning,
  prompt caching, elision, lazy tools, loop guard, plugin security, TUI theme
  and footer hints toggle/cycle in place, persist to the user config through
  the ONE schema-validated comment-preserving writer (new `setConfigValue`,
  which the `config_set` tool now also delegates to), and live-apply via the
  new optional `SessionLike.configAdmin` seam (RemoteSession degrades to
  "applies on restart"). New `tui:` config section (`theme: default|mono`,
  `hints`, `keys` Ctrl-letter overrides for force-send/drop-queued/
  expand-tools) projected onto the TUI's env conventions at launch.
- 67a3387: Signal messenger channel via a signal-cli JSON-RPC sidecar (`@moxxy/plugin-channel-signal`).

  - New installable `@moxxy/plugin-channel-signal`: moxxy joins your Signal
    account as a LINKED DEVICE (like Signal Desktop) through a `signal-cli`
    daemon the plugin fully owns — spawned on `start()` (JSON-RPC over a UNIX
    socket), health-checked (`version` round-trip), and killed on stop with a
    SIGTERM→SIGKILL grace. `isAvailable` gates on the binary with a pure PATH
    scan (no JVM spawn) and returns a `brew install signal-cli` hint instead of
    ever crashing discovery.
  - Pairing is the linked-device flow: `moxxy channels signal pair` runs
    `signal-cli link -n moxxy`, renders the `sgnl://linkdevice…` URI as a
    terminal QR, and stores the account on completion; the desktop Channels
    panel drives the same window via channel-status (`requestUrl` carries the
    QR payload, `connected` flips when linked).
  - Every session-reaching path is gated on a sender allow-list (E.164/uuid,
    vault key `signal_allowed_senders`); the owner's own "Note to Self" is
    allowed by default after linking. Sync echoes of the bot's own sends are
    dropped by sent-timestamp (loop protection), the owner's outbound
    conversations are never reacted to, and every envelope is zod-validated +
    size-capped before touching the session. Voice notes transcribe through the
    session's active Transcriber (20MB cap, install guidance when absent).
  - Replies stream as buffered paragraph-aligned chunk sends plus a typing
    indicator instead of FramePump edits — a Signal edit re-delivers the whole
    body E2E to every device per frame, which burst-rate edits would turn into
    notification spam and rate-limit bait.
  - Runs on its own dedicated, isolated runner (like Slack) — a linked device
    sees all the owner's messages. `SessionSource` gains `'signal'`.

- be28d55: Add a WhatsApp channel via Baileys (`@moxxy/plugin-channel-whatsapp`): QR device-link pairing, a mandatory typed consent gate for the unofficial-API/ban risk, JID allow-list (owner Note-to-Self allowed by default), fromMe-echo loop protection, voice-note transcription, and send-then-edit streaming over a swappable auth-state backend. Runs on its own dedicated isolated runner (`sessionSource: 'whatsapp'`, added to the SDK `SessionSource` union).

### Patch Changes

- 2a35357: refactor(sdk): surface the shared abort-backoff primitives (`sleepWithAbort`, `nextBackoffMs`) directly on the barrel (they were already exported, but buried in the mode-helpers block) and migrate the ad-hoc retry sleeps onto them: the runner's initial-connect retry + SIGTERM grace waits and the desktop supervisor's restart wait / socket poll / kill grace. All schedules and abort semantics preserved — no behavior change.

## 0.26.0

### Minor Changes

- 8c70f3c: Connect a provider without leaving the TUI: picking an unconnected provider
  in `/model` now opens an inline connect dialog that installs the provider if
  needed (pinned npm install), collects + validates an API key (stored in the
  vault, never persisted plaintext), or drives the provider's OAuth sign-in —
  then completes the exact model switch that was picked. Previously the picker
  told you to quit and run `moxxy init` / `moxxy login` and restart.

  New optional `SessionLike.providerSetup` (`ProviderSetupView`) seam; the init
  wizard delegates to the same implementation so wizard and dialog semantics
  cannot drift (a provider without `validateKey` now accepts the key instead of
  pseudo-rejecting it). RemoteSession keeps the old guidance notice.

- 8c70f3c: Install-on-first-use: asking for a capability whose package isn't installed
  now offers to install it at the point of use instead of failing. `/goal` and
  `/collab` without their mode installed open an install-confirm picker and,
  after the install lands, re-run the original command; the `/mode` picker
  lists catalog-provided modes badged "installs on first use"; `set_default`
  naming an uninstalled contribution throws a typed `PLUGIN_NOT_INSTALLED`
  error carrying the providing package (so the model tool gets an actionable
  hint too). Catalog entries gain a `provides` mapping (category + contribution
  name) that powers the lookup.
- ce56ef6: The `/plugins` Installable tab now actually installs: selecting a catalog
  plugin npm-installs it into `~/.moxxy/plugins`, persists the enable,
  hot-reloads the plugin host, and reports which contributions registered —
  instead of printing a CLI command to run elsewhere. New optional
  `PluginsAdminView.install` seam (RemoteSession degrades to the printed
  command).

  On-demand installs are now version-pinned: bare `@moxxy/*` specs resolve at
  the CLI's own version across every install path (`install_plugin` tool,
  `moxxy plugins install`, init's provider/extras steps, the TUI picker), with
  a 404→latest retry for pins an older CLI can't satisfy. The changeset fixed
  group widens to all `@moxxy/plugin-*` + `@moxxy/mode-*` so future releases
  co-version. New `installPluginPackagePinned` / `pinFirstPartySpec` exports.

## 0.25.0

## 0.24.1

## 0.24.0

### Minor Changes

- f71c8bd: Telegram chat pairing now works from the desktop, via a single QR mechanism used everywhere.

  Previously, starting Telegram from the desktop Channels panel errored with "No Telegram chat is paired yet" — the channel refused to start unpaired and the only pairing path was the TTY-only paste-a-code flow. Now, when unpaired, Telegram opens a host-issued pairing window: it mints a one-time code, publishes a `t.me/<bot>?start=<code>` deep link as its connect value, and the panel renders it as a QR. The user scans → taps **START** in Telegram (or sends the 6 digits) and the chat pairs — zero typing — after which the panel shows "✓ Connected".

  This is the **single** pairing mechanism everywhere: `moxxy channels telegram pair` now renders the same QR in the terminal (and waits for the scan) instead of the old bot-DMs-a-code / paste-in-the-terminal flow, which is removed.

  New SDK surface: `Channel.connected` and `ChannelHandle.onConnectChange`, plus a `connected` field on the channel status file, so a dedicated-runner host can swap the QR for "Connected" live.

## 0.23.0

### Minor Changes

- aec6e0e: Declarative per-channel "connect step" in the desktop Channels panel. A channel now declares how its post-start "connect the other side" affordance is presented (`ChannelConnectStep` on `ChannelConfigDescriptor`: `kind: 'qr' | 'url' | 'instructions'`), and the desktop renders it uniformly — no per-channel UI code.

  Telegram is the first consumer: on start it resolves its bot's `@username` (grammy `getMe`) and publishes a `https://t.me/<bot>` link through the existing `requestUrl` status spine, which the panel shows as a **QR + "Open in Telegram"** link. Slack's Request URL folds into the same mechanism (`kind: 'url'`). The QR renderer is shared between the Mobile gateway and the Channels panel.

## 0.22.0

### Minor Changes

- 48542df: Make "runs on a dedicated runner" a property a channel declares, and give
  Telegram the same dedicated-runner treatment as Slack.

  - `ChannelDef` gains optional `dedicatedRunner?: boolean` and
    `sessionSource?: SessionSource`. A channel now declares for itself that it
    should run on its own isolated runner (a distinct runner socket plus a sticky
    session, separate from the runner serving your desktop/TUI). The CLI reads
    this generically — there's no longer a hardcoded `name === 'slack'` check.
    `--dedicated` / `MOXXY_DEDICATED_RUNNER=1` remain runtime opt-ins, and a
    caller that already pinned the socket/session id/source (e.g. a supervisor)
    still wins.
  - `@moxxy/plugin-telegram` now declares `dedicatedRunner: true` +
    `sessionSource: 'telegram'`, so the Telegram bot runs on its own dedicated,
    isolated runner with persistent history (`moxxy-channel-telegram`), matching
    Slack. Telegram long-polls, so this needs no tunnel/webhook.
  - `@moxxy/plugin-channel-slack` now declares its dedicated-runner behavior
    explicitly (previously implicit in the CLI). No behavior change.
  - `SessionSource` gains `'telegram'`. `DeskSession.source` in
    `@moxxy/desktop-ipc-contract` now references the single `SessionSource` source
    of truth in `@moxxy/sdk` instead of a hand-copied union.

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

- 1dc1697: Slack bot channel on a dedicated, isolated runner.

  - New built-in `@moxxy/plugin-channel-slack`: a Slack bot that ingests the Slack
    Events API over the self-hosted proxy relay, verifies each request's HMAC
    signature (Slack `v0` scheme + 5-minute replay window over the raw body), acks
    within Slack's 3-second window and then drives the agent in the background,
    dedupes Slack's at-least-once retries, and streams threaded replies via
    `chat.update`. Permissions use an autonomous allow-list
    (`channels.slack.allowedTools`; `['*']` = every tool, `[]` = read-only) — no
    human in the loop — so the bot can act independently. Configure with
    `moxxy slack setup` / `moxxy channels slack pair|status|unpair`; secrets live
    in the vault (`slack_bot_token`, `slack_signing_secret`).
  - Channels can now run on their OWN dedicated runner — an isolated runner socket
    plus a sticky session, separate from the runner serving your desktop/TUI — so a
    channel acts as an independent agent thread that does work separately from
    yours. `slack` is dedicated by default; any channel can opt in with
    `--dedicated` (or `MOXXY_DEDICATED_RUNNER=1`). No runner-protocol change: one
    dedicated runner is still one Session.
  - `SessionSource` gains `'slack'`, so a Slack runner's session is tagged
    distinctly and stays out of the desktop workspace sidebar.

- 069cd0e: Run & control channels (Slack / Telegram) directly from the TUI and the CLI.

  - **`/channels` TUI panel**: a control panel inside the interactive TUI — list the
    configurable channels with live status (running · pid · uptime, plus the Slack
    Request URL once its tunnel opens), enter each channel's secrets into the vault,
    and Start / Stop it without leaving the chat. A channel started here runs
    **detached on its own dedicated runner**, so it keeps serving after you quit the
    TUI and is discovered/stopped from anywhere.
  - **`moxxy channels start|stop|status`**: headless lifecycle verbs for the same
    detached runners — `start <name>` validates the channel is configured (via its
    own availability gate) then spawns it, `status [name]` lists what's running
    (status-file read; instant, no session boot), `stop <name>` SIGTERMs it.
    `moxxy <channel>` (and `moxxy channels <name>`) still run in the foreground.
  - A channel now **self-describes its config** on its `ChannelDef`
    (`config: { fields: [{ label, vaultKey, secret, … }], hasRequestUrl, runHint }`),
    so any control surface renders the setup form + "configured" check from the
    registry instead of a hardcoded table. Slack and Telegram declare theirs.
  - New `@moxxy/sdk/server` runtime helpers power all of the above, keyed entirely
    off the per-channel status file (process-independent): `spawnDedicatedChannel`,
    `liveChannelStatus`, `listLiveChannelStatuses`, `stopDedicatedChannel`,
    `isPidAlive` — stale files (a crashed runner's dead pid) self-heal on read.
  - Fix: the Telegram channel now honors the `MOXXY_TELEGRAM_TOKEN` env override at
    start (precedence: explicit option → env → vault), matching its own
    `isAvailable` gate and error message + Slack's behavior. Previously a headless
    start with only the env var set passed the availability check but then failed to
    boot ("token not found").

## 0.21.1

## 0.21.0

### Minor Changes

- 074f845: Make the stuck-loop guard more tolerant + configurable. The detector was tripping turns too eagerly — its exact-repeat threshold was 3 (the same tool+input 3× in a window of 8), which legitimately-repeated work (re-reading a file, re-running `git status` across steps) could hit. Raised the defaults to exact=8 / near=10 / window=12, since `maxIterations` (500 in default mode) is the real runaway backstop and the guard only needs to catch a _tight_ same-call loop.

  It's now tunable via `context.loopGuard` in config: `enabled` (set `false` to disable the guard entirely and rely on `maxIterations`), `windowSize`, `repeatThreshold`, `nearWindowSize`, `nearThreshold`. Threaded through the session → ModeContext → every loop strategy (default, goal, collaborative + subagents), and live-reloadable.

- 3a4b604: Add a generic "special mode" mechanism. `ModeDef.special` (a `ModeSpecial` descriptor, optionally `{ invokedBy }`) marks a mode that is entered only via its own invocation — never offered in a mode list and never name-switched from `/mode`. Special modes are filtered uniformly via the new `isSelectableMode` predicate across every surface: `SessionInfo.modes` (mobile/desktop), the TUI `/mode` picker + by-name switch (which now points the user at `/<invokedBy>`), and the `/plugins` swap axis. The collaborative modes (`collaborative`, `collab-architect`, `collab-peer`) opt in — they're a separate system launched by `/collab` (TUI) or the desktop CollaboratePanel, not a pickable mode. Extensible: future special modes set the same flag.

## 0.20.0

### Minor Changes

- 2ccd62e: EventStore registry — make the session event-log storage backend swappable (Pillar 2).

  The JSONL persistence behind a session's event log is now a registry kind (`eventStore`) like any other swappable block, behind a new `EventStoreDef` contract (`open(scope)` for the write path; `restore`/`readPage` for resume + history paging). Core seeds the built-in JSONL store (`~/.moxxy/sessions/<id>.jsonl` + meta sidecar) as the **protected floor** — a thin adapter over the existing `SessionPersistence`, so behaviour is byte-identical.

  A plugin can contribute an alternative store (SQLite, remote, encrypted, in-memory). Because the kind uses throw-on-duplicate `register` (not override) and the floor auto-adopts first, a discovered store is registered but never silently activates — the user opts in by name via `plugins.eventStore.default`. Since the store sees every event (prompts, tool I/O), that explicit opt-in is the trust boundary. The floor can be swapped but never removed, and a boot assertion guarantees a session always has an active store.

  `SessionMeta`/`SessionSource`/`EventPage` moved to `@moxxy/sdk` (the contract's data shapes) and are re-exported from `@moxxy/core` — no importer churn.

- 9bff8a1: Make the stuck-loop guard more tolerant + configurable. The detector was tripping turns too eagerly — its exact-repeat threshold was 3 (the same tool+input 3× in a window of 8), which legitimately-repeated work (re-reading a file, re-running `git status` across steps) could hit. Raised the defaults to exact=8 / near=10 / window=12, since `maxIterations` (500 in default mode) is the real runaway backstop and the guard only needs to catch a _tight_ same-call loop.

  It's now tunable via `context.loopGuard` in config: `enabled` (set `false` to disable the guard entirely and rely on `maxIterations`), `windowSize`, `repeatThreshold`, `nearWindowSize`, `nearThreshold`. Threaded through the session → ModeContext → every loop strategy (default, goal, collaborative + subagents), and live-reloadable.

- bddaa83: Inter-plugin service registry (`AppContext.services`) — plugins publish a named service in `onInit` and consume siblings' services in theirs, requirements-ordered so the provider runs first. This decouples cross-plugin dependencies from the host's `build*({ deps })` constructor wiring, letting a plugin be discovery-loaded (default-exported) instead of hand-built by the orchestrator.

  The vault plugin now publishes its secret store (`services.register('vault', vault)`), and `@moxxy/plugin-oauth` is the first consumer to go discovery-loadable: the default-exported `oauthPlugin` resolves the vault from `ctx.services.require('vault')` in `onInit` (declaring `@moxxy/plugin-vault` as a requirement for ordering), so it no longer needs the `{ vault }` closure. `buildOauthPlugin` is kept for direct injection.

  Since plugin `onInit` already runs with full in-process privileges (the security isolation wraps tool execution, not plugin code), this doesn't widen the effective trust surface.

- 5c1c334: The host now publishes its core registries on the inter-plugin service registry under well-known names (`agents`, `tools`, `providers`, `viewRenderers`, `synthesizers`), and the SDK exposes a minimal `NamedRegistry<T>` view (`get`/`list`/`has`) so a discovery-loaded plugin can resolve one in `onInit` without importing `@moxxy/core`'s concrete registry types.

  Two more closure-injected plugins go discovery-loadable on this seam: `@moxxy/plugin-subagents` (`subagentsPlugin` — resolves the `agents` + `tools` registries for `dispatch_agent`'s kind lookup + parent-tool snapshot) and `@moxxy/plugin-voice-admin` (`voiceAdminPlugin` — resolves the `synthesizers` registry for `list_voices`/`set_voice`). Both read the registries lazily at tool-call time and keep their `build*` factories for direct injection. `builtin-entries` uses the default exports.

- 2ccd62e: Unified `plugins:` manifest + critical floor (Pillar 1).

  Replace the three overlapping config stores (the flat `provider`/`mode`/`compactor`/`workflowExecutor` keys, the package-keyed `plugins:` map, and `~/.moxxy/preferences.json`) with a single category-grouped `plugins:` tree in `~/.moxxy/config.yaml`:

  - **`plugins.packages.<pkg>`** — the install/enable ledger (one entry per npm package).
  - **`plugins.<category>.{default, items}`** — the swap axis, one slot per registry kind, keyed by contribution name (e.g. `plugins.provider.default: anthropic`).

  A **critical floor** makes the platform unbreakable: core default modules can be _swapped_ to another registered implementation but never _disabled_ — a missing/typo'd default reverts to a protected built-in floor, kernel packages refuse to be disabled (`PLUGIN_PROTECTED`), and a boot assertion guarantees every non-nullable slot is filled.

  New swap surfaces: the `set_default`/`list_defaults` model tools, `moxxy plugins set-default`/`defaults`, the TUI `/plugins` **Defaults** tab, and a `PluginsAdminView.categories()`/`setCategoryDefault()` view contract.

  `preferences.json` is retired: the persisted provider/mode/model/disabled-set now live in the same tree, written through `@moxxy/config` (`setCategoryDefault`/`setProviderModel`/`setProviderEnabled`). **Breaking (pre-1.0, no back-compat):** existing `~/.moxxy/config.yaml` files using the old keys must be rewritten; `moxxy init`'s output and `config_init`'s template emit the new shape.

## 0.19.0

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

## 0.18.0

### Minor Changes

- e4fe785: Make scheduled prompts and workflow triggers multi-tenant across concurrent runner processes.

  The desktop runs one `moxxy serve` per workspace, and every runner ran its own scheduler poller / workflow-trigger wiring over the SAME shared stores. A due schedule (and any workflow it fires) therefore ran once **per runner** — N times for N open workspaces — and skill/workflow-mirrored schedules had no notion of which runner should own them.

  Now:

  - Schedules carry an optional `ownerSessionId`. `schedule_create` stamps it with the creating runner's `MOXXY_SESSION_ID`, so a schedule created in a workspace's chat fires only on **that** runner (its result lands where it was asked for), not whichever poller happens to tick first.
  - Owner-less schedules (skill- and workflow-mirrored rows, or a single-process CLI with no session id) fire **exactly once across all runners** via a new cross-process "fire exactly once" lock (`CrossProcessFireLock`, exported from `@moxxy/sdk/server`) keyed on the entry's exact fire instant.
  - Workflow `fileChanged` triggers are likewise guarded by the cross-process lock in the multi-runner case, so one edit runs the workflow once instead of once per watching runner.

  Single-process CLI/TUI behavior is unchanged (no `MOXXY_SESSION_ID` → owner-less, fires as before).

## 0.17.0

### Minor Changes

- 0d6df6e: Add an `echo` workflow step — deterministic output with no agent turn.

  `echo` renders a template (`{{ steps.<id>.output }}`, `{{ vars.* }}`,
  `{{ inputs.* }}`, `{{ now }}`) and uses it verbatim as the step's output, without
  spawning a child agent. Use it for pure formatting/delivery steps (e.g. emit an
  already-written digest) where a `prompt` step would burn a model call and could
  re-interpret or loop on the content. The workflow drafter now prefers `echo` over
  a `prompt` for pass-through/delivery steps.

## 0.16.1

### Patch Changes

- 648c966: Sync desktop/mobile session state, auto-approve, and OpenAI cached-token usage for context meters.

## 0.16.0

### Minor Changes

- b19d401: Self-hosted **proxy** tunnel — a private replacement for ngrok/cloudflared.

  A locally-running agent is exposed at `https://<uuid>.proxy.moxxy.ai` via a
  self-hosted relay it dials outbound. Identity is a per-install Ed25519 keypair
  (no account, no login — the headless CLI works): `uuid = base32(sha256(pubkey))`,
  ownership proven by signing a relay challenge. One agent multiplexes several
  local services under its subdomain via path routing (`/mobile`, `/web`,
  `/webhook`).

  The mobile pairing path is **end-to-end encrypted inside the tunnel**
  (`@moxxy/e2e`): the QR carries the agent's public-key fingerprint (`?fp=`), the
  app pins it and runs a signed-ephemeral-ECDH handshake + XChaCha20-Poly1305
  framing, and the bearer token rides encrypted — so the relay (which terminates
  the outer TLS) sees only ciphertext it can neither read nor forge, and cannot
  impersonate the agent.

  The desktop **Settings → Mobile** "Start mobile" toggle now opens the same E2E
  proxy path: enabling the gateway exposes it at `wss://<uuid>.proxy.moxxy.ai/mobile`
  (QR + pinned fingerprint) so a phone can pair from anywhere, not just the same
  Wi-Fi. If the relay is unreachable it falls back to the LAN URL; `MOXXY_MOBILE_NO_PROXY=1`
  forces LAN-only. (`openMobileProxyTunnel` is exported from
  `@moxxy/plugin-channel-mobile/e2e-proxy`, shared by the CLI channel and the desktop.)

  **Breaking (`@moxxy/sdk`):** `proxy` is now the sole tunnel provider —
  `cloudflared`/`ngrok` and the `spawnCliTunnel` / `isCliTunnelAvailable` helpers
  (plus `SpawnCliTunnelOptions` / `CliTunnelHandle`) were removed. `TunnelOpenOptions`
  gains an optional `label` for path-routed multiplexing. The web preview and the
  webhooks listener now expose themselves through the proxy relay; the
  `webhook_tunnel_start` tool no longer takes a `kind`.

  The relay server itself lives in a separate private repo (not published).

## 0.15.2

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

## 0.15.1

### Patch Changes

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

## 0.15.0

### Minor Changes

- cbf115b: refactor(channel): close the runner/thin-client dispatch typing seam

  Add a single, audited `startChannelWith(channel, { session, ...overrides })`
  helper to `@moxxy/sdk` that owns the one structural erasure at the
  channel-dispatch boundary (`ChannelDef`/`Channel` are intentionally non-generic
  over their start-options type, so `start` takes `unknown`). The helper's
  signature now type-checks that every caller passes a real `ClientSession`, so a
  bare `RemoteSession` (the thin-client proxy) is proven assignable end-to-end
  even though the final hand-off to `start()` stays erased.

  Retarget the four CLI dispatch sites (`serve`, `web-surface`, and both the
  RemoteSession and in-process-Session paths in `start-registered-channel`) to
  call it, removing their inline `as never` casts, and add a compile-time
  conformance lock so a future regression that narrows `RemoteSession` or the
  concrete `Session` below `ClientSession`/`SessionLike` becomes a type error.
  No wire-shape or runner-protocol change.

## 0.14.5

### Patch Changes

- 50a5b38: Quality sweep — single-source the `MOXXY_PCM16_24KHZ_MIME` wire constant (`u35-2`)

  Behavior-preserving (same string `audio/x-moxxy-pcm16-24khz`). The cross-package
  PCM16 MIME protocol tag was independently redeclared as a literal in three
  consumers; they now import the SDK's hoisted source of truth instead:

  - New dependency-free `@moxxy/sdk/transcriber` subpath export (mirrors
    `./tool-display`) so the browser/RN `@moxxy/client-platform-web` package can
    value-import the constant without dragging `node:*` builtins from the main
    barrel. `transcriber.ts` is pure (consts + interfaces, zero imports), so the
    subpath stays browser-safe.
  - `@moxxy/client-platform-web` (`src/pcm16.ts`) re-exports the constant from
    `@moxxy/sdk/transcriber`; gains `@moxxy/sdk` as a dependency.
  - `@moxxy/plugin-stt-whisper` (`src/audio.ts`) imports + re-exports from
    `@moxxy/sdk`, keeping its existing public surface stable.
  - `@moxxy/plugin-cli` (`src/session/use-voice-input.ts`) imports from
    `@moxxy/sdk`, dropping the inline literal.

  No protocol bump; no cycles (`check:deps` clean); SDK keeps zero internal deps.

- 50a5b38: Quality sweep — additive `@moxxy/sdk` surface + context-fold dedup

  Three purely-additive SDK changes (no removals, zero new internal deps):

  - `MOXXY_PCM16_24KHZ_MIME` (u35-2): hoisted the cross-package PCM16/24 kHz wire
    MIME tag — previously redeclared as a bare literal in client-platform-web,
    plugin-stt-whisper, and plugin-cli — onto the SDK's typed transcriber surface
    as the single source of truth, with a lock test pinning the exact bytes.

  - `runManualCompaction` (u80-2): a thin, log-first manual-compaction helper
    (compactor + log + provider/model + window → `{ compacted, tokensSaved,
eventsCompacted }`) so `/compact` can share the SDK's compaction flow instead
    of hand-rolling it. `runCompactionIfNeeded`'s signature/behavior is unchanged.

  - `computeElisionState` memo + threaded elision state (complexity-hotspots-7 /
    u122-2): the pure fold is now memoized on the input snapshot's identity, and
    `runElisionIfNeeded`/`runCompactionIfNeeded` derive one `ElisionState` per
    iteration and thread it into `estimateContextTokens` (and, opt-in, into
    `projectMessages`) — collapsing the ~3x-per-iteration re-fold to one.
    Byte-identical: the golden elision/projection tests still pass, plus a new
    memo-correctness test (same snapshot → cached state; any new array →
    recompute, never stale).

- 50a5b38: Quality sweep — split Node-only `@moxxy/sdk` helpers behind a `./server` subpath (browser/RN boundary)

  Purely structural, behavior-preserving (`t2-sdk-server-subpath`, retires archived backlog #13):

  - New `@moxxy/sdk/server` subpath export. The Node-runtime VALUE helpers that
    statically reach `node:*` builtins — `spawnCliTunnel`/`isCliTunnelAvailable`
    (`node:child_process`), `writeFileAtomic`/`writeFileAtomicSync`/`moxxyHome`/
    `moxxyPath` (`node:fs`/`os`), `readRequestBody`/`bearerTokenMatches`
    (`node:http`/`crypto`), and the channel-auth helpers (`resolveChannelToken`/
    `rotateChannelToken`/`bearerGuard`/`encodeWsBearerProtocol`/
    `tokenFromWsProtocolHeader`/`MOXXY_WS_SUBPROTOCOL`/
    `MOXXY_WS_BEARER_PROTOCOL_PREFIX`) — now live on `@moxxy/sdk/server` and are
    dropped from the main barrel. The corresponding pure TYPE exports
    (`TunnelHandle`, `WriteFileAtomicOptions`, `ChannelTokenOptions`, …) stay on
    the main barrel (erased at build time). The main barrel + `./tool-display`
    subpath are now provably free of Node builtins, so a browser/React-Native
    bundle can value-import from them safely.

  - Every Node-side consumer re-pointed from `@moxxy/sdk` to `@moxxy/sdk/server`
    for those symbols (cli, core, desktop-host, channel/oauth/webhooks/mcp/
    workflows/scheduler/vault/memory plugins, ipc-server-ws, config, testing,
    apps/desktop/electron).

## 0.14.4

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

## 0.14.3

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

## 0.14.2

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

## 0.14.1

### Patch Changes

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

## 0.14.0

### Minor Changes

- e1fb6a6: Move the copy-pasted Markdown + YAML-subset frontmatter mini-parser into
  `@moxxy/sdk` as a single canonical, zero-dependency module
  (`parseFrontmatterFile` / `parseFrontmatter` / `renderFrontmatter`). It was
  duplicated almost line-for-line between `packages/core/src/skills/parse.ts` and
  `packages/plugin-memory/src/parse.ts`, and the two copies had diverged: the
  plugin-memory copy split inline arrays on bare commas and dropped null/float
  typing.

  The shared module keeps the more-correct `core` behavior — depth- and
  quote-aware inline arrays, `null`/`~`, and float parsing — so both packages now
  share one source of truth with identical parse output (same fields, same
  missing/blank-frontmatter handling, same body offset). `core` and
  `plugin-memory` re-export from the SDK under their existing public names
  (`parseSkillFile`/`ParsedSkillFile`, `parseMdFile`/`ParsedFile`); call sites and
  on-disk formats are unchanged. Adds golden tests pinning the prior behavior.

- e1fb6a6: Add a generic `createJsonFileStore` block to `@moxxy/sdk` capturing the repeated
  whole-file JSON id-collection skeleton (in-memory cache + per-instance write
  mutex + read-modify-write `.slice()` copy + crash-atomic `writeFileAtomic`),
  with parsing/validation and corruption policy supplied by the caller's `load`
  hook so each store keeps its exact on-disk format and error handling.

  Migrate the scheduler and webhooks stores onto it (behavior unchanged: same
  `{ version: 1, … }` pretty-printed format, same silent-reset vs.
  preserve-aside/quarantine corruption policy, same 0600 quarantine sidecar). Fix
  the workflows run-store's non-unique `${file}.tmp` write by routing it through
  the shared `writeFileAtomic` (pid+uuid temp → no concurrent-writer collision,
  no orphan temp on failure).

  The vault store (encrypted, passphrase-keyed, 0600) and the provider-admin
  store (name-keyed, versionless, trailing-newline format) are intentionally left
  on their existing — already invariant-compliant — `createMutex` +
  `writeFileAtomic` since they are not id-collections.

## 0.13.0

### Minor Changes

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

## 0.12.0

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

## 0.11.0

### Minor Changes

- aacdf1d: Desktop: live registry refresh + interactive provider management.

  The runner now broadcasts `info.changed` after every completed turn, so registry changes made by tools inside a conversation (provider_add, mcp_add, workflow_create, skill writes, …) reach attached clients; the desktop forwards the push to the renderer (`session.info.changed` → `SESSION_INFO_REFRESH_EVENT`) and the Settings panel re-fetches live — no more app restart to see an agent-added provider.

  Settings → Providers is now interactive: enable/disable any provider (runner protocol v7 `provider.setEnabled`, persisted to `preferences.json#disabledProviders` and honored by boot's activation walk; disabling the ACTIVE provider is refused), and a Configure sheet sets the API key (vault + live readiness re-probe via `provider.refreshReady`) and, for runtime-registered providers, the stored baseURL/default model (`provider.configure` through the new `SessionLike.providerAdmin` view). OAuth providers get a `moxxy login` hint instead of a key form.

## 0.10.0

### Minor Changes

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

## 0.9.0

### Minor Changes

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

### Patch Changes

- 4a8ec5d: Workflows round-2 correctness: gate the unshippable `awaitInput` resume, make the visual builder work on the desktop, and fix loop/validation correctness.

  **`awaitInput` is gated (was a hang-forever dead-end).** The executor can pause + checkpoint an `awaitInput` step, but the resume trigger/channel that delivers the operator's reply never shipped to `main` — `resumeWorkflowRun` had zero production callers. So an agent-drafted "ask me, then act" workflow would pause forever, leak a retained child session for the process lifetime, and orphan a checkpoint file. `awaitInput` is now **rejected at validate/save time** with a clear "requires the resume channel, not available in this build" message, and `draft.ts` no longer teaches it (it steers the author to `inputs` fields instead). Defense-in-depth: the CLI runner treats a `paused` result as non-terminal (no inbox delivery), `Session.close()` clears retained child sessions so they can't leak, and a `WorkflowRunStore.sweepStale()` sweeper (7-day TTL, run on workflows boot) reaps orphaned `~/.moxxy/workflow-runs/active/` checkpoints. The executor pause/resume path is kept intact so re-enabling is a matter of landing a resume trigger and removing the schema gate.

  **Visual builder works on the desktop now.** The desktop drives a `RemoteSession`, whose workflows view only forwarded `list`/`setEnabled`/`run` — so the builder's `validateDraft`/`save`/`getRun` were `undefined` and threw "not supported on this session". Added a `workflow.validateDraft|save|getRun` runner-RPC family (**protocol bumped to v4**) with RemoteSession client methods + server handlers, so the desktop builder validates/saves/loads against the runner.

  **Loop + validation correctness.** A condition/switch step used as a loop body is rejected (its branch routing was silently ignored). A non-loop-body step that `needs` a loop-body step is rejected (it would stall — body steps are excluded from the main DAG). A loop-body step's own `when` guard and any `needs` other than its loop step / a sibling body step are rejected (body steps run unconditionally each iteration). Logic-step `vars` now drop `__proto__`/`constructor`/`prototype` keys (prototype-pollution guard). Paused-run checkpoints persist + restore `vars` set before the pause. Renaming a workflow via the builder removes the old file/entry instead of leaving an orphaned duplicate (`save(workflow, previousName)`, threaded through the view → IPC → runner RPC → builder hook).

- 6afc4c0: Workflows engine (phase 1 of 2): port the logic-step + agentic-authoring engine onto current main, and add a bounded while-loop node.

  **Engine features ported.** `@moxxy/plugin-workflows` now supports logic steps — `bridge` (extract/transform upstream output into `vars`), `condition` (if/else gate routed by an LLM `{"branch":"then"|"else"}`), and `switch` (multi-way gate routed by case id) — plus a `format: json|plain` field, branch fields (`then`/`else`/`cases`/`default`), a persisted-only `ui.layout` schema (node x/y + viewport, no editor here), agentic YAML authoring (`draft.ts` `buildSystemPrompt`/`draftWorkflow` + the `workflow_create` tool teaching the full schema), LLM branch-predicate parsing (`logic-response.ts`), and `awaitInput` pause/resume for prompt/skill steps (`run-store.ts` checkpoints under `~/.moxxy/workflow-runs/active/` + executor `resumeWorkflowRun`). The DAG executor (`executor/dag.ts`) gains `runLogicStep`, `mergeVars`, `applyBranchSkips`, and an `ExecutorContext`, merged surgically onto main's baseline — main's `MAX_NESTING_DEPTH` guard and behavior are preserved, as is the CLI's separate inter-workflow `afterWorkflow` cycle guard (`MAX_AFTER_WORKFLOW_CHAIN`, Tarjan SCC). The SDK gains the matching types (`WorkflowLoopAction`, `WorkflowLogicStepFormat`, `WorkflowRunStatus`, `WorkflowUi*`, `awaitInput`, `retainSession`, `SubagentContinueArgs`); core's subagent runtime gains retained-session `continue()`/`release()` (new `run-child.ts` + `registry.ts`) backing the pause/resume flow.

  **New `loop` node.** A `loop: { body: string[], condition: string, maxIterations: 1..50 (default 10) }` action repeats its body steps in order each iteration (resetting their state per pass, honoring `onError`), then evaluates `condition` via the same LLM predicate as a `condition` step. `condition` is the loop's EXIT/GOAL condition — the body repeats UNTIL it is met: `then` = condition met → STOP (continue to the next step), `else` = not yet met → run another iteration. A body step error BREAKS the loop to the next step (the loop returns ok with a "broke on error" note rather than failing the whole workflow), unless that body step sets `onError: continue` (which swallows the error and keeps iterating). It is unmistakably safe: it terminates when the exit condition is met, when a body error breaks it, OR at `maxIterations` (finishing with a clear note, never hanging), and composes with `MAX_NESTING_DEPTH` (a body that calls nested workflows still bottoms out at the depth cap). The iteration cap and the depth cap are independent guards; neither can be defeated by the other. Schema rejects loops combined with `then`/`else`/`cases`/`default`, empty bodies, out-of-range `maxIterations`, unresolvable body ids, and `awaitInput` on a loop.

  **IPC for the upcoming visual builder (phase 2).** Additive, capability-detectable commands `workflows.validateDraft` (parse YAML → errors), `workflows.save` (persist a workflow), and `workflows.getRun` (fetch canonical YAML): zod-validated contract + a desktop-host pass-through handler + new optional `WorkflowsView` methods, with the mobile `MobileSessionHost` extended to parity. The visual builder GUI itself is phase 2 (follow-up).

## 0.8.1

### Patch Changes

- cf2f651: Audit wave: documentation drift + dead-code cleanup.

  - Removed dead exports: `@moxxy/core`'s unused `selectPendingToolCalls` / `selectCurrentTurn`
    event selectors and `@moxxy/sdk`'s unused voice helpers (`checkTranscriberReady`,
    `resolveTranscriber`, `pickFirstAvailableTranscriber`) — zero importers across the repo.
  - `@moxxy/plugin-telegram` no longer declares `zod` as a dependency (it never imported it).
  - CLI `--help` ENV section now lists the user-facing `MOXXY_*` variables and points at the
    new full table in the README.
  - Docs-only (no release impact): AGENTS.md/README.md architecture lists reconciled against
    the actual package set (mode-default replaces the deleted mode-tool-use; PR #120 client
    layer + channel-web/view/mobile + apps/mobile added), the published `@moxxy/sdk` README
    examples rewritten against the real API, apps/docs corrections (tools-builtin reality,
    testing API, four providers, full package index), and the dead `lint` task removed from
    turbo.json.

- cf2f651: Performance pack from the 2026-06-09 audit (A39–A42 + A42b): the TUI context meter caches its token estimate per log and folds in only new events instead of re-walking the entire event log (incl. JSON.stringify of every tool result) on every ~30Hz render; the desktop NDJSON chat log keeps a size/mtime-guarded line-offset index so scroll-up pages seek-read only their own byte range instead of re-reading and re-parsing the whole file per page; MemoryStore maintains its MEMORY.md index incrementally (no more O(N) re-read of every memory file per write) and gains a warn-only `maxMemories` soft cap (default 500 — no eviction, memories are user knowledge); goal mode declares its idle nudge as a volatile tail message and the stable-prefix cache strategy places its rolling tail breakpoint before volatile messages, so idle goal iterations re-read the cached prefix instead of paying a guaranteed-wasted cache write; and compactor-summarize now produces a real summary via the session's own provider/model (new optional `provider`/`model` on `CompactContext`), falls back to an honest, clearly-labeled head+tail digest when no provider is reachable, and reports `tokensSaved` from real character deltas instead of the fabricated `slice.length * 30`.
- cf2f651: Provider-parity fixes from the 2026-06-09 audit (A36–A38):

  - **Codex (A36):** `req.maxTokens` now reaches the Responses API as `max_output_tokens`; `req.temperature` is documented-unsupported on the Codex backend (gpt-5 reasoning models reject sampling params) and dropped with a one-shot MOXXY_DEBUG note instead of silently; `reasoningEffort` is a live `CodexProviderConfig` option (was pinned to 'medium') and the CLI's codex credential resolver now passes `provider.config` through to the client instead of discarding it.
  - **Runtime openai-compat providers (A37):** registered vendors now report their own name + model catalog on the live client (usage stats / errors / context-window lookups no longer misattributed to 'openai'); vault/env key naming is unified behind `providerApiKeyName`/`storedProviderApiKeyName` in plugin-provider-admin — the CLI honors a stored `envVar` override and maps hyphens to underscores, matching the desktop; `provider_add` model descriptors can declare `supportsDocuments` so attachments stop degrading.
  - **`req.system` contract (A38):** hook-injected system text (e.g. plugin-memory's consolidation nudge) now actually reaches every provider — delivered in addition to system-role messages (anthropic: extra system block after the cache breakpoint; openai: inserted system message; codex: appended to `instructions`). The loop helpers no longer prefill `req.system` with the system prompt, which also removes a duplicated base prompt in codex `instructions`.

- cf2f651: Security: four audit leftovers (A43–A46). MCP server credentials now support `${vault:NAME}` placeholders in env/header values, resolved only at connect time (the persisted mcp.json and the model-visible tool args keep the placeholder; `mcp_add_server`/`mcp_test_server` instruct vault-first). Agent-view URLs are scheme-allow-listed (`https`/`http`/`mailto`/`tel` + relative; `data:image/*` for img src only) at BOTH walls: a canonical `isSafeViewUrl` in the sdk enforced by `parseView` and `validateDoc`, and a render-time re-check in the web frontend that neutralizes `javascript:`/`data:text` hrefs and srcs. `web_fetch` closes its DNS-rebinding TOCTOU by pinning every hop's connection to the SSRF-guard-vetted addresses via an undici dispatcher with a fixed lookup (SNI/cert validation intact). Telegram inline-keyboard callbacks now enforce the same pairing authorization gate as text/voice messages.

## 0.8.0

### Minor Changes

- 2e4bc37: Goal-mode auto-approve now respects user permission policy (audit A3). `PermissionResolver` gains an optional prompt-free `policyCheck(call, ctx)` (implemented by core's policy wrapper) that returns the engine/tool-rule decision without ever falling through to an interactive prompt. Goal mode consults it before auto-allowing, so `~/.moxxy/permissions.json` deny rules now deny in unattended runs — previously the auto-approve resolver replaced the whole policy chain, silently ignoring them.

### Patch Changes

- 0326fb0: Event-log and session-persistence hardening (audit wave 5):

  - `EventLog.ingest` no longer leaks async listener rejections as unhandled rejections — they are swallowed under the same non-fatal policy as `append()`.
  - Session event-log write failures are no longer silent: one structured warning per failure streak (path + error), a `SessionPersistence.degraded` flag, and a recovery log once writes succeed again.
  - `restoreEvents` re-sequences restored events to contiguous seq 0..n-1 around corrupt JSONL lines (warning with skip/re-sequence counts) and atomically repairs the on-disk file, so a single corrupt middle line no longer truncates attached-client replay or causes seq collisions on new appends.
  - `projectMessages` skips empty/whitespace-only assistant text blocks (keeping tool_use blocks), so tool-only turns — including historical wedged logs — no longer produce empty text blocks that providers reject.

- f3c798f: `/new` now truly resets the session everywhere (audit A10). New `session.reset` runner RPC (protocol v3) + optional `SessionLike.reset()` capability: the runner aborts in-flight turns and clears its authoritative event log; the log's new `EventLog.onClear` listeners broadcast a `session.reset` notification so every attached mirror clears in lockstep (re-arming seq-0 ingest instead of silently rejecting all further events) and truncate the persisted session JSONL so wiped history can't resurrect on `--resume` — fixing the same resurrection bug for local `/new`. The TUI and Telegram `/new` paths call `reset()` (falling back to `log.clear()` when the capability is absent) and report an error instead of claiming "history cleared" when the reset RPC fails.
- 0326fb0: Harden the desktop/mobile WebSocket bridge (2026-06-09 audit, wave 5):

  - Reject browser-Origin upgrades unless allow-listed (`allowedOrigins`, default deny; native clients are unaffected).
  - Move the pairing token out of the URL: `Authorization: Bearer` or a `Sec-WebSocket-Protocol` bearer entry are the supported presentations; the legacy `?t=` query is opt-in (`allowQueryToken`, kept on only for the mobile channel's already-paired apps). The QR still carries the token, but the app strips it before connecting.
  - Token rotation end to end: `rotateChannelToken` (sdk, persisted with `createdAt` + 90-day staleness warning), `rotateAuthToken` on the live server (drops existing connections), `rotateWsBridgeToken` (desktop) and `MobileChannel.rotateToken`.
  - Backpressure + lifecycle: connection cap (default 8), slow-reader eviction (backlog above 4 MB past a 10s grace terminates the socket), and `close()` now terminates clients so desktop quit doesn't burn its shutdown timeout.
  - `WsRpcClient` no longer replays abandoned requests after reconnect (outbox cleared, queued requests rejected on disconnect) and stops reconnecting after a capped exponential backoff, surfacing a terminal `disconnected` status.
  - Hygiene: empty `MOXXY_WS_PORT` no longer binds an ephemeral port, the server reports the actually-bound port, and the desktop bridge reuses the shared sdk token persistence (userData location kept).

## 0.7.0

### Minor Changes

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

## 0.6.0

### Minor Changes

- eac83e5: Hoist the duplicated tool-batch loop scaffolding out of `mode-default` and `mode-goal`
  into shared SDK helpers, so the load-bearing stuck-loop orphan-result fix lives in one
  place instead of being hand-mirrored across modes. `@moxxy/sdk` now exports
  `executeToolUses` (run a tool batch, synthesizing failed results + an abort on
  mid-batch cancel) and `emitRequestsAndDetectStuck` (emit `tool_call_requested`s, run the
  stuck detector, and on a trip synthesize a paired `tool_result` for every emitted call
  before the fatal error), parameterized by a `StuckLoopReport` for each mode's wording and
  goal mode's extra `goal_stuck` event. Pure refactor — no behavior change.

## 0.5.1

### Patch Changes

- b928391: Fix auto-compaction and auto-elision silently disabling on unrecognised model
  ids — the agent could grow its context unbounded and lose earlier context.

  `runCompactionIfNeeded` and `runElisionIfNeeded` resolved the model's context
  window via an exact `provider.models.find(m => m.id === ctx.model)` and bailed
  to a permanent no-op when it missed. But `config.model` is a free-form string
  and providers serve ids that aren't in their fixed descriptor list (a newer
  release like `claude-opus-4-8`, a dated id, or a runtime provider-admin model),
  so any such id turned BOTH context-management features off for the whole
  session. A shared `resolveModelContext` now falls back to the provider's first
  descriptor — exactly what the TUI context meter already did — so compaction and
  elision stay active on unlisted ids. The reactive overflow recovery
  (`runCompactionIfNeeded(ctx, { force: true })`) also now runs even when no
  window can be resolved at all, so an over-context turn compacts-and-retries
  instead of dying.

## 0.5.0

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

- e64aa0e: Fix "Mode not registered: tool-use" after the mode rename. A mode name persisted
  anywhere (config `mode:`, `~/.moxxy/preferences.json`, a desktop workspace's
  stored mode, a runner `setMode` RPC, a mid-turn mode hand-off) is now funneled
  through a legacy-name map in `ModeRegistry.setActive`: it tries the literal name
  first and falls back to the current name (`tool-use`→`default`,
  `deep-research`→`research`; the removed `plan-execute`/`bmad`/`developer` →
  `default`). A validly-registered name is never overridden, and a genuinely
  unknown mode still throws. Exposes `migrateModeName(name)` from `@moxxy/sdk`.

## 0.4.0

### Minor Changes

- b014c3a: Slim the loop modes to three and turn plugin management into a first-class,
  plug/unplug system.

  Modes: the registry now ships only `default` (the Claude Code-style ReAct loop,
  package renamed `@moxxy/mode-tool-use` → `@moxxy/mode-default`, export
  `toolUseModePlugin` → `defaultModePlugin`), `goal` (autonomous auto-approve
  loop), and `research` (mode-name renamed from `deep-research`). The `bmad`,
  `developer`, and `plan-execute` modes are removed. Persisted preferences with
  the old mode names (`tool-use`, `deep-research`) are migrated on read, so
  existing sessions keep working.

  Plugins: the standalone "marketplace" is gone — install/remove/enable/disable
  and the installable-plugin catalog now live in `@moxxy/plugin-plugins-admin`.
  The `moxxy plugins` CLI gains `search`, `install`, `remove`, `enable`,
  `disable`, and `open` subcommands (alongside `list`/`reload`/`new`), and the TUI
  gains a `/plugins` picker (tabbed by plugin kind) to plug/unplug plugins live.
  The model can manage plugins on request via new `search_plugins` (npm registry +
  catalog discovery), `enable_plugin`, and `disable_plugin` tools, plus the
  existing `install_plugin` / `uninstall_plugin` — so "find me a plugin for X and
  install it" / "disable plugin X" work in natural language. Disabling a plugin now
  persists to `~/.moxxy/config.yaml` AND is honored by `pluginHost.reload()`, so a
  disabled plugin is never silently resurrected.

  SDK: `PluginHostHandle.list()` entries carry an optional `kinds` array; new
  `PluginsAdminView` / `InstallablePluginView` / `LoadedPluginView` session
  capabilities back the `/plugins` picker; `SessionOptions` gains an
  `isPluginDisabled` predicate.

## 0.3.0

### Minor Changes

- d362a6b: Support sending documents (PDFs, Office/text) to the model. Adds a `document`
  `ContentBlock`, a `supportsDocuments` flag on `ModelDescriptor`, and a
  `'document'` `UserPromptAttachment` kind; `projectMessages` routes document
  attachments to the native block. The Anthropic, OpenAI, and Codex providers
  translate documents to their native shapes (Anthropic `document`, OpenAI
  `file`, Responses `input_file`), so attached files now reach the model for
  analysis instead of being dropped.

## 0.2.0

### Minor Changes

- 0afd61d: Make an active mode visually obvious while it's running.

  Modes can now advertise a presentation `badge` (`ModeDef.badge`), surfaced on
  `SessionInfo.activeModeBadge` so every channel sees it over the wire. Goal mode
  declares one, so activating it now shows a persistent indicator the user can't
  miss — even mid-loop, when the usual mode footer is replaced by the "Thinking"
  marker:

  - **TUI** — a reverse-video `GOAL` pill stays pinned to the status line for the
    whole run, alongside the busy spinner.
  - **Desktop** — a persistent accent banner above the composer plus an accented
    Mode chip, both lit/cleared the moment the mode switches.

## 0.1.3

### Patch Changes

- 93d9a2d: Publish with `pnpm publish` instead of `npm publish` so pnpm's `workspace:*` and `catalog:` protocols are rewritten to concrete version ranges in the published `package.json`.

  The previous `npm publish` shipped those protocols verbatim, so `npx @moxxy/cli init` failed on a clean machine with:

  ```
  npm error code EUNSUPPORTEDPROTOCOL
  npm error Unsupported URL Type "workspace:": workspace:*
  ```

  Both `@moxxy/cli` (`dependencies."@moxxy/sdk": "workspace:*"`, `zod: "catalog:"`) and `@moxxy/sdk` (`peerDependencies.zod: "catalog:"`) were affected, so both are republished.

## 0.1.0

### Minor Changes

- c4352f9: First published release of the `moxxy` CLI and SDK (off the `0.0.0` placeholder).
