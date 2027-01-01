# @moxxy/plugin-telegram

## 0.56.0

### Patch Changes

- Updated dependencies [cd916ea]
- Updated dependencies [9712c69]
- Updated dependencies [a8eb123]
- Updated dependencies [07235a8]
  - @moxxy/sdk@0.56.0
  - @moxxy/channel-kit@0.56.0
  - @moxxy/config@0.56.0
  - @moxxy/core@0.56.0
  - @moxxy/plugin-vault@0.56.0

## 0.55.1

### Patch Changes

- Updated dependencies [54efba6]
  - @moxxy/sdk@0.55.1
  - @moxxy/core@0.55.1
  - @moxxy/channel-kit@0.55.1
  - @moxxy/config@0.55.1
  - @moxxy/plugin-vault@0.55.1

## 0.55.0

### Patch Changes

- a7af989: The app, its chats and the terminal open sooner. You can write while a chat starts, and the message goes out by itself when the chat is ready.

  For plugin authors: `loadOnce` from `@moxxy/sdk` loads a library on first use. `startSkillDiscovery` from `@moxxy/core` begins with the skill folders it knows and takes the plugins' folders later. Plugins stay separate packages, imports stay the same, and browser and mobile builds still get the separate files.

- a7af989: In the terminal, `↑` opens a message waiting in the queue: Enter saves it in its place, Esc leaves it as it was. `/model` switches both the provider and the model.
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
  - @moxxy/core@0.55.0
  - @moxxy/channel-kit@0.55.0
  - @moxxy/config@0.55.0
  - @moxxy/plugin-vault@0.55.0

## 0.54.1

### Patch Changes

- Updated dependencies [a82e594]
  - @moxxy/sdk@0.54.1
  - @moxxy/channel-kit@0.54.1
  - @moxxy/config@0.54.1
  - @moxxy/core@0.54.1
  - @moxxy/plugin-vault@0.54.1

## 0.54.0

### Patch Changes

- Updated dependencies [f5af1a3]
- Updated dependencies [8210cb3]
  - @moxxy/sdk@0.54.0
  - @moxxy/channel-kit@0.54.0
  - @moxxy/config@0.54.0
  - @moxxy/core@0.54.0
  - @moxxy/plugin-vault@0.54.0

## 0.53.1

### Patch Changes

- @moxxy/sdk@0.53.1
- @moxxy/core@0.53.1
- @moxxy/config@0.53.1
- @moxxy/channel-kit@0.53.1
- @moxxy/plugin-vault@0.53.1

## 0.53.0

### Patch Changes

- b5e6b9e: `/tools` and `/skills` answer again in the Telegram bot. With hundreds of tools the list ran past Telegram's message size, Telegram refused it and the chat got nothing. Both bots now list the names only and say how to see more: `/tools gmail` lists the matching tools with what they do (the Discord commands take the word in their `name` option). Any command reply longer than one message now arrives in several, where Discord used to cut it off. In Telegram, `/cancel` also ends a permission prompt the turn was waiting on: the call is denied and the prompt loses its buttons.
- 2e38920: The channel chat and Setup now offer the same connected agents and API models. Telegram shows Connecting until the bot reports its pairing state. Cancelling a pending tool request keeps the tool card marked Cancelled.
- Updated dependencies [b5e6b9e]
- Updated dependencies [fc849b4]
- Updated dependencies [8040fdd]
  - @moxxy/channel-kit@0.53.0
  - @moxxy/core@0.53.0
  - @moxxy/config@0.53.0
  - @moxxy/sdk@0.53.0
  - @moxxy/plugin-vault@0.53.0

## 0.52.0

### Patch Changes

- Updated dependencies [7311945]
- Updated dependencies [0c5189b]
- Updated dependencies [9769ca1]
  - @moxxy/sdk@0.52.0
  - @moxxy/config@0.52.0
  - @moxxy/channel-kit@0.52.0
  - @moxxy/core@0.52.0
  - @moxxy/plugin-vault@0.52.0

## 0.51.0

### Patch Changes

- Updated dependencies [31d5aa3]
- Updated dependencies [e3b63ab]
- Updated dependencies [f31e2fc]
  - @moxxy/sdk@0.51.0
  - @moxxy/channel-kit@0.51.0
  - @moxxy/config@0.51.0
  - @moxxy/core@0.51.0
  - @moxxy/plugin-vault@0.51.0

## 0.50.5

### Patch Changes

- @moxxy/sdk@0.50.5
- @moxxy/core@0.50.5
- @moxxy/config@0.50.5
- @moxxy/channel-kit@0.50.5
- @moxxy/plugin-vault@0.50.5

## 0.50.4

### Patch Changes

- 2e01431: Show markup agents write for their own apps as its meaning on every surface, whichever agent wrote it: a file cited with `:codex-file-citation{…}` is a link named after the file in the desktop, its path in the terminal, messengers and Copy, and its name when read aloud; a finished browser task shows its title; an OpenAI web search citation marker is dropped. A chat link to a line in a file opens the file. Older history starts loading four screens before the top, and pages start at a turn boundary when possible. Image attachments reserve their thumbnail space while loading. Plan cards keep their identity as earlier updates load. Completed commentary stays in the work details across plan cards. A window reloaded while an answer is written shows the whole answer instead of only what arrives after the reload.
- Updated dependencies [f5fc936]
- Updated dependencies [2e01431]
  - @moxxy/sdk@0.50.4
  - @moxxy/channel-kit@0.50.4
  - @moxxy/config@0.50.4
  - @moxxy/core@0.50.4
  - @moxxy/plugin-vault@0.50.4

## 0.50.3

### Patch Changes

- Updated dependencies [7705890]
  - @moxxy/sdk@0.50.3
  - @moxxy/channel-kit@0.50.3
  - @moxxy/config@0.50.3
  - @moxxy/core@0.50.3
  - @moxxy/plugin-vault@0.50.3

## 0.50.2

### Patch Changes

- @moxxy/sdk@0.50.2
- @moxxy/core@0.50.2
- @moxxy/config@0.50.2
- @moxxy/channel-kit@0.50.2
- @moxxy/plugin-vault@0.50.2

## 0.50.1

### Patch Changes

- @moxxy/sdk@0.50.1
- @moxxy/core@0.50.1
- @moxxy/config@0.50.1
- @moxxy/channel-kit@0.50.1
- @moxxy/plugin-vault@0.50.1

## 0.50.0

### Patch Changes

- Updated dependencies [13507cf]
  - @moxxy/sdk@0.50.0
  - @moxxy/channel-kit@0.50.0
  - @moxxy/config@0.50.0
  - @moxxy/core@0.50.0
  - @moxxy/plugin-vault@0.50.0

## 0.49.2

### Patch Changes

- @moxxy/sdk@0.49.2
- @moxxy/core@0.49.2
- @moxxy/config@0.49.2
- @moxxy/channel-kit@0.49.2
- @moxxy/plugin-vault@0.49.2

## 0.49.1

### Patch Changes

- Updated dependencies [15bc6b1]
  - @moxxy/core@0.49.1
  - @moxxy/sdk@0.49.1
  - @moxxy/channel-kit@0.49.1
  - @moxxy/config@0.49.1
  - @moxxy/plugin-vault@0.49.1

## 0.49.0

### Patch Changes

- Updated dependencies [ee0e285]
- Updated dependencies [2a163eb]
  - @moxxy/sdk@0.49.0
  - @moxxy/core@0.49.0
  - @moxxy/channel-kit@0.49.0
  - @moxxy/config@0.49.0
  - @moxxy/plugin-vault@0.49.0

## 0.48.4

### Patch Changes

- @moxxy/sdk@0.48.4
- @moxxy/core@0.48.4
- @moxxy/config@0.48.4
- @moxxy/channel-kit@0.48.4
- @moxxy/plugin-vault@0.48.4

## 0.48.3

### Patch Changes

- Updated dependencies [757d4d0]
- Updated dependencies [98ecfa5]
  - @moxxy/sdk@0.48.3
  - @moxxy/core@0.48.3
  - @moxxy/channel-kit@0.48.3
  - @moxxy/config@0.48.3
  - @moxxy/plugin-vault@0.48.3

## 0.48.2

### Patch Changes

- @moxxy/sdk@0.48.2
- @moxxy/core@0.48.2
- @moxxy/config@0.48.2
- @moxxy/channel-kit@0.48.2
- @moxxy/plugin-vault@0.48.2

## 0.48.1

### Patch Changes

- @moxxy/channel-kit@0.48.1
- @moxxy/sdk@0.48.1
- @moxxy/core@0.48.1
- @moxxy/config@0.48.1
- @moxxy/plugin-vault@0.48.1

## 0.48.0

### Patch Changes

- @moxxy/channel-kit@0.48.0
- @moxxy/sdk@0.48.0
- @moxxy/core@0.48.0
- @moxxy/config@0.48.0
- @moxxy/plugin-vault@0.48.0

## 0.47.1

### Patch Changes

- Updated dependencies [89457c4]
  - @moxxy/sdk@0.47.1
  - @moxxy/channel-kit@0.47.1
  - @moxxy/config@0.47.1
  - @moxxy/core@0.47.1
  - @moxxy/plugin-vault@0.47.1

## 0.47.0

### Patch Changes

- Updated dependencies [1e49040]
- Updated dependencies [5f83fb5]
- Updated dependencies [3879896]
- Updated dependencies [24bd7f3]
  - @moxxy/sdk@0.47.0
  - @moxxy/channel-kit@0.47.0
  - @moxxy/config@0.47.0
  - @moxxy/core@0.47.0
  - @moxxy/plugin-vault@0.47.0

## 0.46.0

### Patch Changes

- Updated dependencies [546836d]
  - @moxxy/sdk@0.46.0
  - @moxxy/channel-kit@0.46.0
  - @moxxy/config@0.46.0
  - @moxxy/core@0.46.0
  - @moxxy/plugin-vault@0.46.0

## 0.45.0

### Patch Changes

- 7cc93a2: "Always allow" on a request for access to an app now saves just that request: full access to Safari is let through later, also in a new conversation, but a request for Terminal or for more control still asks. Before, the answer was saved for the whole tool and every later request passed unasked. Within the conversation the answer covers the same request only, and Telegram and Discord now keep "Allow session" to the same request too for such a tool.

  For tool authors: the permission file takes `inputEquals` (exact values per input field), the SDK adds `alwaysAllowRule` and `createSessionGrants`, and runner protocol 32 carries `inputEquals` in `permission.addAllow` (a client never sends it to an older runner).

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
- Updated dependencies [a3fbd14]
- Updated dependencies [6f4d652]
- Updated dependencies [1fe7d4e]
- Updated dependencies [d118b03]
- Updated dependencies [2160501]
- Updated dependencies [2b9c87f]
- Updated dependencies [332e4c2]
- Updated dependencies [a06de31]
- Updated dependencies [066a949]
- Updated dependencies [fa44b8c]
  - @moxxy/sdk@0.45.0
  - @moxxy/core@0.45.0
  - @moxxy/channel-kit@0.45.0
  - @moxxy/config@0.45.0
  - @moxxy/plugin-vault@0.45.0

## 0.44.0

### Patch Changes

- Updated dependencies [d70839e]
  - @moxxy/sdk@0.44.0
  - @moxxy/channel-kit@0.44.0
  - @moxxy/config@0.44.0
  - @moxxy/core@0.44.0
  - @moxxy/plugin-vault@0.44.0

## 0.43.0

### Patch Changes

- Updated dependencies [7b24827]
- Updated dependencies [45f501a]
- Updated dependencies [1c4d5aa]
- Updated dependencies [889810e]
- Updated dependencies [3b0fcdf]
- Updated dependencies [0a44449]
- Updated dependencies [235ae19]
- Updated dependencies [a501dbd]
  - @moxxy/sdk@0.43.0
  - @moxxy/channel-kit@0.43.0
  - @moxxy/config@0.43.0
  - @moxxy/core@0.43.0
  - @moxxy/plugin-vault@0.43.0

## 0.42.1

### Patch Changes

- @moxxy/sdk@0.42.1
- @moxxy/core@0.42.1
- @moxxy/config@0.42.1
- @moxxy/channel-kit@0.42.1
- @moxxy/plugin-vault@0.42.1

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
  - @moxxy/channel-kit@0.42.0
  - @moxxy/config@0.42.0
  - @moxxy/core@0.42.0
  - @moxxy/plugin-vault@0.42.0

## 0.41.3

### Patch Changes

- Updated dependencies [6fefc59]
  - @moxxy/sdk@0.41.3
  - @moxxy/channel-kit@0.41.3
  - @moxxy/config@0.41.3
  - @moxxy/core@0.41.3
  - @moxxy/plugin-vault@0.41.3

## 0.41.2

### Patch Changes

- @moxxy/sdk@0.41.2
- @moxxy/core@0.41.2
- @moxxy/config@0.41.2
- @moxxy/channel-kit@0.41.2
- @moxxy/plugin-vault@0.41.2

## 0.41.1

### Patch Changes

- @moxxy/sdk@0.41.1
- @moxxy/core@0.41.1
- @moxxy/config@0.41.1
- @moxxy/channel-kit@0.41.1
- @moxxy/plugin-vault@0.41.1

## 0.41.0

### Patch Changes

- Updated dependencies [9039517]
- Updated dependencies [c6ee82d]
- Updated dependencies [b01809e]
- Updated dependencies [46136ab]
- Updated dependencies [f13cda7]
- Updated dependencies [ba473d9]
  - @moxxy/sdk@0.41.0
  - @moxxy/channel-kit@0.41.0
  - @moxxy/config@0.41.0
  - @moxxy/core@0.41.0
  - @moxxy/plugin-vault@0.41.0

## 0.40.0

### Patch Changes

- Updated dependencies [7e47604]
  - @moxxy/sdk@0.40.0
  - @moxxy/channel-kit@0.40.0
  - @moxxy/config@0.40.0
  - @moxxy/core@0.40.0
  - @moxxy/plugin-vault@0.40.0

## 0.39.0

### Patch Changes

- Updated dependencies [1d983d9]
  - @moxxy/sdk@0.39.0
  - @moxxy/channel-kit@0.39.0
  - @moxxy/config@0.39.0
  - @moxxy/core@0.39.0
  - @moxxy/plugin-vault@0.39.0

## 0.38.0

### Patch Changes

- Updated dependencies [971fd32]
  - @moxxy/sdk@0.38.0
  - @moxxy/channel-kit@0.38.0
  - @moxxy/config@0.38.0
  - @moxxy/core@0.38.0
  - @moxxy/plugin-vault@0.38.0

## 0.37.2

### Patch Changes

- Updated dependencies [84dd2c5]
  - @moxxy/sdk@0.37.2
  - @moxxy/channel-kit@0.37.2
  - @moxxy/config@0.37.2
  - @moxxy/core@0.37.2
  - @moxxy/plugin-vault@0.37.2

## 0.37.1

### Patch Changes

- Updated dependencies [e80b9d6]
- Updated dependencies [abd9482]
- Updated dependencies [5e4ca9f]
  - @moxxy/sdk@0.37.1
  - @moxxy/channel-kit@0.37.1
  - @moxxy/config@0.37.1
  - @moxxy/core@0.37.1
  - @moxxy/plugin-vault@0.37.1

## 0.37.0

### Patch Changes

- Updated dependencies [78938f8]
  - @moxxy/sdk@0.37.0
  - @moxxy/channel-kit@0.37.0
  - @moxxy/config@0.37.0
  - @moxxy/core@0.37.0
  - @moxxy/plugin-vault@0.37.0

## 0.36.1

### Patch Changes

- Updated dependencies [9d343c0]
  - @moxxy/config@0.36.1
  - @moxxy/sdk@0.36.1
  - @moxxy/core@0.36.1
  - @moxxy/channel-kit@0.36.1
  - @moxxy/plugin-vault@0.36.1

## 0.36.0

### Patch Changes

- Updated dependencies [bc7844e]
  - @moxxy/sdk@0.36.0
  - @moxxy/channel-kit@0.36.0
  - @moxxy/config@0.36.0
  - @moxxy/core@0.36.0
  - @moxxy/plugin-vault@0.36.0

## 0.35.4

### Patch Changes

- @moxxy/sdk@0.35.4
- @moxxy/core@0.35.4
- @moxxy/config@0.35.4
- @moxxy/channel-kit@0.35.4
- @moxxy/plugin-vault@0.35.4

## 0.35.3

### Patch Changes

- @moxxy/sdk@0.35.3
- @moxxy/core@0.35.3
- @moxxy/config@0.35.3
- @moxxy/channel-kit@0.35.3
- @moxxy/plugin-vault@0.35.3

## 0.35.2

### Patch Changes

- @moxxy/sdk@0.35.2
- @moxxy/core@0.35.2
- @moxxy/config@0.35.2
- @moxxy/channel-kit@0.35.2
- @moxxy/plugin-vault@0.35.2

## 0.35.1

### Patch Changes

- @moxxy/sdk@0.35.1
- @moxxy/core@0.35.1
- @moxxy/config@0.35.1
- @moxxy/channel-kit@0.35.1
- @moxxy/plugin-vault@0.35.1

## 0.35.0

### Patch Changes

- Updated dependencies [57f0810]
  - @moxxy/sdk@0.35.0
  - @moxxy/channel-kit@0.35.0
  - @moxxy/config@0.35.0
  - @moxxy/core@0.35.0
  - @moxxy/plugin-vault@0.35.0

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
  - @moxxy/core@0.34.0
  - @moxxy/sdk@0.34.0
  - @moxxy/config@0.34.0
  - @moxxy/channel-kit@0.34.0
  - @moxxy/plugin-vault@0.34.0

## 0.33.0

### Patch Changes

- Updated dependencies [b241085]
  - @moxxy/sdk@0.33.0
  - @moxxy/channel-kit@0.33.0
  - @moxxy/config@0.33.0
  - @moxxy/core@0.33.0
  - @moxxy/plugin-vault@0.33.0

## 0.32.0

### Patch Changes

- Updated dependencies [3b0c14a]
  - @moxxy/sdk@0.32.0
  - @moxxy/channel-kit@0.32.0
  - @moxxy/config@0.32.0
  - @moxxy/core@0.32.0
  - @moxxy/plugin-vault@0.32.0

## 0.31.0

### Patch Changes

- Updated dependencies [8bb26b1]
- Updated dependencies [43926ab]
  - @moxxy/sdk@0.31.0
  - @moxxy/channel-kit@0.31.0
  - @moxxy/config@0.31.0
  - @moxxy/core@0.31.0
  - @moxxy/plugin-vault@0.31.0

## 0.30.0

### Patch Changes

- Updated dependencies [c124a15]
  - @moxxy/sdk@0.30.0
  - @moxxy/channel-kit@0.30.0
  - @moxxy/config@0.30.0
  - @moxxy/core@0.30.0
  - @moxxy/plugin-vault@0.30.0

## 0.29.0

### Patch Changes

- 8ef529a: Replace non-null assertions (`x!`) and deep optional chains (`a?.b?.c`) in the
  channel plugins with guard clauses. Source sites that are impossible-by-construction
  now assert loudly via `assertDefined`/`invariant` from `@moxxy/sdk` instead of
  silently propagating `undefined`; inbound-message silent-drop gates are preserved
  exactly. No behavior change on the success path.
- Updated dependencies [d99087f]
- Updated dependencies [f360bf6]
  - @moxxy/sdk@0.29.0
  - @moxxy/channel-kit@0.29.0
  - @moxxy/config@0.29.0
  - @moxxy/core@0.29.0
  - @moxxy/plugin-vault@0.29.0

## 0.28.1

### Patch Changes

- Updated dependencies [6c0af71]
  - @moxxy/sdk@0.28.1
  - @moxxy/channel-kit@0.28.1
  - @moxxy/config@0.28.1
  - @moxxy/core@0.28.1
  - @moxxy/plugin-vault@0.28.1

## 0.28.0

### Patch Changes

- Updated dependencies [3e4b2b4]
- Updated dependencies [e4e2941]
  - @moxxy/sdk@0.28.0
  - @moxxy/channel-kit@0.28.0
  - @moxxy/config@0.28.0
  - @moxxy/core@0.28.0
  - @moxxy/plugin-vault@0.28.0

## 0.27.0

### Minor Changes

- 502acf0: Slim wave, final batches: the whisper STT pair, the Telegram + Slack
  channels, provider-admin and mcp move out of the CLI binary — all seeded
  into the desktop (voice, Settings panels and Apps→Channels keep working
  offline) and installable on demand everywhere else. `moxxy telegram` /
  `moxxy channels start slack` on a slim install print the exact install
  command instead of "unknown command". `@moxxy/config` flips public as the
  channels' dependency closure. The kernel is now the plan's target set: the
  TUI, built-in tools, default mode, context floors, vault, plugins-admin,
  commands, memory, the two OAuth providers, and the dormant daemons.

### Patch Changes

- 87aac6d: Declare honest `isolation` capability specs on the remaining admin and long-tail plugin tools (36 tools across 13 packages), completing the backfill that lets `security.requireDeclaration` be enabled.
- 5d6677d: New `@moxxy/channel-kit` package: shared channel-building machinery extracted from the Telegram and Slack channels (throttled send-once-then-edit FramePump, turnId-filtered turn running + single-flight TurnCoordinator, host-code and TOFU pairing state machines, env→vault secret resolution, audited allow-list permissions, and the inbound-webhook ingest HTTP scaffold + delivery dedupe cache). plugin-telegram and plugin-channel-slack are refactored onto it with no behavior change, so upcoming channels (Discord, WhatsApp, Signal) can be thin adapters.
- 81e6b68: Voice replies for the Telegram and Discord channels. When enabled with `/voice`, the channel synthesizes the final assistant reply through the session's active Synthesizer and sends it as a voice/audio message alongside the text.

  `@moxxy/channel-kit` gains the transport-agnostic pieces: `synthesizeReply` (TTS via `session.synthesizers.tryGetActive()` with markdown→speech cleanup), `ensureOggOpus` (passthrough or ffmpeg transcode, plain-audio fallback when ffmpeg is absent), `deliverVoiceReply`, and a shared `/voice` toggle resolver. The text reply always goes out first and every failure mode is a typed result, so a missing synthesizer, TTS error, or transcode failure never breaks the text answer. Messenger-specific delivery (grammy `sendVoice`/`sendAudio`, discord.js audio attachment) stays in each plugin.

- 3b27404: `moxxy onboard` — one guided command from a fresh install to a paired, always-on agent: provider wizard (skipped when configured) → messenger pick from the install catalog → version-pinned install + `moxxy.setup` fields → the channel's own pairing in a new pair-then-return mode (`EXIT_AFTER_PAIR_FLAG` in the SDK, honored by all five pair flows) → a `moxxy serve --all` background unit. Also: channel install hints are now derived from catalog `provides` (telegram/slack/web/http entries gained theirs), Telegram + Slack declare `moxxy.setup` token steps, the `service` catalog's serve unit actually starts channels (`--all`, matching its description), and service units survive Electron-as-node installs (`ELECTRON_RUN_AS_NODE=1` exported into the unit).
- Updated dependencies [87aac6d]
- Updated dependencies [03e5f87]
- Updated dependencies [5d6677d]
- Updated dependencies [81e6b68]
- Updated dependencies [e791484]
- Updated dependencies [49b1d73]
- Updated dependencies [6460cc6]
- Updated dependencies [3b27404]
- Updated dependencies [0b6f40e]
- Updated dependencies [2cff46b]
- Updated dependencies [e5ea7e6]
- Updated dependencies [2cef8e1]
- Updated dependencies [98f545c]
- Updated dependencies [ee2967d]
- Updated dependencies [2a35357]
- Updated dependencies [67a3387]
- Updated dependencies [b2a5fba]
- Updated dependencies [502acf0]
- Updated dependencies [be28d55]
  - @moxxy/config@0.27.0
  - @moxxy/core@0.27.0
  - @moxxy/plugin-vault@0.27.0
  - @moxxy/channel-kit@0.27.0
  - @moxxy/sdk@0.27.0

## 0.26.0

### Patch Changes

- Updated dependencies [8c70f3c]
- Updated dependencies [8c70f3c]
- Updated dependencies [ce56ef6]
  - @moxxy/sdk@0.26.0
  - @moxxy/core@0.26.0
  - @moxxy/config@0.26.0
  - @moxxy/plugin-vault@0.26.0

## 0.1.4

### Patch Changes

- @moxxy/sdk@0.25.0
- @moxxy/core@0.25.0
- @moxxy/config@0.25.0
- @moxxy/plugin-vault@0.0.38

## 0.1.3

### Patch Changes

- @moxxy/sdk@0.24.1
- @moxxy/core@0.24.1
- @moxxy/config@0.24.1
- @moxxy/plugin-vault@0.0.37

## 0.1.2

### Patch Changes

- Updated dependencies [f71c8bd]
  - @moxxy/sdk@0.24.0
  - @moxxy/config@0.24.0
  - @moxxy/core@0.24.0
  - @moxxy/plugin-vault@0.0.36

## 0.1.1

### Patch Changes

- Updated dependencies [aec6e0e]
  - @moxxy/sdk@0.23.0
  - @moxxy/config@0.23.0
  - @moxxy/core@0.23.0
  - @moxxy/plugin-vault@0.0.35

## 0.1.0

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

- b6c8405: Richer, tidier Telegram messages with first-class use of Telegram's formatting.

  - **Collapsible tool trace.** The per-turn tool-activity block stays open and
    live while the agent works, then folds into an expandable `🔧 N steps`
    blockquote on the final message — the reply leads with the answer and the
    step-by-step detail is one tap away.
  - **Detail-hiding Markdown extensions** the model can opt into: `~~strike~~`
    (`<s>`), `||spoiler||` (`<tg-spoiler>`), and GitHub/Obsidian-style callout
    boxes via `> [!type] Title`. A trailing `-` starts the box collapsed
    (`> [!details]- Raw logs`), `+` forces it open; `details`/`example`/`faq`
    collapse by default. A long plain `>` quote auto-collapses too.
  - The message splitter now closes/reopens `<blockquote expandable>` and
    hyphenated Telegram tags (`<tg-spoiler>`) across the 4096-char cut, so split
    messages stay valid HTML.
  - `telegram_send_message` (used by scheduled/one-off pushes) now renders its
    text with the same Markdown→Telegram formatting by default, with a plain-text
    fallback; pass an explicit `parseMode` to opt out and send verbatim.

### Patch Changes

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

- Updated dependencies [48542df]
- Updated dependencies [f980349]
- Updated dependencies [1dc1697]
- Updated dependencies [069cd0e]
  - @moxxy/sdk@0.22.0
  - @moxxy/config@0.22.0
  - @moxxy/core@0.22.0
  - @moxxy/plugin-vault@0.0.34

## 0.0.38

### Patch Changes

- @moxxy/sdk@0.21.1
- @moxxy/core@0.21.1
- @moxxy/config@0.21.1
- @moxxy/plugin-vault@0.0.33

## 0.0.37

### Patch Changes

- Updated dependencies [074f845]
- Updated dependencies [3a4b604]
  - @moxxy/sdk@0.21.0
  - @moxxy/core@0.21.0
  - @moxxy/config@0.21.0
  - @moxxy/plugin-vault@0.0.32

## 0.0.36

### Patch Changes

- Updated dependencies [2ccd62e]
- Updated dependencies [9bff8a1]
- Updated dependencies [497e9a1]
- Updated dependencies [bddaa83]
- Updated dependencies [e3491a9]
- Updated dependencies [5c1c334]
- Updated dependencies [238e434]
- Updated dependencies [2ccd62e]
  - @moxxy/sdk@0.20.0
  - @moxxy/core@0.7.0
  - @moxxy/config@0.2.0
  - @moxxy/plugin-vault@0.0.31

## 0.0.35

### Patch Changes

- Updated dependencies [08f927a]
  - @moxxy/sdk@0.19.0
  - @moxxy/core@0.6.3
  - @moxxy/plugin-vault@0.0.30

## 0.0.34

### Patch Changes

- Updated dependencies [e4fe785]
  - @moxxy/sdk@0.18.0
  - @moxxy/core@0.6.2
  - @moxxy/plugin-vault@0.0.29

## 0.0.33

### Patch Changes

- Updated dependencies [0d6df6e]
  - @moxxy/sdk@0.17.0
  - @moxxy/core@0.6.1
  - @moxxy/plugin-vault@0.0.28

## 0.0.32

### Patch Changes

- Updated dependencies [3862cb2]
  - @moxxy/core@0.6.0

## 0.0.31

### Patch Changes

- Updated dependencies [648c966]
  - @moxxy/sdk@0.16.1
  - @moxxy/core@0.5.4
  - @moxxy/plugin-vault@0.0.27

## 0.0.30

### Patch Changes

- Updated dependencies [b19d401]
  - @moxxy/sdk@0.16.0
  - @moxxy/core@0.5.3
  - @moxxy/plugin-vault@0.0.26

## 0.0.29

### Patch Changes

- Updated dependencies [92fecb8]
  - @moxxy/sdk@0.15.2
  - @moxxy/core@0.5.2
  - @moxxy/plugin-vault@0.0.25

## 0.0.28

### Patch Changes

- Updated dependencies [e762d40]
  - @moxxy/sdk@0.15.1
  - @moxxy/core@0.5.1
  - @moxxy/plugin-vault@0.0.24

## 0.0.27

### Patch Changes

- Updated dependencies [4bdd6f8]
  - @moxxy/core@0.5.0

## 0.0.26

### Patch Changes

- Updated dependencies [0870222]
  - @moxxy/core@0.4.0

## 0.0.25

### Patch Changes

- Updated dependencies [6c48c28]
  - @moxxy/core@0.3.0

## 0.0.24

### Patch Changes

- Updated dependencies [cbf115b]
  - @moxxy/sdk@0.15.0
  - @moxxy/core@0.2.9
  - @moxxy/plugin-vault@0.0.23

## 0.0.23

### Patch Changes

- Updated dependencies [50a5b38]
- Updated dependencies [50a5b38]
- Updated dependencies [50a5b38]
  - @moxxy/sdk@0.14.5
  - @moxxy/core@0.2.8
  - @moxxy/plugin-vault@0.0.22

## 0.0.22

### Patch Changes

- Updated dependencies [897a1fc]
- Updated dependencies [897a1fc]
  - @moxxy/plugin-vault@0.0.21
  - @moxxy/sdk@0.14.4
  - @moxxy/core@0.2.7

## 0.0.21

### Patch Changes

- Updated dependencies [5f20dab]
  - @moxxy/sdk@0.14.3
  - @moxxy/core@0.2.6
  - @moxxy/plugin-vault@0.0.20

## 0.0.20

### Patch Changes

- Updated dependencies [091ef41]
  - @moxxy/sdk@0.14.2
  - @moxxy/core@0.2.5
  - @moxxy/plugin-vault@0.0.19

## 0.0.19

### Patch Changes

- Updated dependencies [640d036]
  - @moxxy/sdk@0.14.1
  - @moxxy/core@0.2.4
  - @moxxy/plugin-vault@0.0.18

## 0.0.18

### Patch Changes

- Updated dependencies [e1fb6a6]
- Updated dependencies [e1fb6a6]
  - @moxxy/sdk@0.14.0
  - @moxxy/core@0.2.3
  - @moxxy/plugin-vault@0.0.17

## 0.0.17

### Patch Changes

- Updated dependencies [89ad994]
  - @moxxy/sdk@0.13.0
  - @moxxy/core@0.2.2
  - @moxxy/plugin-vault@0.0.16

## 0.0.16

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
  - @moxxy/core@0.2.1
  - @moxxy/plugin-vault@0.0.15

## 0.0.15

### Patch Changes

- Updated dependencies [aacdf1d]
  - @moxxy/sdk@0.11.0
  - @moxxy/core@0.2.0
  - @moxxy/plugin-vault@0.0.14

## 0.0.14

### Patch Changes

- Updated dependencies [4c594d8]
  - @moxxy/core@0.1.0

## 0.0.13

### Patch Changes

- Updated dependencies [2796066]
  - @moxxy/sdk@0.10.0
  - @moxxy/core@0.0.13
  - @moxxy/plugin-vault@0.0.13

## 0.0.12

### Patch Changes

- Updated dependencies [1e4ed09]
- Updated dependencies [4a8ec5d]
- Updated dependencies [6afc4c0]
  - @moxxy/sdk@0.9.0
  - @moxxy/plugin-vault@0.0.12
  - @moxxy/core@0.0.12

## 0.0.11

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

- cf2f651: Security: four audit leftovers (A43–A46). MCP server credentials now support `${vault:NAME}` placeholders in env/header values, resolved only at connect time (the persisted mcp.json and the model-visible tool args keep the placeholder; `mcp_add_server`/`mcp_test_server` instruct vault-first). Agent-view URLs are scheme-allow-listed (`https`/`http`/`mailto`/`tel` + relative; `data:image/*` for img src only) at BOTH walls: a canonical `isSafeViewUrl` in the sdk enforced by `parseView` and `validateDoc`, and a render-time re-check in the web frontend that neutralizes `javascript:`/`data:text` hrefs and srcs. `web_fetch` closes its DNS-rebinding TOCTOU by pinning every hop's connection to the SSRF-guard-vetted addresses via an undici dispatcher with a fixed lookup (SNI/cert validation intact). Telegram inline-keyboard callbacks now enforce the same pairing authorization gate as text/voice messages.
- Updated dependencies [cf2f651]
- Updated dependencies [cf2f651]
- Updated dependencies [cf2f651]
- Updated dependencies [cf2f651]
  - @moxxy/sdk@0.8.1
  - @moxxy/core@0.0.11
  - @moxxy/plugin-vault@0.0.11

## 0.0.10

### Patch Changes

- f3c798f: `/new` now truly resets the session everywhere (audit A10). New `session.reset` runner RPC (protocol v3) + optional `SessionLike.reset()` capability: the runner aborts in-flight turns and clears its authoritative event log; the log's new `EventLog.onClear` listeners broadcast a `session.reset` notification so every attached mirror clears in lockstep (re-arming seq-0 ingest instead of silently rejecting all further events) and truncate the persisted session JSONL so wiped history can't resurrect on `--resume` — fixing the same resurrection bug for local `/new`. The TUI and Telegram `/new` paths call `reset()` (falling back to `log.clear()` when the capability is absent) and report an error instead of claiming "history cleared" when the reset RPC fails.
- Updated dependencies [0326fb0]
- Updated dependencies [2e4bc37]
- Updated dependencies [05d643a]
- Updated dependencies [f3c798f]
- Updated dependencies [0326fb0]
  - @moxxy/core@0.0.10
  - @moxxy/sdk@0.8.0
  - @moxxy/plugin-vault@0.0.10

## 0.0.9

### Patch Changes

- Updated dependencies [85f9b91]
  - @moxxy/sdk@0.7.0
  - @moxxy/core@0.0.9
  - @moxxy/plugin-vault@0.0.9

## 0.0.8

### Patch Changes

- Updated dependencies [eac83e5]
  - @moxxy/sdk@0.6.0
  - @moxxy/core@0.0.8
  - @moxxy/plugin-vault@0.0.8

## 0.0.7

### Patch Changes

- Updated dependencies [b928391]
  - @moxxy/sdk@0.5.1
  - @moxxy/core@0.0.7
  - @moxxy/plugin-vault@0.0.7

## 0.0.6

### Patch Changes

- Updated dependencies [ad26425]
- Updated dependencies [e64aa0e]
  - @moxxy/sdk@0.5.0
  - @moxxy/core@0.0.6
  - @moxxy/plugin-vault@0.0.6

## 0.0.5

### Patch Changes

- Updated dependencies [b014c3a]
  - @moxxy/sdk@0.4.0
  - @moxxy/core@0.0.5
  - @moxxy/plugin-vault@0.0.5

## 0.0.4

### Patch Changes

- Updated dependencies [d362a6b]
  - @moxxy/sdk@0.3.0
  - @moxxy/core@0.0.4
  - @moxxy/plugin-vault@0.0.4

## 0.0.3

### Patch Changes

- Updated dependencies [0afd61d]
  - @moxxy/sdk@0.2.0
  - @moxxy/core@0.0.3
  - @moxxy/plugin-vault@0.0.3

## 0.0.2

### Patch Changes

- Updated dependencies [93d9a2d]
  - @moxxy/sdk@0.1.3
  - @moxxy/core@0.0.2
  - @moxxy/plugin-vault@0.0.2

## 0.0.1

### Patch Changes

- Updated dependencies [c4352f9]
  - @moxxy/sdk@0.1.0
  - @moxxy/core@0.0.1
  - @moxxy/plugin-vault@0.0.1
