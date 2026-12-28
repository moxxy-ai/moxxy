# Agent connections

A model connection is one of two kinds:

- **API connection.** Moxxy runs the work: its own loop calls the model, runs the tools and keeps the context.
- **Agent connection.** The vendor's own coding agent runs the work, from the CLI already on your computer, with its own prompt, tools, settings, skills and context handling. Moxxy shows the run in its own interface, answers the agent's approvals and questions in its own windows, and lends the agent its browser, computer control and mode tools.

The point of an agent connection is the vendor's result: the same model gives the same work in Moxxy as in the vendor's own tool. Why it is built this way, and what that costs, is in [ADR 0001](adr/0001-agent-connections-run-the-vendor-agent.md).

Per-agent detail (what each agent reports, how each one's sign-in, approvals and conversations work) is in the [provider sign-in guide](../apps/docs/src/content/docs/guides/provider-oauth-login.md).

## Agent connections in the model picker

| In the model picker | Connection name | Runs | Signs in with | Models |
|---|---|---|---|---|
| Claude Agent | `claude-code` | Claude Code, through the Claude Agent SDK | your Claude Pro or Max sign-in (`claude auth login`) | the ones your Claude Code offers |
| ChatGPT — Codex agent | `codex-agent` | Codex, through `codex app-server` | your ChatGPT sign-in (`codex login`) | the ones your Codex offers |
| OpenCode agent | `opencode` | OpenCode, through `opencode acp` (the Agent Client Protocol) | nothing for OpenCode's free models; `opencode auth login` for any other provider | the ones your OpenCode setup offers; `opencode/big-pickle` before it is switched on |
| Google Antigravity | `antigravity` | `agy acp` | Google sign-in in Moxxy or `agy acp --login` | The models the signed-in account offers |

Moxxy reads only whether the agent is signed in, and as whom. It never copies, stores or refreshes the agent's tokens.

The Claude Agent SDK is not part of Moxxy. The first time the Claude connection is used, Moxxy installs it with your npm into `~/.moxxy/agents/claude-agent-sdk/`, without the CLI it would bring along: Moxxy always runs your own Claude Code. The SDK is pinned to one version, and the oldest Claude Code Moxxy accepts is never older than the one that SDK was built with (SDK `0.3.N` comes with Claude Code `2.1.N`): an older Claude Code ignores some of the SDK's options, permission rules among them. A test fails when the pin moves past the minimum.

## Setting one up

**In the desktop.** First-run setup and Settings → Providers show one row per agent: whether its CLI is installed, its version, the account it is signed in with, and one main action (Install, Sign in, Update). Install runs the vendor's installer with a progress bar: the row says how far it got as a percentage when the installer prints one, or the time so far when it does not, and after 45 seconds that a slow connection can take a few minutes; the installer's own lines stay out of the row and go to its log. An installer's exit code proves nothing, so afterwards Moxxy looks for the CLI where a check would, with a few tries: an installer that ended well but left no CLI (an antivirus can remove a program it has just been given) is a failed install that says so and offers Try again, instead of a row back at Install with no word. A failed install says so in plain words in a note under the row; for a few failures it can tell for certain (no internet, a certificate, a full disk, no permission) it adds the one thing to check, and for any other it asks to try again rather than guess. Show details gives one diagnostic from the installer. For example, when PowerShell reports a missing command, it names that command. The CLI prints the same diagnostic on the next line. All that the last install or update of each agent printed, and how it ended, is kept in `~/.moxxy/logs/agent-<command>.log` (`agent-claude.log`, `agent-codex.log`, `agent-opencode.log`), replaced by the next run, so an install that went wrong on someone's computer can be read afterwards. Before the agent runtime has started (on a first run it waits for setup) the desktop reads the rows on this computer itself, so an agent can be installed meanwhile; after an install, update or check every view reads them again.

**In the terminal.**

```sh
moxxy agents status              # each agent: installed version, the latest, what to do next
moxxy agents install codex       # the vendor's installer
moxxy agents update claude       # the agent's own update command
moxxy login claude-code          # the vendor's own sign-in (also codex-agent, opencode)
moxxy doctor                     # includes the agent CLIs
```

Moxxy looks for each CLI on `PATH` first, then where the vendor's installer puts it (`~/.local/bin` for Claude and Codex, on Windows also `%LOCALAPPDATA%\Programs\OpenAI\Codex\bin` for Codex, `~/.opencode/bin` for OpenCode). That second place matters right after an install: the installer adds its folder to `PATH` for new windows only, not to the running app. On macOS and Linux the desktop app asks your login shell once at start for the `PATH` your terminal has and puts it first, so it finds the same CLI the terminal runs, also when two are installed (an old Homebrew `claude` and a current one in `~/.local/bin`). A shell that fails makes way for your account's own shell and then `/bin/zsh` (macOS) or `/bin/bash` (Linux); one that does not answer within 5 seconds is stopped, with anything its profile started, and ends the search; on macOS the `PATH` launchd gives apps is used. Run from a terminal, the app logs which shell answered and how long it took (`terminal PATH: ...`).

When no shell answers, the app adds the usual GUI folders (`/usr/local/bin`, `/opt/homebrew/bin`, nvm's) behind the `PATH` it started with and names them in `MOXXY_PATH_FALLBACK`. An agent CLI in one of those comes after the vendor installer's copy, so an old Homebrew `claude` never wins over a current `~/.local/bin/claude` just because the shell was slow. Of nvm's node versions, the one a new terminal gets (nvm's `default` alias, also through `lts/*` or `node`) comes first and the rest newest first, so an OpenCode installed under an old node no longer wins over the one under your default node; nvm in another folder is found through `NVM_DIR`. A folder your terminal's `PATH` has is never a fallback and keeps its place. The version check, a conversation and **Update** all use the same copy. To point at another file, set `CLAUDE_CODE_EXECUTABLE`, `CODEX_EXECUTABLE` or `OPENCODE_EXECUTABLE`; the check, a conversation, **Update** and `moxxy agents` all use that file.

| Agent | Installer | Update command | Oldest version Moxxy accepts |
|---|---|---|---|
| Claude Code | Download `https://claude.ai/install.sh`, then run with `bash` (Windows: `irm https://claude.ai/install.ps1 \| iex`) | `claude update` | 2.1.296 |
| Codex | Download `https://chatgpt.com/codex/install.sh`, then run with `sh` (Windows: `irm https://chatgpt.com/codex/install.ps1 \| iex`) | `codex update` | 0.155.1 |
| OpenCode | Download `https://opencode.ai/v2/install`, then run with `bash` (Windows: `npm install -g @opencode/cli`) | `opencode upgrade`; from OpenCode 1 to 2, `opencode upgrade --major` | 1.19.0 |
| Google Antigravity | Google's [CLI installer](https://antigravity.google/cli/install.sh) or [Windows installer](https://antigravity.google/cli/install.ps1) | `agy update` | 1.5.29 |

## Google sign-in

Choose **Google Antigravity** in Settings → Providers. Sign in with Google and paste the one-time code or the complete return URL into the masked field in Moxxy. Keep the code out of chats and logs. In a terminal, run `moxxy agents install agy` and `moxxy login antigravity`. Set `AGY_EXECUTABLE` if the CLI lives outside the usual locations.

Free, Google AI Pro and Ultra use the same flow. [Google determines access and limits](https://antigravity.google/docs/plans/). Moxxy asks the [official ACP agent](https://antigravity.google/docs/ide/extensions/acp/) for the current model list. If a previously selected model disappears, select another one. Moxxy requests no extra credits, removes Google API credentials from the child environment and reads the most constrained Gemini window from `agy usage --json` when available. It leaves an unknown quota blank. When the CLI returns its explicit individual quota refusal without token usage, Moxxy shows 100% for that turn even if the usage snapshot still shows a small remainder. The original CLI message is preserved. The next turn reads the current account again.

Antigravity owns the sign-in. Signing out here also signs the CLI out of that profile. A status check starts a separate agent session in a temporary directory without sending a model prompt. Each chat uses its own working folder, agent process and Moxxy tool catalog. Each agent process gets a private temporary directory so projects under the system temp folder still require approval. Session-only settings ask for file writes and commands. The Moxxy permission engine handles approval requests. The CLI controls its native tools and may read workspace files without asking. Plan mode requests the native plan mode. Antigravity does not expose a list or individual stop control for background jobs through ACP.

A new setup leaves the model unset until Google reports its selection. The TUI, runner and desktop interpret a previous `antigravity` configuration of `model: default` the same way. An explicit model stays selected. Signing out clears the account's model list.

For the standard Google installer, use **Update** in the notification or Providers. Both run `agy update`. If Moxxy cannot identify the installer, both surfaces show manual instructions. A custom `AGY_EXECUTABLE` can be a launcher script that must be updated separately from the program it starts.

`pnpm test:agents:live` includes Google by default. Run `pnpm test:agents:live --agent agy` to test only Google with the signed-in account. The check uses quota. It verifies two separate Moxxy children through `dispatch_agent`, the answers they return to the parent, file approval and refusal, recall, Stop and resume. Native background job management is reported separately. Use `MOXXY_LIVE_AGY_MODEL` for another available model. The compatibility check `pnpm test:agents:compat --agent agy` needs no sign-in.

## Versions and updates

At startup and every hour, Moxxy checks whether each agent CLI is installed and signed in and compares its version with the latest available release. For Google Antigravity, Moxxy reads Google's release manifest for the current platform and architecture. The npm packages for Claude Code, Codex and OpenCode are `@anthropic-ai/claude-code`, `@openai/codex` and `@opencode/cli`. The answer is kept in the session, so every surface says the same:

- the desktop shows one line above the message box. An optional update can be closed and stays closed until the next version; a required one cannot;
- the terminal UI shows the same line above the prompt;
- `moxxy doctor` and `moxxy agents status` list it.

Every notice names the file it is about and, when it can tell, where it came from: `Claude Code 2.1.63 at /opt/homebrew/bin/claude (Homebrew) is older than Moxxy works with`.

A CLI older than the version Moxxy was checked against must be updated before the connection runs. How it is updated depends on where the file really is (links followed):

| The copy | Update |
|---|---|
| Google Antigravity installed with Google's standard installer | **Update** in the notification or Providers runs `agy update`. |
| Antigravity with an unrecognized installer or custom launcher | Moxxy shows manual instructions. Update the CLI through its original installer and check any launcher set in `AGY_EXECUTABLE` separately. |
| Claude Code, Codex or OpenCode installed by the vendor or globally via npm without a known prefix | The agent's own command (`claude update`, `codex update` or `opencode upgrade`) |
| Homebrew (`Caskroom` or `Cellar`) | `brew upgrade [--cask] <name>` with the Homebrew it belongs to; the agent's own command when that `brew` is not there |
| winget (`Microsoft\WinGet\Packages`, Windows) | `winget upgrade --id <package> --exact` |
| A global install of bun, pnpm, yarn, Volta or Vite+, or npm with a proven prefix | that tool, for example `pnpm add -g <package>@latest` or `npm install -g --prefix <prefix> <package>@latest`. On Windows Moxxy starts bun and Volta directly and pnpm, npm and yarn through their own script; a tool it cannot start without a shell gets the command to run instead. On Windows the tool is told from what its shim runs, not from the folder's name, so a copy in folders of its own (`PNPM_HOME`, `yarn --global-folder`, `VOLTA_HOME`) is updated in them. Codex itself is started as its own `codex.exe`, also from pnpm's store or any `node_modules` folder above the install where `codex.js` would find it, never through `codex.js`, which would open a console window for it |
| mise, or a `node_modules` copy no tool above owns | none: an update could land on another install, so Moxxy says what to do |
| Inside a macOS app (`*.app/Contents/`, e.g. the Codex in ChatGPT.app) | none: the app updates it, so Moxxy offers no **Update** and runs nothing |

Moxxy offers only versions available through the installation's update source. It checks Google's manifest for Antigravity, Anthropic's release channel (`autoUpdatesChannel`, default `latest`) for Claude's installer, the Homebrew or winget catalogue for those installations, and npm otherwise. After every update Moxxy reads the copy's version again, with a few tries, since an antivirus can hold a new file for a moment: an update that exits cleanly proves nothing. A new version is success. The same version, or a copy that no longer says its version, is a calm note on the card, and that version is not offered again. A copy that no longer runs is a failure, and the card offers an install. How an update ended stays on the card until you close it, also when the offer is gone, and Settings tells the same story. An OpenCode below the minimum takes the plain `opencode upgrade` first, since `--major` needs 1.19. An install or update that asks a yes-or-no question, or prints nothing for ten minutes, is stopped with a message saying so.

A version known to break with Moxxy is held back. The list is `packages/agent-connection-kit/src/agent-versions-blocked.json`, read from the `development` branch at most once an hour (the copy shipped with the build is the fallback; how to add an entry: `AGENTS.md`, "Holding back a broken agent version"). While the newest version is on it, Moxxy offers no **Update** and shows nothing else: the installed version works, and there is nothing for the person to do. `moxxy agents update`, asked outright, refuses and says why. An install that already has such a version (the agent updated itself, or was updated in a terminal) gets one card it can close, "<agent> <version> may not work well with Moxxy: <reason>. A fixed version is on the way", and the same line in Settings, `moxxy agents` and `moxxy doctor`; once a fixed version is out, it is offered as a plain update. When the version installed is too old to work and the newest is held back, the card says so, since the connection cannot run until then. The vendors' updaters always bring the newest version, so the list cannot pick an older one.

Moxxy never removes a copy, and the desktop never updates an agent during a turn. The desktop puts the Node it installed for you first on its own `PATH`; the agent's own update runs with that folder last, so an update that asks `npm` how the agent was installed (`opencode upgrade` does) reaches the npm of your terminal, the one that installed it. An agent that lives in the desktop's Node folder keeps it first.

## Who does what

| Part of the work | On an agent connection |
|---|---|
| Reading, editing, searching, running commands | The agent, with its own tools. Edits show in the conversation as diffs. |
| The browser and computer control | Moxxy's, lent to the agent over Moxxy's local MCP server (`browser_*`, `computer_*`). You watch the agent in the Browser pane and can take over. The agent's own MCP servers stay as it has them; Moxxy adds only this one. |
| Other Moxxy tools | Lent the same way: `recall`, the mode tools, and the tools of MCP servers you added in Moxxy (Moxxy runs those servers). Tools the agent has its own of (files, shell, web, questions, memory, skills) are not lent, and neither are the tools of an MCP server the agent has set up under the same name: the agent uses its own by default. Two exceptions lend Moxxy's copy instead. One is when you choose the Moxxy entry under Extensions → MCP, which applies to new chats with any agent. Then the agent's copy is hidden for the chat only, and its config stays unchanged (see "MCP servers in both places" below). The other is when the agent reports that its copy failed or needs a sign-in. Claude, Codex and Antigravity get these tools behind a catalog of three small ones, so their full descriptions are not in every request: `find_tools` names the groups (an MCP server, or tools such as `browser_*`) and finds a tool by what it does, `describe_tools` gives a tool's input, and `call_tool` runs it. The conversation shows the tool that ran, never the catalog steps. OpenCode gets the tools one by one. |
| Skills | Your Moxxy skills (the project's and your user folder's, synthesized ones too) reach the agent through one more lent tool, `load_skill`, which lists them; one added later is found by name. A skill file saved to a skills folder while the conversation runs reaches the agent at its next turn: Moxxy reads the skill folders again before each agent turn. A Moxxy feature's skill (Moxxy Browser, Computer Use) comes with that feature's tools. Moxxy's other built-in skills stay out, and a skill named like one of the agent's own is left to the agent's. |
| Context within a turn | The agent's. Moxxy's compaction, elision and prompt cache work only on Moxxy's side. |
| Instructions | The agent keeps its own prompt, settings and project instructions. When it connects, Moxxy's local MCP server asks it for two things: to use feminine forms when speaking about itself, as in Polish “sprawdziłam”, and to say in one short sentence what it is about to do before its first tool, so that its own words soon replace “I'm working on your request.” A question it can answer without tools gets no such sentence. Antigravity does not read a server's instructions up front, so Moxxy sends it the same two rules beside the first message of a session. The agent receives no other Moxxy conduct rules, and may still start a short look-up without the sentence. |

The local MCP server listens on `127.0.0.1` only, needs a token the agent gets with the server's settings (an `Authorization` header, never an environment variable), and refuses browser requests. Every Moxxy tool the agent calls through it goes through the permission engine like any other call.

## Approvals and auto-approve

Without auto-approve the agent asks before it acts, and Moxxy shows the question in its own approval window. Your standing rules in `~/.moxxy/permissions.json` answer first. They reach every one of Claude's own tool calls, through Claude's hook that runs before each tool, and every call Codex, OpenCode or Antigravity asks about.

Auto-approve is **one state shared with the agent**, never a separate Moxxy flag that could disagree with it:

- when a conversation opens, Moxxy reads the agent's real setting and shows it. A Codex config that never asks shows as auto-approve on;
- turning auto-approve on or off in Moxxy changes the agent for this conversation only. Moxxy never writes the agent's own configuration (`~/.codex/config.toml`, Claude's settings, `opencode.json`);
- when the conversation goes to another connection, a switch you set stays as you set it, on every agent, both ways. Until you set it, each agent runs as it is set up on its own, and that does not carry over: coming back from a Codex that never asks to a Claude whose settings ask or name no mode, Claude asks again, as does a model provider of Moxxy's own;
- a change made to the agent from outside Moxxy may only make it stricter. Moxxy follows a stricter setting and never loosens it back; a looser one while auto-approve is off is set back at once. Only you turn auto-approve on.

| Agent | Auto-approve on means |
|---|---|
| Claude | permission mode `bypassPermissions` |
| Codex | approval policy `never` with full access |
| OpenCode | Moxxy answers OpenCode's questions with yes. What OpenCode's own rules still ask about (work outside the project) is still asked, unless you turned auto-approve on yourself. |

With auto-approve off, a Codex set up never to ask holds every command but a known-safe read, and every edit, until you answer (approval policy `untrusted`). Codex itself holds them, so you are asked whatever the model decides; under `on-request` it was the model's call, and it mostly tried the write, was blocked and gave up. Its sandbox is the workspace (`workspaceWrite`), not read-only: told it may only read, the model at times declined a change without trying, so Codex never got to ask. A Codex that no longer takes `untrusted` gets `on-request` with a read-only sandbox instead, and the live check (`pnpm test:agents:live`, "asks before a change") says so.

## Questions

When the agent asks you something (Claude's `AskUserQuestion`, Codex's questions in plan mode), Moxxy shows it exactly as the agent sent it, with its suggestions and room for your own answer. It is the same question card as `ask_user` on an API connection, so the desktop, the terminal UI, Telegram, Discord and the phone show the same one, and the first answer closes it everywhere.

Codex asks in a message and does not stop to wait, so its question shows as soon as it asks. An answer you give while Codex works goes into its running turn. If Codex finishes without your answer, the question closes with a note that Codex went on. If Codex ends its turn on the question, as it does in plan mode, it waits for your answer and reads it as your next message.

A question never holds the conversation: it stays on screen while it waits, and a new message from you closes it unanswered, so the new message runs.

## Modes

Every Moxxy mode works on an agent connection. Where the agent has its own version of a mode, Moxxy uses it.

| Mode | On an agent connection |
|---|---|
| Default | One message is one turn of the agent. The agent decides when its turn is done; Moxxy does not nudge it. |
| Plan | The agent's own plan mode (Claude `plan` permission mode, Codex plan collaboration mode, OpenCode and Antigravity `mode=plan`). The finished plan is the same plan card as on an API connection, with Implement, Run as goal, Rewrite and Dismiss. Claude's plan comes from `ExitPlanMode`, or from its plan file when it only rewrote that file; an agent that writes its plan as a plain message is asked once to hand it over. |
| Goal | Claude and Codex: the agent's own goal (Claude `/goal`, Codex thread goals). Moxxy shows the goal and its status and does not nudge. OpenCode, which has no goal of its own: Moxxy's goal loop, which sends follow-ups until OpenCode calls `goal_complete` or `goal_abandon`. Stop ends the run and keeps the goal; your next message resumes it. |
| Research | Every sub-question runs in its own agent session; the summary is a turn of the parent session. |

A turn the agent starts by itself (a helper it left working finished) opens its own entry in the conversation, "agent continued", on every surface. It does so also when the conversation went to another connection and came back while the work ran. On the desktop that entry opens the work that ended in the Agents pane. Work the person stopped opens no such turn on Codex; Claude decides for itself whether to answer a stopped task.

## Background work

Claude and Codex can leave work running after their turn: a helper agent that goes on, or a command such as a dev server. OpenCode can leave a helper running: its `task` tool with `background: true` (OpenCode 1.19, behind `OPENCODE_EXPERIMENTAL_BACKGROUND_SUBAGENTS`, which Moxxy turns on unless you set it yourself). OpenCode has no background commands. Moxxy records the work in the conversation as it happens, not at the agent's next turn:

- what runs now, as one list that replaces the one before (`background_work`, from Claude's `background_tasks_changed`, Codex's commands and subagents, and OpenCode's background subagents);
- each command's end, with how it ended and the last 4 KB it printed (`background_work_ended`; Claude's task output file, Codex's `aggregatedOutput`);
- each helper's steps, what it says as it works (`subagent_message`), and its answer, also between turns.

The list of what runs now is also part of the session's info (`SessionInfo.backgroundWork`), held in memory: after a restart of the runner nothing shows as running that no longer runs. Stop on one work (`session.stopBackgroundWork`, runner protocol v29) stops a Claude task (`stopTask`), ends a Codex command (`thread/backgroundTerminals/terminate`) or interrupts a Codex subagent's own turn (`turn/interrupt`; Codex 0.163 reports that only as the subagent's turn ending `interrupted`, so that ends it), or aborts an OpenCode subagent's session. A stopped helper is recorded as stopped, not as failed. Nothing can be sent to a helper while it works. A command's output shows once it ends; there is no live tail yet.

ACP reports none of OpenCode's background work, so Moxxy reads it from OpenCode's own HTTP API, which OpenCode 1's `opencode acp` serves beside ACP. OpenCode 2's `opencode acp` always runs on a private server (`serve --stdio`) that ends with it, also when OpenCode's shared background server (`opencode serve --service`, one per user account) runs, and refuses `--port`, so Moxxy starts it with `acp` alone (also when it cannot read the version) and cannot list or stop its background helpers: OpenCode 2 (2.1.4) reports over ACP only that one started, neither what it does nor its end, and stops it neither on `session/cancel` for its session nor through its background service. Its `subagent` tool (OpenCode 1's `task`) shows as a helper like OpenCode 1's, and one started in the background is closed at once with a note that it works on there, unseen; its `shell` tool shows as Bash. For OpenCode 1, Moxxy starts OpenCode with a port it picked (`--port`, on `127.0.0.1`) and a password only it knows (`OPENCODE_SERVER_PASSWORD`), reads OpenCode's event stream (`GET /event`) for the helpers' steps and ends, and stops one with `POST /session/{id}/abort`. The same stream shows a helper's steps while the turn waits for it, which ACP does not report either. When a background helper finishes, OpenCode answers its result by itself; Moxxy opens a turn for that ("Agent continued") and shows OpenCode's reply in it. A helper you stopped opens no such turn. Stop on a turn of the conversation makes OpenCode cancel its background helpers too; they are recorded as stopped.

OpenCode 2's other commands, such as those Moxxy runs to check OpenCode (`auth list`, `models`, `debug config`, `debug agent`) and `auth login` / `auth logout`, start that shared server when none runs, and it stays after Moxxy quits, by OpenCode's design: every OpenCode the person opens, in a terminal or OpenCode's own app, uses it. So Moxxy first asks `opencode service status` (which starts nothing). When the shared server runs, Moxxy's commands use it, as it answers at once and is not Moxxy's to stop; when not, they run with `--standalone`, on a private server that ends with each command. That costs about a second more per check (on OpenCode 2.2.5, `auth list` took 1.4 s instead of 0.1 s with the shared server running and 0.6 s when it had to start); signing in and out work the same, and the accounts are shared with the shared server. A private server starts OpenCode's plugins anew, and OpenCode gives them 5 seconds: on a very busy computer they may not make it, and the command fails with "Location plugins did not finish activating" (on 2.2.5, 2 of 3 runs at a load of about 18, none of 30 at about 10). Moxxy then asks once more without `--standalone`, as before; that starts the shared server, which then stays, but without Moxxy's variables. A shared server just started, or one serving a folder for the first time, gives the plugins the same 5 seconds, and its answer can time out the same way; but it goes on starting them, and answers once they are up. So while it times out, Moxxy asks it again, up to three times (checked on 2.2.6 with a plugin that took 7 seconds to start: the private server and the shared server's first answer timed out, the second answer came). A command run in the person's terminal (`auth login`, `auth logout`) is not asked again. OpenCode 1 has no shared server, and its commands run as they are. `auth list` prints `●  OpenAI oauth` on OpenCode 1 and a table on OpenCode 2 (`OpenRouter  OpenRouter  stored`); Moxxy reads both, and counts only `stored` rows as a sign-in, since an `environment` row is the person's own variable, which `auth logout` cannot remove. A shared server keeps the environment of the command that started it, so Moxxy starts every OpenCode command, `acp` included, without its own variables (every `MOXXY_*` except `MOXXY_HOME`, and `ELECTRON_RUN_AS_NODE`): should one start it anyway, none of them, such as the browser bridge token, reaches commands OpenCode runs later outside Moxxy. The permissions Moxxy sets for a conversation (`OPENCODE_CONFIG_CONTENT`) still apply with a server started elsewhere: checked on OpenCode 2.2.5, where a write was asked about with them and done without asking without them.

The desktop shows all of it in the Agents pane of the work panel, and says above the message box what runs in the background. Every surface reads the same log and the same info, and a phone can stop work through the same command.

## Effort, models and fast mode

The model list and effort levels come from the agent. With the hourly CLI check, Moxxy asks a signed-in Claude (`supportedModels()` of the Agent SDK, on a query that is sent no message), Codex (`model/list` of `codex app-server`) and OpenCode (`opencode models`) which models they offer, so a new model shows in every picker within the hour, as it does in the agent's own CLI, even while another connection runs the conversation. Until an agent has answered, or when it cannot, the connection's built-in list stands; asking spends no usage. Claude is asked only once its Agent SDK is installed (on first use of the connection). A model the conversation already runs keeps running when the agent stops listing it.

The context window a model shows starts from the built-in list (Codex's defaults: 500k for GPT-6.1 Sol, 272k for the other GPT-6 and GPT-5.6 models; 200k for every OpenCode model; 400k for a Claude or Codex model Moxxy does not know). After the agent's first response it is the window the agent reports it runs the model with: Codex's `modelContextWindow` (which follows `model_context_window` in the person's Codex config), the turn model's `contextWindow` in Claude's `modelUsage`, and the `size` of OpenCode's `usage_update`. The window is recorded in the conversation's log, so the usage bar on every surface shows the same number. How full the bar is comes from the agent too: the prompt of Claude's last call (the usage on its last assistant message), the `used` of OpenCode's `usage_update`, and the prompt of Codex's last call. A turn's usage adds up every call the agent made (ten tool steps over a 150k conversation add up to 1.5M), so it counts toward cost and limits but never stands for the size of the conversation. The agent still owns its context and compaction; the number only sizes Moxxy's view. An agent runs at Low effort until you pick another, and offers Low, Medium, High and Extra high (there is no Off: the agent always thinks). Fast mode runs the agent on its own faster tier where it has one (Codex's priority tier). Of the agents only Codex offers the Fast switch: Claude Code has its own fast mode, but it bills usage credits apart from the plan and needs the session started with it, so Moxxy does not offer it and the switch is not shown for Claude Code or OpenCode. Model providers with a faster tier (OpenAI's priority tier) keep the switch.

## In the conversation

- Edits are diffs; images a tool returned (screenshots) show under its row; the agent's step list is one list updated in place, and once its goal is met every step shows as done (an agent may end the goal before ticking its last step); the agent's own subagents show as subagent rows.
- Thoughts one after another fold into one "Thinking" row with their count.
- The agent's account limit (for example "Claude has used 56% of its weekly limit · resets Wed at 05:00") is in the desktop's Model & usage window. A turn that stopped on a used-up limit ends with a "Limit" note instead of the agent's raw error. OpenCode says only that a limit is used up (its free tier, its Go plan), not how much of one is used: when it stops to wait for the reset, which can take hours, Moxxy ends the turn with the same note.
- Images you attach go to the agent as images; other files are passed as files.
- Markup an agent writes for its own apps reads as its meaning on every surface, whichever agent wrote it (`agentMarkupAs*` in `@moxxy/chat-model`). A file Codex's document, spreadsheet and PDF skills cite as `:codex-file-citation{path="…"}`, which Claude also copies when it reads those skills, is a link named after the file in the desktop, its path in the terminal, Telegram, Discord, Slack, WhatsApp, iMessage, Signal, the web channel and Copy, and its name when read aloud. A finished browser task (`::browser-complete{title="…"}`) is its title, and an OpenAI web search citation (`\uE200cite…\uE201`) is dropped, since only OpenAI's app has its sources. Code keeps what was written, and markup still being written stays out until it is complete.
- Stop ends the turn and the commands that turn started. It also works before the agent got to your message (Claude still starting, or reading the turns it was away for): the agent does nothing of it. Claude Code and Codex still know what you asked; OpenCode and Google Antigravity have not received it. Codex keeps a stopped turn's commands running on its own, so Moxxy ends them (`thread/backgroundTerminals/terminate`); a dev server an earlier turn left running keeps running.
- Switching to another connection in the middle of a conversation tells the new agent that it joins partway and hands it the earlier turns. Switching back hands the first agent the turns it was away for. The record ends by saying that the person's newest message comes next; Claude gets it in a message of its own, just before the person's message. A conversation reopened after a restart resumes the agent's own session.
- Moxxy's one-off requests to the agent (summaries, skill drafts, memory, the research plan) pass their instructions as the agent's instructions, apart from the text it works on. On Claude they load none of the person's MCP servers or claude.ai connectors: a one-off request has one step, so a tool call there could only fail. The person's turns keep every server.

## Things to know

- **Limits on running agents.** Every live agent session is a process of a few hundred megabytes, so each agent keeps at most 8 live sessions at a time.
- **The agent's native tools are not isolated by Moxxy.** Moxxy's isolators do not apply to them; the agent's own sandbox and permission hooks do.
- **The agent does not inherit Moxxy's own variables.** Claude, Codex, OpenCode and Antigravity start without any `MOXXY_*` variable but `MOXXY_HOME`, without `ELECTRON_RUN_AS_NODE` and without the app's own folders on `NODE_PATH` (`app.asar/node_modules`). An agent passes its environment on to every program it runs. The browser bridge token is a secret, which Moxxy's own shell tool leaves out too. With the runner's address and session (`MOXXY_RUNNER_SOCKET`, `MOXXY_SESSION_ID`), a `moxxy` the agent runs would join the conversation's runner instead of starting its own. With `ELECTRON_RUN_AS_NODE`, an Electron app the agent opened (VS Code, Slack) would start as plain Node. The agent needs none of them: Moxxy's tools reach it over MCP, with the token in the server's settings. `MOXXY_HOME` stays, so a `moxxy` run in a conversation of an isolated Moxxy uses that Moxxy's home; folders you put on `NODE_PATH` stay too. Only a Codex that Moxxy has to run with its own Node, behind a Windows npm install without `codex.exe`, keeps `ELECTRON_RUN_AS_NODE`, since that Node needs it.
- **The agent keeps its own history.** Conversations also land in the agent's own history (`~/.claude/projects`, `~/.codex`), and Claude's plan mode writes plan files to `~/.claude/plans`.
- **Vendor terms.** Anthropic's Agent SDK terms say third-party products need Anthropic's approval to offer claude.ai sign-in. Using a Claude subscription through Moxxy is the owner's deliberate choice; decide for yourself whether it fits your use.

## For developers

- The seam: a provider with `agentStep()` hands each round to the vendor's agent inside `runReactLoop`, so every mode keeps working. How to write one is in [the provider author guide](../.rulesync/subagents/provider-author.md).
- Shared parts (the Moxxy tools MCP server, the JSON-RPC client, the session pool, CLI checks) live in `@moxxy/agent-connection-kit`.
- Codex and OpenCode send one JSON message per line. The JSON-RPC client ends a line only at `\n` (`readLines`): JSON allows the line separators U+2028 and U+2029 raw inside a string, Codex sends them that way (a web page title in a thread's history), and `node:readline` cut such a message in two. A lost answer left the turn running with nothing happening. A line that is not JSON is reported once per connection, by its size only, and only with `NODE_DEBUG=moxxy`: the TUI draws on the terminal of the same process.
- Terms used here are defined in [GLOSSARY.md](../GLOSSARY.md).

## MCP servers in both places

Say Moxxy and the agent both have an MCP server named `godot`. Moxxy works out which copy a chat uses with one rule, shared by every agent (`routeMcpServers` in `@moxxy/agent-connection-kit`):

| Situation | Copy the chat uses |
|---|---|
| The agent's `godot` works, or its state is unknown | The agent's. Moxxy lends nothing named `godot`. |
| You picked the Moxxy entry for `godot` under Extensions → MCP | Moxxy's. The agent's copy is hidden for this chat only. |
| The agent reports that its `godot` failed or needs a sign-in | Moxxy's, from the moment the agent reports it. |
| Only one side has `godot` | That side's. |

The pick is saved in `~/.moxxy/mcp-sources.json`. It applies to new chats with any agent; an open chat keeps the copy it started with. Each agent only reports which servers it has and how they are doing, and hides one of its own for a chat:

| Agent | Its servers and their state | How one is hidden for a chat |
|---|---|---|
| Codex | `config/read`. State comes from `mcpServer/startupStatus/updated`, and a failure while a thread is open takes effect in the same thread. | The thread's config sets `mcp_servers.<name>.enabled = false`. |
| Claude Code | `mcpServerStatus()`: `failed` and `needs-auth` mean it does not work, and `pending` counts as working. | `disallowedTools: ["mcp__<name>"]` when the chat starts. The match is case-sensitive, so Moxxy uses Claude's own spelling once a chat or the MCP settings have seen it, kept in `~/.moxxy/claude-mcp-spellings.json` across restarts. If a spelling was never seen, the chat keeps Claude's copy rather than having both. |
| OpenCode | `opencode debug config`; OpenCode 2 lists each config file it read. OpenCode does not report server state over ACP, so its servers count as working. | `OPENCODE_CONFIG_CONTENT` with a complete entry, `{"type":"local","command":["true"],"enabled":false}`. OpenCode 2 ignores an inline entry that only sets `enabled: false` (checked with 2.4.2). |

A new agent connection supplies the same three things and runs the shared checks in `describeAgentMcpSources` (`@moxxy/testing`).

