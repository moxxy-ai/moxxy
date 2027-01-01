# Developer guide

This guide is for plugin authors, contributors, and developers embedding Moxxy in TypeScript applications.

## Embed the SDK

```ts
import { Session, runTurn, autoAllowResolver } from '@moxxy/core';
import { anthropicPlugin } from '@moxxy/plugin-provider-anthropic';
import { builtinToolsPlugin } from '@moxxy/tools-builtin';
import { defaultModePlugin } from '@moxxy/mode-default';

const session = new Session({
  cwd: process.cwd(),
  permissionResolver: autoAllowResolver,
});

session.pluginHost.registerStatic(anthropicPlugin);
session.pluginHost.registerStatic(builtinToolsPlugin);
session.pluginHost.registerStatic(defaultModePlugin);
session.providers.setActive('anthropic');

for await (const event of runTurn(session, 'list TypeScript files in cwd')) {
  if (event.type === 'assistant_chunk') process.stdout.write(event.delta);
}
```

## Author a plugin

Use the public SDK helpers to define plugins and their contributions:

```ts
import { definePlugin, defineTool, z } from '@moxxy/sdk';

export default definePlugin({
  name: '@acme/moxxy-plugin-greet',
  tools: [
    defineTool({
      name: 'greet',
      description: 'Return a greeting for the given name.',
      inputSchema: z.object({ name: z.string() }),
      handler: ({ name }) => `Hello, ${name}!`,
    }),
  ],
});
```

Add Moxxy metadata to the plugin's `package.json` so the host can discover it:

```json
{
  "moxxy": {
    "plugin": {
      "entry": "./dist/index.js",
      "kind": "tools"
    }
  }
}
```

Every chat loads every plugin when it starts, so import a large library where it is first used (`await import('some-sdk')`), not at the top of a file. A `type` import at the top is fine. `loadOnce` from `@moxxy/sdk` keeps the client built from it. The OpenAI and Anthropic providers start loading theirs when one of their models is picked, and a message sent sooner waits for it.

The number of files matters too: right after Windows starts, it checks each file on its first read. That is why Node loads the SDK, `core`, `config`, `channel-kit`, `chat-model` and `agent-connection-kit` from one file each. Their build ends with `scripts/bundle-for-node.mjs`, which writes `dist/node/`, and their `package.json#exports` name it under `node`. The separate files stay beside it under `module` and `import`, so our own bundles and browser and mobile builds still leave out what they do not use. A new export of one of these libraries needs all four keys (`types`, `module`, `node`, `import`). A library that finds files by its own address (`import.meta.url`) cannot be bundled this way, and the build says so.

Author guides in [`.rulesync/subagents/`](../.rulesync/subagents/) cover skills, plugins, tools, channels, providers, modes, compactors, and cache strategies.

## Architecture

The core dependency direction is intentional:

```text
@moxxy/sdk        typed public surface with zero runtime dependencies
      ↓
@moxxy/core       event log, registries, plugin host, permissions, skills
      ↓
plugins           providers, modes, tools, channels, memory, security, UI
      ↓
@moxxy/runner     session host with Unix socket JSON-RPC
      ↓
clients           CLI, desktop, HTTP, Telegram, and other channels
```

The hard invariant is that `@moxxy/sdk` has no internal dependencies and `@moxxy/core` does not import plugins. CI enforces this with `pnpm check:deps`.

Major plugin groups include:

- providers for Anthropic, OpenAI, ChatGPT OAuth, Claude Code, and runtime-compatible provider registration
- default, goal, and research modes
- encrypted vault, journal memory, embeddings, speech-to-text, browser, OAuth, MCP, workflows, schedules, and webhooks
- capability security with in-process, worker, subprocess, and experimental WebAssembly isolators
- TUI, Telegram, HTTP, and web channels
- agent skills, subagents, commands, plugin administration, usage statistics, compaction, and prompt caching

Browse `packages/` for the concrete packages and their local documentation.

### Chat processes in the desktop app

Every chat of the desktop app has a runner process of its own, started when the
chat opens (`packages/desktop-host/src/runner-pool.ts`). Most of that start is
loading code, so once a chat is open the app prepares one process for the next:

- `moxxy standby` loads the CLI and the installed `@moxxy/*` plugins that a chat
  would load too, then waits. A plugin that the person, or an administrator in
  the system config, switched off is not loaded; with settings that cannot be
  read, none is. The process has no session, starts no agent and writes nothing.
  The desktop starts it; it is not a command for people.
- The next chat to open sends it its folder, socket and session id on stdin, and
  it goes on as `moxxy serve`. The chat reads all settings again, so they are
  never old.
- It steps aside, and the chat starts normally, when a file it loaded has
  changed on disk since, when the settings of the chat switch off a plugin it
  has loaded (its folder has a `moxxy.config.*` of its own, or a setting changed
  since), or when the app would now start it with another environment. The
  second of two chats opened in quick succession starts normally too, and so
  does a chat after a failure or a restart.
- It has the chat once the first attach succeeds. One that ends or refuses the
  chat before that, or has not got that far 60 seconds after it was given the
  chat, has failed: the app ends it and starts the chat normally at once,
  without "Reconnecting" and without counting a failed attempt.
- When the system refuses to start one (out of memory, too many processes or
  open files), the app logs it and tries again when the next chat is open. One
  that ends while it waits is not replaced until the app restarts.
- Node.js 23.0 to 23.4 have no `module.registerHooks`, so the process cannot
  tell there whether a file changed. It ends at once, the app does not try again
  until it is restarted, and every chat starts normally.
- It ends with the app: on quit, and also when the app is killed, because its
  stdin closes.

Code: `packages/runner/src/standby.ts` (what the two sides agree on),
`packages/cli/src/commands/standby.ts` and
`packages/desktop-host/src/spare-runner.ts`.

### Chats nobody uses

A chat unused for 15 minutes gives its process back, with the agent and the
servers it started (`packages/desktop-host/src/idle-chats/`). It stays in the
list as it was. Opening it, writing to it or a job of its own starts its next
process once the old one is gone, with the chat's folder, mode, connection and
"Allow for session" answers (`ReleasedChat`); the agent resumes its own session.
Goal mode does not come back, as after a restart of the app.

Two sides decide:

- The app looks every 30 seconds and leaves out the open chat, chats a window
  shows or holds messages for (`window.chats`), chats with an open permission
  question and chats with a schedule or webhook of their own.
- The process has the last word. When `Session.inUse()` and the runner name
  nothing, it takes no more work and ends itself in the same step
  (`packages/runner/src/release.ts`): no turn, question, pane, background work,
  sub-agent, wake-up, attached terminal, bot or folder watch. A process that
  cannot answer, or does not in time, stays.

A plugin with an `onShutdown` has to answer the `onIdleCheck` hook: a few words
on what it still does, or `undefined` for nothing. Without an answer every chat
that loads the plugin keeps its process. That is also so for plugins from before
this hook, which stay installed until the next full installer brings new ones.
Work a plugin does without saying so, and a program an agent started detached,
end as they do when the app closes.

### Ending a chat's process

Quitting the app, removing a chat, starting it anew or changing its folder ends
the chat's process the same way on every system
(`RunnerSupervisor`, `packages/desktop-host/src/runner-supervisor.ts`). The app
tells the process to end itself (`end-process`,
`packages/runner/src/release.ts`), so the agent can end what it runs; Windows has
no signal a process could answer that way. A process still there after 2 seconds
is killed. One that does not confirm within half a second, such as one from an
older version, gets SIGTERM first.

The terminal closes its own conversation before its process ends
(`packages/cli/src/commands/run-tui.ts`): with `/exit`, with Ctrl+C and with a
signal alike, and within 4 seconds.

### Writing while a chat starts

A message sent before the chat's runner is ready waits in that chat's queue,
which is held (`chatStore.holdQueue`): no turn that ends can send it. It goes out
once, in order, when the chat is connected, has told about itself, and has the
model, effort, fast mode and auto-approve chosen in it. That happens for every
chat that holds a message, also one that is not on screen, and in the Mini Chat
too, which has its own queue.

### Editing a message that waits

The words written so far live next to the queue (`chatStore.startEdit`,
`writeEdit`), and the queue keeps the message as it was until it is saved. The
queue stops at a message that is being edited: `shiftQueue` gives nothing away
and marks the edit as `due`. `endQueuedEdit` and `dropQueuedMessage` end the edit
and let the queue move on, so the app calls these two and not the store. A
message sent while the queue stands still lines up behind.

An edit survives a visit to another chat. When the queue is taken out during an
edit (the conversation is cleared, or the chat refused the message before it), the
message comes back to the field as written so far. When the Mini Chat closes, it
goes to the field in the main window.

The terminal edits in its input box (`useQueueEdit` in `packages/plugin-cli`). The
words of the box live in a `PromptField` outside the component, so they stay when
a dialog takes its place. `edit` of the turn runner says which message is open,
and the runner sends nothing from that message on until the edit ends.

### Auto-approve while a chat starts

The switch belongs to the conversation: its log records it, and the runner
reports it in `session.info`. The window must never show "off" while tools run
without asking, so it takes the switch from the first source that has it:

1. the page of history read from the file while the runner starts
   (`EventPage.autoApprove`: the last switch in the whole log);
2. `session.info`, read every time a chat connects, also after the window
   reloads;
3. the push `session.autoApprove.changed` after that.

Until one of them answered, the state is unknown, not "off". A switch the person
makes wins over all three until the runner has it. It is tried on every report
of the connection, and held messages wait for it. The window never sends a
setting nobody chose.

A new conversation (`/new`) keeps a switch the person turned on. A switch that
is on by the agent's own setup (`autoApproveFromAgent` in `session.info`) is not
carried over: the new conversation reads it from its agent, and a connection
without such a setup asks.

Code: `packages/client-core/src/autoApprove.ts`.

### Messages a chat does not take

A message is never dropped because a chat could not take it:

- **The chat's process is gone** (`not-connected`: it crashed, or a setting
  restarted it). The message goes back to the head of the queue, the queue is
  held, and everything goes out by itself, in order, when the chat is back.
- **The chat refuses it** for another reason, such as a local model server that
  is off. The reason is shown, and the message and all that waited behind it
  come back to the field. Sending them again by itself would only fail again.
- **Its turn fails before the conversation shows the prompt.** The message comes
  back to the field and is not sent again by itself: the chat may have had it.
  The turn can be shown, or over, before the answer that names it reaches the
  window, so the window remembers what it heard until then.
- **The conversation is cleared** (`/new`, `/clear`, from any window or client).
  What still waits was written for the old conversation, so it comes back to the
  field instead of reaching the new one.
- **The chat does not take the mode it is meant for** (`/plan …`, `/goal …`, an
  answer to a plan). It is not sent in another mode: the line comes back to the
  field.

What is in a chat's field, the text and the files, belongs to that chat for as
long as the window lives (`apps/desktop/src/chat/composer/sessionDrafts.ts`). It
is still there after another chat was open, after "Back" in the Mini Chat, and
when `/new` draws the field again.

A new process starts in the default mode, so the app puts it in the mode the
chat worked in before it reports the chat as connected
(`packages/desktop-host/src/runner-supervisor.ts`, `keepMode`). A goal is not
brought back, as it ended with its process: the chat is in the mode it had before
the goal. A new conversation starts in the default mode. The process of a bot is
the bot's own, and the app does not change its mode.

`/new` empties the session, it does not delete it: its transcript and pictures
go, its metadata file stays with the name, the workspace and the provider
(`clearSession` in `packages/core/src/sessions/persistence.ts`, the same result
as `session.reset` in the terminal and the bots). A chat without that file is not
listed, and the window then opens another chat of the workspace.

`Session.reset()` does the same in a process that stays: every plugin's `onReset`
hook first ends what belongs to the old conversation, such as the agent that
remembers it, and then the log is emptied. A message sent meanwhile waits and is
the first of the new conversation.

### What an agent knows of the conversation

An agent connection (Claude Agent, Codex, OpenCode, Antigravity) keeps the
conversation in the agent's own session. Moxxy sends the agent the message and,
in front of it, only what that session does not have:

- **A new session** gets the whole conversation so far.
- **An agent that comes back** after turns on another connection gets those turns.
- **An agent that has everything** gets the message alone.

A turn counts as known once the agent took it. A running agent says so itself. For
one that was started again the log shows it: an answer, a tool, a question, a
plan, a sub-agent or tokens its model wrote. A turn that ended before that is
handed over again with the next message, so a stopped or failed turn loses
nothing.

`runAgentTurn` in `@moxxy/agent-connection-kit` carries one such turn for every
agent connection, and `ConversationHandover` keeps what the agent does not have
yet. Each connection says what a failed attempt to open its saved session shows
(`SessionVerdict`): `missing`, `unusable` and `other-folder` lead to a new
session and to a `session_replaced` event, whose `notice` every surface shows as
one line. `unclear` leads to the question `SESSION_QUESTION_ID` for the person,
or to an error when the request is `unattended`.

The text is made by `renderEarlierConversation` and `renderMissedTurns`
(`packages/sdk/src/conversation-history.ts`): the latest turns word for word up to
a budget, a plan far longer than a reply, older turns as one line each and tools
by name. The rest the agent finds by itself with the `recall` tool.

### Questions that wait for an answer

The runner waits on a permission or approval question until it is answered.
`ask.request` tells only the windows open at that moment, so a window that starts
later, after a reload or as the Mini Chat, reads `ask.pending` and shows what
still waits (`packages/desktop-host/src/ask-broker.ts`,
`packages/client-core/src/askStore.ts`). `ask.resolved` takes an answered
question off every window. The agent's own Questions come from the conversation
log and need none of this.

Release is tried again on every report of the connection. Calls that overlap
share one release and a message leaves the queue before it is sent, so it goes
out once.

The queue moves on when the turn before it ends, so every window has to hear
that end, also when the chat's process went away in the middle. The driver that
is let go (`packages/desktop-host/src/session-driver.ts`, `dispose`) says it in
each window it served, the Mini Chat included, for its own turns and for those
of other clients, such as a bot.

The queue and the fields live in the window. When the Mini Chat closes, also
because the main window was opened, it hands over what was not sent in it
(`chat.handOver`, then `chat.handedOver`): messages that waited line up in the
main window behind those already waiting there, and what was in a field goes to
the field of the same chat. Closing Moxxy drops a message that still waits; it is
not sent on quit or on the next start, and that is intended.

Code: `packages/client-core/src/heldMessages.ts` (hold and release),
`packages/client-core/src/turnQueue.ts` (sending, the queue and what is given
back), `packages/client-core/src/composerDraftStore.ts` (what waits for a field),
`apps/desktop/src/chat/composer/useStagedDraft.ts` (puts it in the field) and
`apps/desktop/src/chat/held-messages/` (when a chat is ready, its settings, and
the hand-over from the Mini Chat).

## Repository layout

```text
packages/        publishable @moxxy packages
apps/            desktop, docs, and fixture applications
assets/          project media and demonstrations
docs/            project and operational documentation
tooling/         shared TypeScript, ESLint, and Vitest configuration
.rulesync/subagents/  focused author guides for agent and plugin surfaces
AGENTS.md        repository instructions for coding agents
```

## Local development

Install the pinned workspace package manager and dependencies, then run the standard checks:

```sh
pnpm install
pnpm build
pnpm typecheck
pnpm lint
pnpm test
pnpm check:deps
```

Turbo runs the package-level build, typecheck, and test tasks. CI runs the repository gates on every push and pull request.

See [CONTRIBUTING.md](../CONTRIBUTING.md) for the contribution process and [configuration.md](configuration.md) for runtime settings.
