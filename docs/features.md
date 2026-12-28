# Features and channels

Moxxy ships as a useful agent and as a framework whose main blocks can be replaced independently.

## Core features

| Feature | Description |
|---|---|
| Modular plugins | Providers, modes, tools, compactors, cache strategies, channels, transcribers, memory, and isolators share stable plugin contracts. |
| Plugin discovery | Install a compatible npm package and Moxxy discovers its metadata. Plugins can be enabled and hot-reloaded without manual application wiring. |
| Agent connections | Hand each turn to the coding agent already on your computer — Claude Code (Claude Pro or Max), Codex (ChatGPT) or OpenCode — with its own prompt, tools, settings and sign-in, and see its work in Moxxy: diffs, its step list, its questions and approvals in Moxxy's windows, its plan on the plan card. Moxxy lends it the browser, Computer Use and mode tools, and auto-approve is one state shared with the agent, changed for this conversation only. `moxxy agents` installs and updates the agent CLIs. See [Agent connections](agent-connections.md). |
| Multiple interfaces | A session can be accessed from the TUI, desktop, Telegram, HTTP, schedules, and webhooks. |
| Voice input | Send Telegram or Discord voice notes, use TUI voice input, or post raw audio to HTTP. Every session picks `plugins.transcriber.default` at start, else OpenAI `gpt-transcribe` when an OpenAI API key is saved and the transcription extension is installed. Local transcription is also available, and the `Transcriber` contract is replaceable. |
| Desktop Voice Mode | Talk to a session hands-free: the local engine runs every utterance as an agent turn read aloud by the spoken voice chosen in Settings → Voice (Gemini Flash-Lite or Supertonic 3), and the GPT-Live engine holds a live conversation over your ChatGPT login that knows the chat, hands explicit tasks to the agent in your own words, and reads back the real result ([details](voice-gpt-live.md)). |
| Permissions | Every Moxxy tool call passes through the permission engine. Persisted allow rules can be scoped by tool. |
| Questions | When a decision is genuinely yours, the agent asks it with `ask_user`: one to four questions, each with two to four suggested answers and room for an answer of your own. The question is part of the conversation, so the desktop, the terminal UI, Telegram, Discord and the phone show the same one (a card, a dialog, or a message with buttons — a plain reply works too), and the first answer from any of them closes it everywhere. It stays on screen while it waits; a new message from you instead closes it, so a question never holds the conversation. The answer stays in the conversation: the transcript shows each question and what you chose ("You answered"). A Question never asks leave to act and auto-approve never answers it. With nobody to answer (a headless run), the agent is told to decide on its own and say what it chose. Goal mode, which runs unattended, does not offer `ask_user` at all: the agent picks the sensible default and lists those choices in its final summary. |
| Secrets vault | AES-256-GCM encryption protects secrets at rest. Configuration refers to secrets with `${vault:NAME}` placeholders. |
| Capability isolation | Optional isolators enforce declared filesystem, network, environment, time, and memory capabilities. In-process, worker, subprocess, and experimental WebAssembly options are available. |
| Long-term memory | Journal-based memory supports vector recall. TF-IDF is built in, with OpenAI and on-device embedding plugins available. |
| Workflows and scheduling | Chain skills, prompts, and tools into reusable DAGs, then run them directly, on a cron, or at a specific time. |
| Verified webhooks | External systems can trigger prompts with HMAC or bearer verification, filters, replay protection, idempotency, and tunnel support. |
| Type-safe SDK | `@moxxy/sdk` is the zero-runtime-dependency public contract for plugin authors. |
| Background services | Run channels independently through launchd or systemd (`moxxy service install telegram` or `discord`, or Channels → Telegram / Discord → Run mode → Always in the desktop), or serve the complete configured stack from one process. Switching the run mode back, or `moxxy service uninstall <name>`, removes the service. |

## Channels

Choose the interface that fits the task while keeping the same underlying session model.

| Channel | What it does | Command |
|---|---|---|
| TUI | Interactive, keyboard-driven terminal interface. `/auto-approve` (or `/yolo`) toggles running tool calls without asking; it is the conversation's own switch, the one Auto-approve in the desktop changes, and AUTO-APPROVE shows on the input box while it is on, whoever turned it on | `moxxy` |
| Desktop | Native multi-workspace Electron app | [Download](https://moxxy.ai) |
| Telegram | Text and voice access, paired by scanning a QR (or sending the six-digit code); `/voice` turns spoken replies on and off: while it is on, every reply (to a voice or a typed message) also comes as a voice message when a text-to-speech backend is set up, and while it is off replies are text only. A spoken reply uses a voice for the language it is written in, so a Polish reply is read with a Polish voice, and it is read as the desktop reads a reply aloud: a table row by row, an address as a link to its site. Telegram does not let bots take or place calls, so `/call` points to voice messages instead. It has its own model (`/model` shows the providers, then the chosen provider's models, with the current one in green; or Channels → Telegram → Setup) that never changes the model the desktop or TUI run with; the desktop's chat with the bot shows and runs that model, and a model picked in that chat's header becomes the bot's model. `/auto-approve` (or `/yolo`) toggles running tool calls without asking; it is the same switch as Auto-approve in the desktop's chat with the bot. `/new` starts a fresh conversation. In the desktop, Channels → Telegram is a live chat with the bot, with the same Stop, workbench and browser as Discord: write from Telegram or from the app, and a message written in the app is posted to Telegram with its reply. A turn the agent of an agent connection took up by itself (a helper it left working finished) is posted too: "agent continued: …", the helper's answer and what the agent said. A reply shows the agent's work above the answer: its tool calls, its list of steps as one list (✓ done, ● in progress, ○ waiting, "Steps · 2 of 4 done"), "Codex is using your computer · Arc" while the agent of an agent connection drives your apps (send `/cancel` to stop it), and file edits as diffs; images a tool returned (screenshots) follow the reply as photos, up to 10 per turn. The agent can push messages, and files you ask for (sent as documents, up to 50 MB), to you from any session (`telegram_send_message`) | `moxxy telegram` |
| Discord | Text and voice access over DMs with code pairing; voice calls in a server voice channel — `/call` to call the bot, the agent calls you with `discord_call` (it joins your voice channel or rings with a DM link), talk over its reply to interrupt it, `/hangup` or leaving ends the call (see [Discord voice calls](discord-voice-calls.md)) ("typing…" shows while the bot works); its own model (`/model` suggests the available models as you type, or Channels → Discord → Setup; the desktop's chat with the bot shows and runs it, and a model picked in that chat's header becomes the bot's model); `/auto-approve` toggles running tool calls without asking — the same switch as Auto-approve in the desktop's chat with the bot; `/new` starts a fresh conversation, and the desktop's chat with the bot clears with it; in the desktop, Channels → Discord is a live chat with the bot — write from Discord or from the app, a message written in the app is posted to Discord with its reply (and the reply is said aloud while a call is on), and so is a turn the agent of an agent connection took up by itself ("agent continued: …", the helper's answer, what the agent said) — with Stop while the bot's agent works on a Discord request, and the same Terminal / Files / Diff / Browser workbench as a workspace chat (browser tabs stay open when you collapse the workbench or switch panes): a bot started from the app drives the app's browser, so you can watch it and take over there (a page's choice such as a cookie banner is asked in the Discord chat, since Discord shows no browser); a reply shows the agent's work above the answer — its tool calls, its list of steps as one list (✓ done, ● in progress, ○ waiting), the agents it spawned, "Codex is using your computer · Arc" while the agent of an agent connection drives your apps (send `/cancel` to stop it) — and file edits as diffs under it, with images a tool returned (screenshots) attached after the reply, up to 10 per turn; the agent can push progress DMs — and files you ask for, sent as attachments you can open or download, up to 10 MB per message — to you from any session (`discord_send_message`) | `moxxy channels discord` |
| HTTP | Authenticated JSON, SSE streaming, and raw-audio endpoints | `moxxy channels http` |
| Cron | Prompts triggered by cron expressions or one-shot timestamps; a cron can be limited to a time window (`startAt`/`endAt`) and stops by itself after it; the desktop's Schedules screen lists them as cards and creates them with a New schedule form (no cron needed); the tool, the CLI and the form check a new schedule by the same rules and refuse a one-shot more than a minute in the past or a window that already ended | `moxxy schedule add ... --from <iso> --until <iso>` |
| Webhooks | Prompts triggered by verified and filtered external POST requests | `moxxy serve` |

See [Getting started](getting-started.md) for background service commands.

### Messages that wait in the terminal

A message you write while the agent works waits above the input box. When the agent is done, the waiting messages go to it together.

| Key or command | What it does |
|---|---|
| `↑` | Opens the first waiting message in the input box, with its images. Press it again to keep your changes and open the next one. |
| `Enter` | Saves the message in its place. |
| `Esc` | Leaves the message as it was. |
| `Ctrl+T` | Sends the first waiting message next, by itself. |
| `Ctrl+B` | Drops the first waiting message. |
| `/queue` | Lists the waiting messages. |
| `/clear-queue` | Drops all of them. |

An open message, and those behind it, wait until you save or leave it. Then the text you had in the input box comes back. `Ctrl+T` and `Ctrl+B` work while no message is open.

## Providers and modes

Built-in providers include Anthropic, OpenAI and ChatGPT OAuth, where Moxxy runs the turn, and three agent connections — Claude Agent, ChatGPT — Codex agent and OpenCode agent — where the vendor's own coding agent runs it ([Agent connections](agent-connections.md)). The provider administration plugin can register OpenAI-compatible providers at runtime. Custom providers use the same `defineProvider` contract.

ChatGPT OAuth requests are stateless (`store: false`). Completed encrypted reasoning
items are preserved in the event log and replayed before the next tool continuation,
including when visible reasoning summaries are disabled. Only the originating
provider receives these opaque items; Moxxy does not decrypt or display them. This
preserves context continuity and does not guarantee that a model completes every
task correctly. See OpenAI's [stateless continuation guidance](https://developers.openai.com/api/docs/guides/deployment-checklist).

Moxxy includes these agent modes:

- `default`: a Claude Code-style ReAct loop
- `plan`: read-only analysis that ends in a plan card (Implement, Run as goal, Rewrite, Dismiss)
- `goal`: an autonomous, auto-approved loop that continues until `goal_complete`
- `research`: query planning, parallel subagent research, and cited synthesis. The plan covers the newest question; up to five earlier questions of the conversation come along only as context, so a follow-up like "And in Kraków?" still makes sense without the earlier topics being searched again. Searches are read only from the plan's `QUERIES:` list; a planner that answers the question instead of planning is asked once more, and if it answers again the question itself is researched, so research mode never returns an answer nothing has checked

Switch modes from the TUI with `/mode` or set the default in configuration. On an agent connection every mode works too, using the agent's own plan mode and goal where it has them.

On API connections, the built-in `@moxxy/agent-conduct` plugin adds the same short note to each model request (`AGENT_CONDUCT` in `@moxxy/sdk`):

- Live facts — prices, timetables, availability, news, weather — are checked with a tool before the agent states them; an unchecked one is said to be unchecked.
- Redoing earlier work (a new search, a new tab, another attempt) carries over every choice the user already settled, such as dates or one-way vs. return.
- Moxxy uses feminine forms for herself in languages that mark gender (“sprawdziłam”, “jestem gotowa”). Voice Mode uses the same rule (`SELF_REFERENCE_NOTE`). It applies only to Moxxy's own words, leaving quotations and the user's gender alone.
- Before the first tool of a request Moxxy says in one short sentence, in the user's language, what she is about to do (“Okay, I'll take the screenshots.”), then goes on in the same turn (`SAY_FIRST_NOTE`). A question that needs no tool is answered directly. [Agent connections](agent-connections.md#who-does-what) receive this rule and the one above, and no others.
- A failed step is not the end of the turn: the agent tries another route itself and takes the next step instead of offering it. It still asks for what only the user has (a password, a choice between results that differ) and before anything that cannot be undone or goes beyond the request, and it does not work around a refused permission, a "look only" request, or Stop.
- When a turn would end right on a run of browser or Computer Use steps that stopped short, the agent is reminded once to take another way or name what stops it (`context.unfinishedStepCheck`, on unless set to `false`). In a form trial the page answered "503, try again" and the agent reported that it could not send; with the reminder it sends again.
- Computer Use preserves the helper's structured stop code: Stop, user takeover and access blocks do not trigger that reminder or a report telling the agent to try another route. Unconfirmed delivery, timeouts and incomplete helper replies require an observation before repeating an action; they never prove that it failed to apply.

The built-in `self-heal` skill is for Moxxy's own parts — a plugin, MCP server, provider or permission rule that does not load or keeps failing. An ordinary error in the task (a command that exits with an error, a missing folder, a failed request) is worked through as part of the task, without a proposal and a wait for approval.

## Tools and integrations

Built-in tools include Read, Edit, Write, Bash, Grep, Glob, recall, Sleep, Wait, StopJob, and ask_user. Optional plugins add web fetching, Playwright browser sessions, macOS computer control, MCP servers, OAuth, subagents, and other integrations.

### Moxxy Browser

In the desktop, the agent works in the Browser pane — a real Chromium view you watch and can take over. A click brings its tab to the front, refuses an element something covers (naming what), and reports what it set off: a navigation, a dialog, a tab the page opened. It reads frames, answers dialogs (`browser_dialog`), picks from native lists (`browser_select`), scrolls, hovers and waits for text; links that open a new window open as tabs in the pane. You see the agent's own pointer glide to each element before it presses, and you can take the browser over at any time — press on the page, type into it, or use Take over — after which the agent's actions are refused until you resume or send a new message. You allow each site once (`browser_allow_site`) rather than approving every click; the agent's actions on a site you have not allowed are refused. On a canvas (Excalidraw, a map) it works from a picture of the page: it clicks, drags and types at places in its latest capture, and is refused when the page has changed there since. It can attach files to a page's upload field, asking you each time. With a TypeSafe key and Jev on (Settings → Jev), it carries out several steps named in words in one call (`browser_run`): code or Jev finds each element, Jev checks what each step should show, and what worked is remembered per site. Drag the seam beside the chat to widen the pane — the chat always keeps room to read and type — or press ⇧⌘F (or the ⤢ button) for full view: the pane fills the window and the chat floats over it as a composer, as in Codex. In the terminal UI the same tools drive a headless browser. See [Moxxy Browser](browser-use/README.md).

For developer investigations, the Browser also records Console and Network on
demand, reads bounded text responses and sets an exact CSS viewport for responsive
layout checks. Recordings stop before handing control to the user; ordinary page
reads do not enable them. See [Browser development diagnostics](browser-development.md)
for limits and the diagnostic workflow.

### Waiting on work

The agent waits on events, not on a clock. A long command — a dev server, a watcher, a slow build — runs as a background job: `Bash` with `background: true` returns a job id at once and the command keeps running. `Wait` then blocks until that job finishes, or until it prints output matching `until` (for example `ready on \d+`), and wakes the instant that happens instead of sleeping a fixed number of seconds and checking again. Each `Wait` returns only the output printed since the previous one.

- `timeoutSeconds` only bounds a wait. When it passes, the job is still running; the agent can wait again, do other work, or end it with `StopJob`.
- `Wait` without a job id wakes on whichever running job finishes first.
- Stopping the turn ends the wait but not the job. Closing the conversation stops every job it started, and so does quitting moxxy — including Ctrl+C or `kill` on a `moxxy -p` run, which now closes the session before exiting instead of leaving its commands running.
- A blank `until`, or one that matches empty output (like `.*`), is ignored, and a blank job id means "any running job" — models often send such placeholders for optional fields.
- The chat shows a background command as started, not finished ("Started pnpm dev in the background"), and names the job each `Wait` and `StopJob` is about — in the desktop and in the terminal UI alike.
- `Sleep` stays for a real pause, or for re-checking something outside the agent's control that cannot report when it is ready (an external service with no status stream). It is not for an app or page the agent acted on — `computer_*` and `browser_*` actions already wait for it to settle — and never for retrying a lasting condition such as a Wayland session that Computer Use cannot drive.

The `terminal` tool (the shared terminal you see in the desktop's workbench) also returns as soon as its command ends — including in a shell whose hooks set the window title, as Oh My Zsh does, which used to make every call wait out its full timeout. It returns what the terminal shows as plain text, without color codes or title sequences. The desktop's Terminal pane opens once the conversation's runner is up — a pane shown while a new conversation still starts no longer stays on "Terminal unavailable: not connected to a runner" — and opens again after the runner restarts. A long or multi-line command (a script fed through a heredoc) is saved to a private temporary file and sourced, instead of typed into the shell, which can lose part of long typed input and then sit at `heredoc>`; what the script changes in the shell (`cd`, `export`) stays, as if it had been typed. A shell still waiting for the rest of a command when the timeout comes (`heredoc>`, `quote>`) gets Ctrl-C, so the next command runs, and the result says so. Commands the agent runs get a UTF-8 character type (`LC_CTYPE`) when the environment sets none, so `pbcopy` and other tools keep Polish letters instead of turning them into mojibake.

### Skills

Skills are Markdown playbooks that teach the agent repeatable procedures without adding runtime code. When no skill fits, the agent can author and register a new one. Plugins ship skills too (Computer Use's `computer-control`, OAuth, sub-agents), loaded with the plugin from its `package.json#moxxy.plugin.skills` folder. In any chat — the desktop, the terminal UI, a channel bot — `@skill-name` in a prompt calls that skill for the request (an `aliases:` entry works too, and `_` reads as `-`): `@computer_use` does the task in the app on your screen through Computer Use and keeps Moxxy's own Browser out of it, and `@moxxy_browser` does it in Moxxy's Browser and keeps Computer Use out. In the desktop, typing `@` opens a menu of these tools above the composer (Computer Use and Moxxy Browser first, then the other skills, narrowed as you type, in English or Polish: `@komputer`, `@przegladarka`); arrows move, Enter or Tab puts the pick in, Escape closes it. The skill is recorded on the prompt, so every surface and every replay sees the same request; a prompt a trigger wrote (a webhook, a schedule) calls no skill.

A skill is one Markdown file, or a folder with a `SKILL.md` and the files it names. In `.claude/skills` and `.agents/skills` only such folders count. The file is UTF-8, with or without a byte order mark, and starts with its fields between two `---` lines:

```yaml
---
name: release-notes
description: >-
  Write the release notes
  from the merged changes.
triggers: write the release notes, what shipped
allowed-tools: Read Bash(git:*)
---
```

- `name` (small letters, digits and hyphens, up to 120 characters) and `description` (up to 1,024) are required. A file without them is skipped.
- `description` can be one line, a block (`>-`, `|`), or text that goes on over indented lines.
- `triggers` and `tags` take a list or text with commas. `allowed-tools` takes a list or text with spaces or commas.
- `version` can be a number. Fields Moxxy does not know, such as `metadata:` with fields of its own, are left alone.

A skill can be a link to a file or a folder. In a project's skill folders (`.moxxy/skills`, `.claude/skills`, `.agents/skills`) a link counts when it leads inside that project: its git repository, or the working folder when there is none. In your own folders, such as `~/.moxxy/skills`, it can lead anywhere except to a whole disk. The home folder is yours, not a project.

The same goes for the `AGENTS.override.md`, `AGENTS.md` and `CLAUDE.md` files Moxxy reads for the turns it runs itself: a project's file can be a link inside the project, and your own in `~/.moxxy` can lead anywhere.

The skill folders and their order are in the [configuration reference](configuration.md#skill-folders). See also [Authoring a skill](../apps/docs/src/content/docs/guides/authoring-a-skill.md).

## Runtime capabilities

- **Prompt caching:** the stable-prefix strategy places deterministic cache breakpoints around stable and rolling prompt sections. Inspect token and cost savings with `/usage`. In the desktop, the `tok` cell at the top counts every call's whole prompt — each call sends the conversation again — and says how much of that was read back from the cache (`2.4M · 94% cache`); hover it for the split into cached and new tokens.
- **Memory:** long-term journal recall and short-term event-log selectors preserve useful context across sessions.
- **Webhooks:** the webhook plugin provides signature verification, bearer authentication, include and exclude filters, delivery idempotency, and public tunnel helpers.
- **Speech to text:** Whisper is built in. Register a different `Transcriber` to use Deepgram, AssemblyAI, or local `whisper.cpp`.
- **Security:** capability declarations support filesystem path globs, network host allowlists, environment keys, and execution budgets. Isolation is off by default and should be enabled for deployments that require a stronger boundary.

For security guarantees and deployment guidance, read [SECURITY.md](../SECURITY.md). For extension examples, continue to the [developer guide](developer-guide.md).
