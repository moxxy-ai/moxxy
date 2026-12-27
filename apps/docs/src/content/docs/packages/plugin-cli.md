---
title: '@moxxy/plugin-cli'
description: The Ink-based TUI channel and shared TUI components.
---

`@moxxy/plugin-cli` ships the default `tui` channel — Ink (React for
terminals) rendering the chat view, permission dialog, prompt input,
and setup wizards — plus a handful of components and helpers reused by
other CLI surfaces.

## Install

```sh
pnpm add @moxxy/plugin-cli
```

The `@moxxy/cli` binary depends on this for its TUI; the package itself
is also useful when embedding a TUI elsewhere.

## Channel

```ts
import { tuiChannelDef, cliPlugin } from '@moxxy/plugin-cli';

session.pluginHost.registerStatic(cliPlugin);
session.channels.setActive('tui');
```

`isAvailable` refuses to boot when stdin isn't a TTY (use
`moxxy -p ...` for headless instead).

## Components

| Export | Purpose |
|---|---|
| `InteractiveSession` | Top-level Ink component: boot steps + chat. |
| `ChatView` | Streamed assistant + tool activity renderer. |
| `PromptInput` | Multi-line input with command + slash-command autocomplete. |
| `PermissionDialog` | Asks about one call: what it does, to which file or folder, and whether that lies outside the workspace. Allow once, allow for this run, or deny. |
| `PermissionEditor` | Standalone Ink editor for `~/.moxxy/permissions.json` (`moxxy perms` mounts this). |
| `Logo`, `LOGO_LINES`, `SLOGANS`, `pickSlogan` | Branding helpers. |

## Resolver

`createInteractivePermissionResolver({ onPrompt })` returns a
`PermissionResolver` that funnels every check into the user-supplied
`onPrompt` callback (typically wiring the Ink dialog).

## Setup YAML

`renderYaml(selections)` and `SetupChoice`/`SetupSelections` types
back the post-wizard "here's the YAML that would be written"
preview. The wizard itself lives in `packages/cli/src/wizard/`.

## Preferences

Re-exports `loadPreferences` / `savePreferences` / `preferencesPath`
from `@moxxy/core` for TUI components that need to read user prefs
(theme, default loop, etc.) without re-implementing the file format.

## TUI hotkeys

Most keys are scoped to the input editor (Ctrl+A/E/K/U/W/Y, Tab,
Alt+Arrows, etc.). These global hotkeys always fire — routed through
the editor's parser so they reach the handler even while typing:

| Key | Effect |
|---|---|
| `Esc` | Cancel the current turn (only while busy, no overlay open). Twice clears the input. |
| `Ctrl+C` | Close the terminal app. |
| `Ctrl+O` | Toggle expand/collapse of all live tool-call blocks. |
| `Ctrl+T` | Force-send the first queued message — runs alone after the current turn, bypassing the auto-merge. |
| `Ctrl+B` | Drop the message the strip shows: the one sent ahead, or the first queued one. |
| `↑` | Edit the first queued message; again, the next one. |

## Live tool blocks

Consecutive "compact" tool calls (`Read`, `Grep`, `Glob`, `Edit`,
`Write` — anything whose `ToolDef.compact` is set) aggregate into a
single live block with a verb summary:

```
● Reading 3 files, searching for 1 pattern, listing 2 globs… (ctrl+o to expand)
  └ packages/plugin-cli/src/components/chat/pair-events.ts
```

`Ctrl+O` expands every live block to render each call individually.
Verbose tools (`Bash`, `dispatch_agent`, MCP tools — anything without
`compact`) always render as their own block. Settled blocks (a turn
ago) freeze in their last expand state; only in-flight blocks
re-render on toggle.

## Queue strip

When you type while a turn is running, your message goes into a queue
and a dim strip appears directly above the input box:

```
──────────────────────────────
↑ queued: fetch latest stats · +2 more · ↑ edit · ⌃t send · ⌃b drop
[input box]
```

`Ctrl+T` pops the head of the queue into a "priority" slot — when the
current turn ends, the priority message runs alone (bypassing the
default behavior of joining all queued messages into one follow-up).
`Ctrl+B` drops the message the strip shows without running it, also one
that was sent ahead. The `/queue` and `/clear-queue` slash commands
review and empty the whole backlog, the message sent ahead included.

### Editing a queued message

`↑` opens the first queued message in the input box, with its images,
and the strip says how the edit ends:

```
──────────────────────────────
↑ editing 1 of 3 · Enter save · Esc cancel · ↑ next message
› fetch latest stats
```

The message keeps its place in the queue. It is not sent while you edit
it, nor is any message behind it; when its turn has come meanwhile, it
goes out as soon as you save or cancel. `↑` again keeps your changes and
opens the next message. Taking `[Image #N]` out of the text takes the
image out of the message.

What you had in the input box before comes back when the edit ends. The
words in the box, of an edit or of a new message, also stay when the
agent asks for a permission in between.

## Auto-approve

`/auto-approve` (or `/yolo`) switches whether the conversation's tool
calls run without asking. It is the conversation's own switch, shared
with the desktop, the bots and every other terminal on it, and it stays
on until you turn it off, also when you open the conversation again. The
input box shows what is in force, whoever switched it:

```
┌───────────────────────────────────────── AUTO-APPROVE ─┐
│ ›                                                      │
└────────────────────────────────────────────────────────┘
```

When the agent of an agent connection is set up never to ask, the sign is
there from the start, and the first `/auto-approve` turns it off, so the
agent asks. `deny` rules hold either way. A terminal attached to a runner
too old to share the switch keeps a flag of its own.
