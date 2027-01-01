# @moxxy/client-core

## 0.18.2

### Patch Changes

- Updated dependencies [cd916ea]
- Updated dependencies [9712c69]
- Updated dependencies [a8eb123]
- Updated dependencies [07235a8]
  - @moxxy/sdk@0.56.0
  - @moxxy/chat-model@0.5.26
  - @moxxy/desktop-ipc-contract@0.18.18
  - @moxxy/workflows-builder@0.1.84

## 0.18.1

### Patch Changes

- 54efba6: Media opens at once, however many large pictures a chat has: small copies are made in the background, and a clicked picture shows right away and sharpens a moment later. Pictures a message shows from your computer appear in the chat, one on the web is a link that opens it, and chats with large pictures open faster.

  For plugin authors: `isWorkingScreenshot` and `WORKING_RETENTION` are now in `@moxxy/sdk/tool-display` too, for code that runs in a browser.

- Updated dependencies [54efba6]
  - @moxxy/sdk@0.55.1
  - @moxxy/desktop-ipc-contract@0.18.17
  - @moxxy/chat-model@0.5.25
  - @moxxy/workflows-builder@0.1.83

## 0.18.0

### Minor Changes

- a7af989: Unsent text and files stay with their chat, in the main window and in the Mini Chat. A message waiting in the queue can be edited together with its files.

### Patch Changes

- a7af989: The app, its chats and the terminal open sooner. You can write while a chat starts, and the message goes out by itself when the chat is ready.

  For plugin authors: `loadOnce` from `@moxxy/sdk` loads a library on first use. `startSkillDiscovery` from `@moxxy/core` begins with the skill folders it knows and takes the plugins' folders later. Plugins stay separate packages, imports stay the same, and browser and mobile builds still get the separate files.

- a7af989: The Agents pane shows what the background commands of Claude, Codex and OpenCode 2 print while they run, and you can stop them there.
- Updated dependencies [a7af989]
- Updated dependencies [a7af989]
- Updated dependencies [a7af989]
- Updated dependencies [a7af989]
- Updated dependencies [658f3ef]
- Updated dependencies [a7af989]
  - @moxxy/sdk@0.55.0
  - @moxxy/chat-model@0.5.24
  - @moxxy/desktop-ipc-contract@0.18.16
  - @moxxy/workflows-builder@0.1.82

## 0.17.16

### Patch Changes

- Updated dependencies [a82e594]
  - @moxxy/sdk@0.54.1
  - @moxxy/chat-model@0.5.23
  - @moxxy/desktop-ipc-contract@0.18.15
  - @moxxy/workflows-builder@0.1.81

## 0.17.15

### Patch Changes

- Updated dependencies [f5af1a3]
- Updated dependencies [8210cb3]
  - @moxxy/sdk@0.54.0
  - @moxxy/chat-model@0.5.22
  - @moxxy/desktop-ipc-contract@0.18.14
  - @moxxy/workflows-builder@0.1.80

## 0.17.14

### Patch Changes

- @moxxy/sdk@0.53.1
- @moxxy/chat-model@0.5.21
- @moxxy/desktop-ipc-contract@0.18.13
- @moxxy/workflows-builder@0.1.79

## 0.17.13

### Patch Changes

- fc849b4: Connect Google Antigravity with a Google account, see the active model and use Moxxy tools and parallel subagents in a resumable chat. Clear account models on sign-out, show when a subagent was stopped and offer Update only for supported installations. Keep the indicator at 100% when Google refuses a request before the usage report catches up.
- Updated dependencies [8040fdd]
  - @moxxy/sdk@0.53.0
  - @moxxy/chat-model@0.5.20
  - @moxxy/desktop-ipc-contract@0.18.12
  - @moxxy/workflows-builder@0.1.78

## 0.17.12

### Patch Changes

- Updated dependencies [7311945]
- Updated dependencies [0c5189b]
- Updated dependencies [9769ca1]
  - @moxxy/sdk@0.52.0
  - @moxxy/chat-model@0.5.19
  - @moxxy/desktop-ipc-contract@0.18.11
  - @moxxy/workflows-builder@0.1.77

## 0.17.11

### Patch Changes

- Updated dependencies [31d5aa3]
- Updated dependencies [e3b63ab]
- Updated dependencies [f31e2fc]
  - @moxxy/sdk@0.51.0
  - @moxxy/chat-model@0.5.18
  - @moxxy/desktop-ipc-contract@0.18.10
  - @moxxy/workflows-builder@0.1.76

## 0.17.10

### Patch Changes

- @moxxy/sdk@0.50.5
- @moxxy/chat-model@0.5.17
- @moxxy/desktop-ipc-contract@0.18.9
- @moxxy/workflows-builder@0.1.75

## 0.17.9

### Patch Changes

- 2e01431: Show markup agents write for their own apps as its meaning on every surface, whichever agent wrote it: a file cited with `:codex-file-citation{…}` is a link named after the file in the desktop, its path in the terminal, messengers and Copy, and its name when read aloud; a finished browser task shows its title; an OpenAI web search citation marker is dropped. A chat link to a line in a file opens the file. Older history starts loading four screens before the top, and pages start at a turn boundary when possible. Image attachments reserve their thumbnail space while loading. Plan cards keep their identity as earlier updates load. Completed commentary stays in the work details across plan cards. A window reloaded while an answer is written shows the whole answer instead of only what arrives after the reload.
- Updated dependencies [f5fc936]
- Updated dependencies [2e01431]
  - @moxxy/sdk@0.50.4
  - @moxxy/chat-model@0.5.16
  - @moxxy/desktop-ipc-contract@0.18.8
  - @moxxy/workflows-builder@0.1.74

## 0.17.8

### Patch Changes

- c7b2daa: Fix chat scrolling since the activity row change:

  - Scrolling up loads the whole history again. A page of older history landing inside one long turn only grew its folded row, so the chat stopped asking for more; it now keeps loading while you are at the top.
  - While an agent works, what it writes stays in view in order instead of jumping into the folded activity row; the steps between its words still fold.
  - The chat follows the newest text until you scroll up, however much arrives at once, and stays put while you read. The jump-to-latest arrow, sending a message or scrolling back to the end follows again, and a reopened chat starts at the end of its last message.

## 0.17.7

### Patch Changes

- Updated dependencies [7705890]
  - @moxxy/sdk@0.50.3
  - @moxxy/chat-model@0.5.15
  - @moxxy/desktop-ipc-contract@0.18.7
  - @moxxy/workflows-builder@0.1.73

## 0.17.6

### Patch Changes

- @moxxy/sdk@0.50.2
- @moxxy/chat-model@0.5.14
- @moxxy/desktop-ipc-contract@0.18.6
- @moxxy/workflows-builder@0.1.72

## 0.17.5

### Patch Changes

- @moxxy/sdk@0.50.1
- @moxxy/chat-model@0.5.13
- @moxxy/desktop-ipc-contract@0.18.5
- @moxxy/workflows-builder@0.1.71

## 0.17.4

### Patch Changes

- Updated dependencies [43fd195]
  - @moxxy/desktop-ipc-contract@0.18.4

## 0.17.3

### Patch Changes

- Updated dependencies [13507cf]
  - @moxxy/sdk@0.50.0
  - @moxxy/chat-model@0.5.12
  - @moxxy/desktop-ipc-contract@0.18.3
  - @moxxy/workflows-builder@0.1.70

## 0.17.2

### Patch Changes

- @moxxy/sdk@0.49.2
- @moxxy/chat-model@0.5.11
- @moxxy/desktop-ipc-contract@0.18.2
- @moxxy/workflows-builder@0.1.69

## 0.17.1

### Patch Changes

- Updated dependencies [15bc6b1]
  - @moxxy/sdk@0.49.1
  - @moxxy/chat-model@0.5.10
  - @moxxy/desktop-ipc-contract@0.18.1
  - @moxxy/workflows-builder@0.1.68

## 0.17.0

### Minor Changes

- ee0e285: Settings → Providers: one "Check for updates" button now sits on the "SDK · OAuth login" heading instead of hiding in each agent's menu, and the agents are checked again on their own when a sign-in from Settings ends and when you come back to the window (at most every 30 seconds), so a sign-in done in a terminal shows without a click. A signed-in agent's menu has "Sign out", which asks first and then signs Claude, Codex or OpenCode out the same way the terminal does (`provider.logout` runs `moxxy login logout <provider>`). In the chat list, a run that waits on you for an approval or a question says "Needs you" beside its name, with an amber dot on its avatar, so it no longer looks the same as a finished one.

  Signing out first ends the agent's live sessions on every runner (runner protocol v34, `provider.closeAgentSessions`, backed by the new `agentCli.closeSessions` hook and `AgentSessionPool.endAll`): a running `codex app-server` holds the account and wrote it back after `codex logout`, so the agent stayed signed in. A sign-out waits while a turn runs.

### Patch Changes

- 69b8c5f: First run no longer flashes a "Step 2 of 2" line while the runtime is set up in the background. A step that starts to apply behind the one a person is on is not counted, so the form stays still and a click lands where it was aimed.
- Updated dependencies [ee0e285]
- Updated dependencies [2a163eb]
  - @moxxy/desktop-ipc-contract@0.18.0
  - @moxxy/sdk@0.49.0
  - @moxxy/chat-model@0.5.9
  - @moxxy/workflows-builder@0.1.67

## 0.16.4

### Patch Changes

- @moxxy/sdk@0.48.4
- @moxxy/chat-model@0.5.8
- @moxxy/desktop-ipc-contract@0.17.4
- @moxxy/workflows-builder@0.1.66

## 0.16.3

### Patch Changes

- Updated dependencies [757d4d0]
- Updated dependencies [98ecfa5]
  - @moxxy/sdk@0.48.3
  - @moxxy/chat-model@0.5.7
  - @moxxy/desktop-ipc-contract@0.17.3
  - @moxxy/workflows-builder@0.1.65

## 0.16.2

### Patch Changes

- @moxxy/sdk@0.48.2
- @moxxy/chat-model@0.5.6
- @moxxy/desktop-ipc-contract@0.17.2
- @moxxy/workflows-builder@0.1.64

## 0.16.1

### Patch Changes

- 56c1c6f: Telegram and Discord voice replies, Discord voice calls and the terminal's read aloud now speak a reply the way the desktop does: a table row by row, an address as a link to its site, and a code block as "(code block)" (left out entirely in a Discord voice call, as in Voice Mode). The text cleanup now lives in one place, `@moxxy/chat-model`, for every surface.
- b09c7b3: Read aloud and Voice Mode read a table row by row, each value with the name of its column ("Claude: Wynik 9 z 9."), instead of all its cells in one run. A web address is no longer read out or broken into pieces at its dots: a link is said as a link to its site ("link do strony github"), a bare domain as the site's name, and a link with its own text by that text.
- a12f70b: Read aloud, Voice Mode and the channel voice replies also read a table written without the pipes at its edges (`Agent | Wynik` over `--- | ---`) row by row. A line of dashes under every column is what makes a table, so a sentence with a pipe in it is still read as a sentence.
- e7854f6: Read aloud no longer stalls for seconds on a reply built to be slow, such as a long run of spaces in a table, commas after a link, unclosed brackets or a long path. Every check that prepares text for speech now takes time in step with the length of the text.
- Updated dependencies [a12f70b]
- Updated dependencies [e7854f6]
  - @moxxy/chat-model@0.5.5
  - @moxxy/sdk@0.48.1
  - @moxxy/desktop-ipc-contract@0.17.1
  - @moxxy/workflows-builder@0.1.63

## 0.16.0

### Minor Changes

- 725ad81: Settings → Voice is now one page: the Voice Mode engine, the dictation models (Parakeet, Whisper turbo, OpenAI) and the voices that read replies aloud, each with a line on what sets it apart. Parakeet and Whisper turbo download from their row only when someone asks for them. A saved `local-piper` choice moves to `local-supertonic` on its own, and the local-voice names in the IPC and client APIs no longer mention an engine.

### Patch Changes

- c3270fa: The local voice now says VS Code, Node.js, file names such as `tsconfig.json`, and pairs such as CI/CD the way people do. It no longer reads CI or CV after a capitalized word as Roman numerals. CI/CD, TCP/IP, and/or and i/lub no longer vanish before speech as if they were file paths.
- Updated dependencies [725ad81]
  - @moxxy/desktop-ipc-contract@0.17.0
  - @moxxy/chat-model@0.5.4
  - @moxxy/sdk@0.48.0
  - @moxxy/workflows-builder@0.1.62

## 0.15.1

### Patch Changes

- Updated dependencies [89457c4]
  - @moxxy/sdk@0.47.1
  - @moxxy/chat-model@0.5.3
  - @moxxy/desktop-ipc-contract@0.16.1
  - @moxxy/workflows-builder@0.1.61

## 0.15.0

### Minor Changes

- 3879896: Create schedules from the desktop. Automations → Schedules has a New schedule button that opens a form: what Moxxy should do, how often (every few minutes or hours, every day, weekdays, every week, once, or a cron), optionally between two dates, a name filled in from the prompt and the chat it runs in. It says in one sentence what will happen, points at what is missing under each field, and never saves a schedule that could not run. The screen itself is redrawn as cards in the Settings look instead of a table: each schedule says its repeat in words ("Every 30 minutes"), then its window, next and last run; a schedule can be deleted (after a confirmation), and the list refreshes itself every 30 seconds.

  Behind it: the new `scheduler.create` IPC command, checked in the host by `scheduleDraftProblem`, the scheduler's shared rules for a new schedule (`@moxxy/plugin-scheduler`); `useScheduler` gains `create` and an optional `refreshEveryMs`, and keeps one list for the whole window, so the Automations sidebar no longer misses a schedule created, paused or deleted on the screen; `Modal` takes a `className`.

  Fixed: a running Moxxy no longer misses schedules created, paused or deleted by the desktop or `moxxy schedule`, and no longer writes its old copy back over them. Each process kept its first read of `schedules.json` for good; the store now reads the file again before every read and every change (`sharedWithOtherProcesses` in `createJsonFileStore`).

### Patch Changes

- Updated dependencies [1e49040]
- Updated dependencies [5f83fb5]
- Updated dependencies [ded9828]
- Updated dependencies [3879896]
- Updated dependencies [24bd7f3]
  - @moxxy/sdk@0.47.0
  - @moxxy/desktop-ipc-contract@0.16.0
  - @moxxy/chat-model@0.5.2
  - @moxxy/workflows-builder@0.1.60

## 0.14.1

### Patch Changes

- Updated dependencies [546836d]
  - @moxxy/sdk@0.46.0
  - @moxxy/chat-model@0.5.1
  - @moxxy/desktop-ipc-contract@0.15.1
  - @moxxy/workflows-builder@0.1.59

## 0.14.0

### Minor Changes

- 332e4c2: Collaborative mode is gone. The desktop no longer has a Collaborate tab, the terminal no longer has `/collab`, and the CLI no longer has the internal `moxxy collab` and `moxxy agent` commands. The `@moxxy/mode-collaborative` and `@moxxy/plugin-collab` packages are no longer bundled and were removed from the repo and from the install catalog. The `collab.*` desktop IPC commands and events and the `CollabRunSummary` type were removed, along with `CollaborationBlock` and its views in `@moxxy/chat-model`. Collaboration events in old saved runs are no longer shown.

### Patch Changes

- a8e8418: Claude Agent: the times Claude sets itself to come back (ScheduleWakeup, `/loop`, CronCreate) show above the message box ("Back at 22:59 · in 3 min") and under "Scheduled" in the Agents pane, read from Claude's own list (`SessionInfo.scheduledWakeups`, runner protocol 31); the turn it comes back in reads "Scheduled check-in". The Agents pane and the background line are drawn with the app's own pieces, and the desktop's close, warning, check, fit and broadcast marks are icons rather than text glyphs. The cron parser moved to `@moxxy/sdk/cron`.
- 290cba7: A finished turn's work folds into one line over the answer in the desktop conversation: "Worked for 4m 12s · 12 steps", opening to every step as it was drawn. The agent's comments along the way, its thoughts, tool runs and diffs no longer stretch the conversation; the person's messages, errors, "Stopped", notes, answered questions, the list of steps, a mode's card and the turn's last message stay in view, and the turn still going stays open. The grouping is `groupWorkNodes` in `@moxxy/client-core` (with the `WorkNode` row and `keyOfNode`), so other surfaces can draw the same.
- d2de3a1: A question the agent asks can no longer leave the conversation stuck.

  - A question Codex asks while it works is shown at once instead of when its turn ends. An answer given while Codex works goes into its running turn. When Codex finishes without the answer, the question closes with the note that Codex went on. When Codex ends its turn on the question (plan mode), it still waits for the answer as before.
  - A new message from the person closes any question an earlier turn still waits on, so that turn ends and the new message runs. A message an agent or a trigger started does not.
  - An open question stays on screen while any turn runs, not only while the turn that asked it runs.
  - The question card on Telegram and Discord says why a question closed: the agent went on, or a new message was sent.
  - Desktop and terminal history keep the reason a question closed without an answer. A new message interrupts a Codex turn blocked on native user input before that turn can keep waiting on an empty answer.
  - `@moxxy/sdk`: `QuestionAsker` callers can pass `{ signal }` to `ModeContext.ask` and `AgentStepHost.ask`; aborting it with `QUESTION_CLOSED_AGENT_WENT_ON` closes the question with that note. A dismissed `QuestionOutcome` and the `question_resolved` record carry an optional `note`. New exports: `QUESTION_CLOSED_AGENT_WENT_ON`, `QUESTION_CLOSED_NEW_MESSAGE`, `questionCloseNote`, `QuestionCloseNote`, `QuestionAskOptions`.

- 191a5b4: The mobile app is gone, and with it everything that existed only to pair a phone. The desktop no longer has a Mobile place in its menu or search, and no longer starts a WebSocket bridge (the `MOXXY_WS_*` variables do nothing now). The CLI no longer has `moxxy mobile`, the `MOXXY_MOBILE_*` variables or the enterprise profile's `channels.mobile` lock. The `@moxxy/plugin-channel-mobile`, `@moxxy/ipc-server-ws` and `@moxxy/client-transport-ws` packages, the `mobileGateway.*` desktop IPC commands and event, the `mobileGatewayEnabled` preference and `useMobileGateway` were removed. Conversations started from the phone still show in the desktop history, and a preferences file that still names the gateway still loads.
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
- Updated dependencies [05fc1e7]
- Updated dependencies [d118b03]
- Updated dependencies [2160501]
- Updated dependencies [2b9c87f]
- Updated dependencies [332e4c2]
- Updated dependencies [191a5b4]
- Updated dependencies [a06de31]
- Updated dependencies [066a949]
- Updated dependencies [fa44b8c]
  - @moxxy/sdk@0.45.0
  - @moxxy/chat-model@0.5.0
  - @moxxy/desktop-ipc-contract@0.15.0
  - @moxxy/workflows-builder@0.1.58

## 0.13.35

### Patch Changes

- Updated dependencies [d70839e]
  - @moxxy/sdk@0.44.0
  - @moxxy/chat-model@0.4.17
  - @moxxy/desktop-ipc-contract@0.14.31
  - @moxxy/workflows-builder@0.1.57

## 0.13.34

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
  - @moxxy/chat-model@0.4.16
  - @moxxy/desktop-ipc-contract@0.14.30
  - @moxxy/workflows-builder@0.1.56

## 0.13.33

### Patch Changes

- @moxxy/sdk@0.42.1
- @moxxy/chat-model@0.4.15
- @moxxy/desktop-ipc-contract@0.14.29
- @moxxy/workflows-builder@0.1.55

## 0.13.32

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
  - @moxxy/chat-model@0.4.14
  - @moxxy/desktop-ipc-contract@0.14.28
  - @moxxy/workflows-builder@0.1.54

## 0.13.31

### Patch Changes

- Updated dependencies [6fefc59]
  - @moxxy/sdk@0.41.3
  - @moxxy/chat-model@0.4.13
  - @moxxy/desktop-ipc-contract@0.14.27
  - @moxxy/workflows-builder@0.1.53

## 0.13.30

### Patch Changes

- @moxxy/sdk@0.41.2
- @moxxy/chat-model@0.4.12
- @moxxy/desktop-ipc-contract@0.14.26
- @moxxy/workflows-builder@0.1.52

## 0.13.29

### Patch Changes

- @moxxy/sdk@0.41.1
- @moxxy/chat-model@0.4.11
- @moxxy/desktop-ipc-contract@0.14.25
- @moxxy/workflows-builder@0.1.51

## 0.13.28

### Patch Changes

- Updated dependencies [9039517]
- Updated dependencies [c6ee82d]
- Updated dependencies [b01809e]
- Updated dependencies [46136ab]
- Updated dependencies [f13cda7]
- Updated dependencies [ba473d9]
  - @moxxy/sdk@0.41.0
  - @moxxy/chat-model@0.4.10
  - @moxxy/desktop-ipc-contract@0.14.24
  - @moxxy/workflows-builder@0.1.50

## 0.13.27

### Patch Changes

- Updated dependencies [7e47604]
  - @moxxy/sdk@0.40.0
  - @moxxy/chat-model@0.4.9
  - @moxxy/desktop-ipc-contract@0.14.23
  - @moxxy/workflows-builder@0.1.49

## 0.13.26

### Patch Changes

- Updated dependencies [1d983d9]
  - @moxxy/sdk@0.39.0
  - @moxxy/chat-model@0.4.8
  - @moxxy/desktop-ipc-contract@0.14.22
  - @moxxy/workflows-builder@0.1.48

## 0.13.25

### Patch Changes

- Updated dependencies [971fd32]
  - @moxxy/sdk@0.38.0
  - @moxxy/chat-model@0.4.7
  - @moxxy/desktop-ipc-contract@0.14.21
  - @moxxy/workflows-builder@0.1.47

## 0.13.24

### Patch Changes

- Updated dependencies [84dd2c5]
  - @moxxy/sdk@0.37.2
  - @moxxy/chat-model@0.4.6
  - @moxxy/desktop-ipc-contract@0.14.20
  - @moxxy/workflows-builder@0.1.46

## 0.13.23

### Patch Changes

- Updated dependencies [e80b9d6]
- Updated dependencies [abd9482]
- Updated dependencies [5e4ca9f]
  - @moxxy/sdk@0.37.1
  - @moxxy/chat-model@0.4.5
  - @moxxy/desktop-ipc-contract@0.14.19
  - @moxxy/workflows-builder@0.1.45

## 0.13.22

### Patch Changes

- Updated dependencies [78938f8]
  - @moxxy/sdk@0.37.0
  - @moxxy/chat-model@0.4.4
  - @moxxy/desktop-ipc-contract@0.14.18
  - @moxxy/workflows-builder@0.1.44

## 0.13.21

### Patch Changes

- @moxxy/sdk@0.36.1
- @moxxy/chat-model@0.4.3
- @moxxy/desktop-ipc-contract@0.14.17
- @moxxy/workflows-builder@0.1.43

## 0.13.20

### Patch Changes

- Updated dependencies [bc7844e]
  - @moxxy/sdk@0.36.0
  - @moxxy/chat-model@0.4.2
  - @moxxy/desktop-ipc-contract@0.14.16
  - @moxxy/workflows-builder@0.1.42

## 0.13.19

### Patch Changes

- @moxxy/sdk@0.35.4
- @moxxy/chat-model@0.4.1
- @moxxy/desktop-ipc-contract@0.14.15
- @moxxy/workflows-builder@0.1.41

## 0.13.18

### Patch Changes

- Updated dependencies [c49ab14]
  - @moxxy/chat-model@0.4.0
  - @moxxy/sdk@0.35.3
  - @moxxy/desktop-ipc-contract@0.14.14
  - @moxxy/workflows-builder@0.1.40

## 0.13.17

### Patch Changes

- @moxxy/sdk@0.35.2
- @moxxy/chat-model@0.3.28
- @moxxy/desktop-ipc-contract@0.14.13
- @moxxy/workflows-builder@0.1.39

## 0.13.16

### Patch Changes

- @moxxy/sdk@0.35.1
- @moxxy/chat-model@0.3.27
- @moxxy/desktop-ipc-contract@0.14.12
- @moxxy/workflows-builder@0.1.38

## 0.13.15

### Patch Changes

- Updated dependencies [57f0810]
  - @moxxy/sdk@0.35.0
  - @moxxy/chat-model@0.3.26
  - @moxxy/desktop-ipc-contract@0.14.11
  - @moxxy/workflows-builder@0.1.37

## 0.13.14

### Patch Changes

- 06e81f8: Add `ToolDef.icon` and `tui.density`.

  **Tool icons.** A surface could only guess a tool's icon from its NAME, via a heuristic that recognised the handful of built-ins it was written against, so every plugin-contributed tool drew the same wrench with no way for its author to say otherwise. Tools now declare `icon`, the session snapshot carries it, and the desktop renders the declared choice with the old heuristic kept as a fallback.

  The vocabulary is closed (`ToolIcon`) rather than a free string: surfaces render wildly differently, and a name no surface owns would fall back everywhere, making the field decorative. A fixed set means each surface maps it exhaustively, and the desktop's map is typed as a total `Record` so adding a member fails to compile instead of silently drawing a wrench. That fired during development, when `copy` was rejected and `clipboard` was added deliberately.

  The desktop reads the map from one `session.info` fetch held in context, because a transcript can hold hundreds of tool rows and a fetching hook per row would mean hundreds of identical IPC calls per screen.

  **Transcript density.** `tui.density: comfortable | compact` sits next to `tui.theme` and `tui.hints`, and is togglable from `/settings`. `compact` drops the blank line between transcript entries, which is what a short split pane needs: on 24 rows, half the screen is otherwise separator. Default is unchanged. All 18 separators across the chat components route through one helper, with a test that fails naming any component that hardcodes one again, since a single stray separator would make compact look half-broken rather than absent.

  Also hardens `useActionCatalog`: `api()` throws synchronously when no transport is configured, which the hook's promise `.catch` could not see. Unguarded that escaped the effect and took down whatever rendered the consumer, so a component that merely enriched its output made a configured transport a hard requirement for rendering. It now degrades to the `loaded: false` state it already models.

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
  - @moxxy/chat-model@0.3.25
  - @moxxy/desktop-ipc-contract@0.14.10
  - @moxxy/workflows-builder@0.1.36

## 0.13.13

### Patch Changes

- Updated dependencies [b241085]
  - @moxxy/sdk@0.33.0
  - @moxxy/chat-model@0.3.24
  - @moxxy/desktop-ipc-contract@0.14.9
  - @moxxy/workflows-builder@0.1.35

## 0.13.12

### Patch Changes

- Updated dependencies [3b0c14a]
  - @moxxy/sdk@0.32.0
  - @moxxy/chat-model@0.3.23
  - @moxxy/desktop-ipc-contract@0.14.8
  - @moxxy/workflows-builder@0.1.34

## 0.13.11

### Patch Changes

- Updated dependencies [8bb26b1]
- Updated dependencies [43926ab]
  - @moxxy/sdk@0.31.0
  - @moxxy/chat-model@0.3.22
  - @moxxy/desktop-ipc-contract@0.14.7
  - @moxxy/workflows-builder@0.1.33

## 0.13.10

### Patch Changes

- Updated dependencies [c124a15]
  - @moxxy/sdk@0.30.0
  - @moxxy/chat-model@0.3.21
  - @moxxy/desktop-ipc-contract@0.14.6
  - @moxxy/workflows-builder@0.1.32

## 0.13.9

### Patch Changes

- 6546a06: Apply the "guard, don't chain" rule across the client-layer, IPC, and channel packages: replaced non-null assertions (`x!`) and depth-2+ optional chains with single-narrowing guard clauses (`assertDefined`/`invariant` from `@moxxy/sdk`, or local guards where `@moxxy/sdk` is not a dependency). Behavior is preserved — genuinely-optional single `?.` reads and silent absence paths are kept; only impossible-by-construction sites became loud throws. No runtime behavior change intended.
- Updated dependencies [f837396]
- Updated dependencies [2d085b2]
- Updated dependencies [d99087f]
- Updated dependencies [f360bf6]
  - @moxxy/workflows-builder@0.1.31
  - @moxxy/chat-model@0.3.20
  - @moxxy/desktop-ipc-contract@0.14.5
  - @moxxy/sdk@0.29.0

## 0.13.8

### Patch Changes

- Updated dependencies [2da5496]
- Updated dependencies [6c0af71]
  - @moxxy/desktop-ipc-contract@0.14.4
  - @moxxy/sdk@0.28.1
  - @moxxy/chat-model@0.3.19
  - @moxxy/workflows-builder@0.1.30

## 0.13.7

### Patch Changes

- Updated dependencies [3e4b2b4]
- Updated dependencies [e4e2941]
  - @moxxy/sdk@0.28.0
  - @moxxy/chat-model@0.3.18
  - @moxxy/desktop-ipc-contract@0.14.3
  - @moxxy/workflows-builder@0.1.29

## 0.13.6

### Patch Changes

- Updated dependencies [e791484]
- Updated dependencies [49b1d73]
- Updated dependencies [3b27404]
- Updated dependencies [0b6f40e]
- Updated dependencies [2cff46b]
- Updated dependencies [e5ea7e6]
- Updated dependencies [2cef8e1]
- Updated dependencies [98f545c]
- Updated dependencies [ee2967d]
- Updated dependencies [2a35357]
- Updated dependencies [67a3387]
- Updated dependencies [be28d55]
  - @moxxy/sdk@0.27.0
  - @moxxy/desktop-ipc-contract@0.14.2
  - @moxxy/chat-model@0.3.17
  - @moxxy/workflows-builder@0.1.28

## 0.13.5

### Patch Changes

- Updated dependencies [8c70f3c]
- Updated dependencies [8c70f3c]
- Updated dependencies [ce56ef6]
  - @moxxy/sdk@0.26.0
  - @moxxy/chat-model@0.3.16
  - @moxxy/desktop-ipc-contract@0.14.1
  - @moxxy/workflows-builder@0.1.27

## 0.13.4

### Patch Changes

- Updated dependencies [f346b38]
  - @moxxy/desktop-ipc-contract@0.14.0
  - @moxxy/sdk@0.25.0
  - @moxxy/chat-model@0.3.15
  - @moxxy/workflows-builder@0.1.26

## 0.13.3

### Patch Changes

- @moxxy/sdk@0.24.1
- @moxxy/chat-model@0.3.14
- @moxxy/desktop-ipc-contract@0.13.3
- @moxxy/workflows-builder@0.1.25

## 0.13.2

### Patch Changes

- Updated dependencies [f71c8bd]
  - @moxxy/sdk@0.24.0
  - @moxxy/chat-model@0.3.13
  - @moxxy/desktop-ipc-contract@0.13.2
  - @moxxy/workflows-builder@0.1.24

## 0.13.1

### Patch Changes

- Updated dependencies [aec6e0e]
  - @moxxy/sdk@0.23.0
  - @moxxy/chat-model@0.3.12
  - @moxxy/desktop-ipc-contract@0.13.1
  - @moxxy/workflows-builder@0.1.23

## 0.13.0

### Minor Changes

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

### Patch Changes

- Updated dependencies [48542df]
- Updated dependencies [f980349]
- Updated dependencies [1dc1697]
- Updated dependencies [069cd0e]
  - @moxxy/sdk@0.22.0
  - @moxxy/desktop-ipc-contract@0.13.0
  - @moxxy/chat-model@0.3.11
  - @moxxy/workflows-builder@0.1.22

## 0.12.3

### Patch Changes

- @moxxy/sdk@0.21.1
- @moxxy/chat-model@0.3.10
- @moxxy/desktop-ipc-contract@0.12.3
- @moxxy/workflows-builder@0.1.21

## 0.12.2

### Patch Changes

- Updated dependencies [074f845]
- Updated dependencies [3a4b604]
  - @moxxy/sdk@0.21.0
  - @moxxy/chat-model@0.3.9
  - @moxxy/desktop-ipc-contract@0.12.2
  - @moxxy/workflows-builder@0.1.20

## 0.12.1

### Patch Changes

- Updated dependencies [2ccd62e]
- Updated dependencies [9bff8a1]
- Updated dependencies [bddaa83]
- Updated dependencies [5c1c334]
- Updated dependencies [2ccd62e]
  - @moxxy/sdk@0.20.0
  - @moxxy/chat-model@0.3.8
  - @moxxy/desktop-ipc-contract@0.12.1
  - @moxxy/workflows-builder@0.1.19

## 0.12.0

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
  - @moxxy/workflows-builder@0.1.18
  - @moxxy/chat-model@0.3.7

## 0.11.0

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

## 0.10.6

### Patch Changes

- 50918af: Fix: opening a workspace/session showed the empty "Ready when you are" state on
  the first click and only loaded the conversation on a second click.

  The first open of a workspace races the runner spawn: `chat.loadHistory` returns
  `null` because no runner is attached yet, so `loadInitial` leaves the slot
  unloaded for a retry. But the renderer attaches with `replay:'none'` (history is
  pulled, never pushed), so nothing re-triggered the load once the runner reached
  `connected` — the transcript stayed empty until the user re-opened the workspace.

  `useChat` now re-runs the history load when the workspace's runner transitions to
  `connected` (via the per-workspace connection store), so the transcript backfills
  automatically. Idempotent — the load is guarded by `slot.loaded`, so a later
  reconnect never re-pages.

## 0.10.5

### Patch Changes

- Updated dependencies [e4fe785]
  - @moxxy/sdk@0.18.0
  - @moxxy/chat-model@0.3.6
  - @moxxy/desktop-ipc-contract@0.10.6
  - @moxxy/workflows-builder@0.1.17

## 0.10.4

### Patch Changes

- Updated dependencies [0d6df6e]
  - @moxxy/sdk@0.17.0
  - @moxxy/chat-model@0.3.5
  - @moxxy/desktop-ipc-contract@0.10.5
  - @moxxy/workflows-builder@0.1.16

## 0.10.3

### Patch Changes

- Updated dependencies [648c966]
  - @moxxy/sdk@0.16.1
  - @moxxy/chat-model@0.3.4
  - @moxxy/desktop-ipc-contract@0.10.4
  - @moxxy/workflows-builder@0.1.15

## 0.10.2

### Patch Changes

- Updated dependencies [b19d401]
  - @moxxy/sdk@0.16.0
  - @moxxy/chat-model@0.3.3
  - @moxxy/desktop-ipc-contract@0.10.3
  - @moxxy/workflows-builder@0.1.14

## 0.10.1

### Patch Changes

- Updated dependencies [92fecb8]
  - @moxxy/sdk@0.15.2
  - @moxxy/chat-model@0.3.2
  - @moxxy/desktop-ipc-contract@0.10.2
  - @moxxy/workflows-builder@0.1.13

## 0.10.0

### Minor Changes

- e762d40: Desktop apps can send their output back to the active session instead of copy+paste. New shared `sendToSession()` + `composerDraftStore` in `@moxxy/client-core` prefill the chat composer and switch to the chat view for the user to review and send. The built-in document anonymizer gains a **Send to chat** button (opt-in per app via `DesktopAppDef.canSendToSession`, enriched with a context line + redaction count). A forward-looking `session.send` capability (permission + bridge method + client sugar) is added to `@moxxy/desktop-app-sdk` for sandboxed apps; it is renderer-dispatched, and the main-process bridge gate refuses it by design.

### Patch Changes

- Updated dependencies [e762d40]
  - @moxxy/sdk@0.15.1
  - @moxxy/chat-model@0.3.1
  - @moxxy/desktop-ipc-contract@0.10.1
  - @moxxy/workflows-builder@0.1.12

## 0.9.0

### Minor Changes

- 668bd96: Desktop apps can send their output back to the active session instead of copy+paste. New shared `sendToSession()` + `composerDraftStore` in `@moxxy/client-core` prefill the chat composer and switch to the chat view for the user to review and send. The built-in document anonymizer gains a **Send to chat** button (opt-in per app via `DesktopAppDef.canSendToSession`, enriched with a context line + redaction count). A forward-looking `session.send` capability (permission + bridge method + client sugar) is added to `@moxxy/desktop-app-sdk` for sandboxed apps; it is renderer-dispatched, and the main-process bridge gate refuses it by design.

## 0.8.8

### Patch Changes

- Updated dependencies [917a700]
  - @moxxy/chat-model@0.3.0

## 0.8.7

### Patch Changes

- Updated dependencies [f070207]
  - @moxxy/desktop-ipc-contract@0.10.0

## 0.8.6

### Patch Changes

- 389c2c8: Desktop: collapse the three separate update controls (Update CLI, Update
  dashboard, Update app) into ONE "Update" button. A single action now brings both
  the runner (`@moxxy/cli`, restarts live) and the desktop app (hot-update bundle,
  or full installer when a hot-update can't deliver) to the latest version
  together. The settings panel shows both versions; the runner update is non-fatal
  (the bundled CLI keeps working if npm isn't available). No update-engine or IPC
  changes — the existing primitives are just composed behind one `runUpdateAll`.

## 0.8.5

### Patch Changes

- Updated dependencies [cbf115b]
  - @moxxy/sdk@0.15.0
  - @moxxy/chat-model@0.2.4
  - @moxxy/desktop-ipc-contract@0.9.4
  - @moxxy/workflows-builder@0.1.11

## 0.8.4

### Patch Changes

- Updated dependencies [82b8be9]
  - @moxxy/desktop-ipc-contract@0.9.3

## 0.8.3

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

- Updated dependencies [72d89f3]
  - @moxxy/desktop-ipc-contract@0.9.2

## 0.8.2

### Patch Changes

- Updated dependencies [50a5b38]
- Updated dependencies [50a5b38]
- Updated dependencies [50a5b38]
  - @moxxy/sdk@0.14.5
  - @moxxy/chat-model@0.2.3
  - @moxxy/desktop-ipc-contract@0.9.1
  - @moxxy/workflows-builder@0.1.10

## 0.8.1

### Patch Changes

- Updated dependencies [f8b0c63]
  - @moxxy/chat-model@0.2.2
  - @moxxy/desktop-ipc-contract@0.9.0

## 0.8.0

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
  - @moxxy/desktop-ipc-contract@0.8.0

## 0.7.1

### Patch Changes

- Updated dependencies [897a1fc]
- Updated dependencies [897a1fc]
  - @moxxy/workflows-builder@0.1.9
  - @moxxy/sdk@0.14.4
  - @moxxy/chat-model@0.2.1
  - @moxxy/desktop-ipc-contract@0.7.6

## 0.7.0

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

- Updated dependencies [27bfaf6]
  - @moxxy/chat-model@0.2.0

## 0.6.5

### Patch Changes

- Updated dependencies [5f20dab]
  - @moxxy/sdk@0.14.3
  - @moxxy/chat-model@0.1.5
  - @moxxy/desktop-ipc-contract@0.7.5
  - @moxxy/workflows-builder@0.1.8

## 0.6.4

### Patch Changes

- Updated dependencies [091ef41]
  - @moxxy/sdk@0.14.2
  - @moxxy/chat-model@0.1.4
  - @moxxy/desktop-ipc-contract@0.7.4
  - @moxxy/workflows-builder@0.1.7

## 0.6.3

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

- Updated dependencies [640d036]
- Updated dependencies [640d036]
  - @moxxy/chat-model@0.1.3
  - @moxxy/sdk@0.14.1
  - @moxxy/desktop-ipc-contract@0.7.3
  - @moxxy/workflows-builder@0.1.6

## 0.6.2

### Patch Changes

- Updated dependencies [e1fb6a6]
- Updated dependencies [e1fb6a6]
  - @moxxy/sdk@0.14.0
  - @moxxy/chat-model@0.1.2
  - @moxxy/desktop-ipc-contract@0.7.2
  - @moxxy/workflows-builder@0.1.5

## 0.6.1

### Patch Changes

- Updated dependencies [89ad994]
  - @moxxy/sdk@0.13.0
  - @moxxy/chat-model@0.1.1
  - @moxxy/desktop-ipc-contract@0.7.1
  - @moxxy/workflows-builder@0.1.4

## 0.6.0

### Minor Changes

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
  - @moxxy/desktop-ipc-contract@0.7.0
  - @moxxy/chat-model@0.1.0
  - @moxxy/workflows-builder@0.1.3

## 0.5.1

### Patch Changes

- c15a45a: "Requires full update" releases now install themselves. New `app.updateShell` IPC drives electron-updater against a generic feed pinned at the exact `desktop-v<version>` release assets (GitHub latest/atom discovery can't parse `desktop-v*` tags), streaming download progress over `app.update.progress` and quit-and-installing on completion; the banner/Settings CTA becomes "Update app" with the release page kept as a fallback once an automatic attempt fails. macOS builds add a `zip` target so Squirrel.Mac can apply them, and desktop releases are no longer marked "Latest" on GitHub (`make_latest: false`).
- Updated dependencies [c15a45a]
  - @moxxy/desktop-ipc-contract@0.6.1

## 0.5.0

### Minor Changes

- aacdf1d: Desktop: live registry refresh + interactive provider management.

  The runner now broadcasts `info.changed` after every completed turn, so registry changes made by tools inside a conversation (provider_add, mcp_add, workflow_create, skill writes, …) reach attached clients; the desktop forwards the push to the renderer (`session.info.changed` → `SESSION_INFO_REFRESH_EVENT`) and the Settings panel re-fetches live — no more app restart to see an agent-added provider.

  Settings → Providers is now interactive: enable/disable any provider (runner protocol v7 `provider.setEnabled`, persisted to `preferences.json#disabledProviders` and honored by boot's activation walk; disabling the ACTIVE provider is refused), and a Configure sheet sets the API key (vault + live readiness re-probe via `provider.refreshReady`) and, for runtime-registered providers, the stored baseURL/default model (`provider.configure` through the new `SessionLike.providerAdmin` view). OAuth providers get a `moxxy login` hint instead of a key form.

### Patch Changes

- Updated dependencies [aacdf1d]
  - @moxxy/sdk@0.11.0
  - @moxxy/desktop-ipc-contract@0.6.0
  - @moxxy/chat-model@0.0.14
  - @moxxy/workflows-builder@0.1.2

## 0.4.0

### Minor Changes

- 0e1fb70: Sidebar redesign: every workspace is now a collapsible folder with its sessions nested beneath it (collapse state persists per workspace), a new-session [+] sits on each workspace row, and sessions are auto-titled from their first prompt (display-only, derived from the runner's meta sidecar at list time — also served to mobile via sessions.list) while staying renameable inline. client-core's useDesks gains desk-scoped session ops (createSession/setActiveSession/renameSession/removeSession) so the tree can operate across all workspaces at once.

## 0.3.0

### Minor Changes

- d0e0bd2: Desktop workspaces now hold multiple sessions: desks persist a session list (v1 docs migrate so the first session keeps the desk's id and resumes its existing logs), the runner pool is keyed by session id (one `moxxy serve` per session), new `sessions.list/create/setActive/remove/rename` IPC commands (list/create/setActive/rename remote-allowed for mobile; remove host-only), and the sidebar shows the active desk's sessions with new/rename/delete affordances — `session.newSession` keeps its reset-current semantics. The desktop also gains dark mode (light/dark/system in Settings → Appearance, persisted in prefs, nativeTheme-synced, Clerk modals themed; designed `darkTokens` palette with CI-enforced light/dark parity), the workflow builder becomes a true infinite canvas (pan both axes unbounded, cursor-anchored zoom 10–400%, zoom-to-fit, persisted viewport), and self-update is honest about runner-protocol bumps: such releases report "requires full update" with a release-page link instead of staging a bundle the bootstrap would refuse and claiming success, update diagnostics explain boot-time refusals, and floor boots after a relaunch no longer inherit the previous override's identity.

### Patch Changes

- Updated dependencies [d0e0bd2]
  - @moxxy/desktop-ipc-contract@0.5.0

## 0.2.0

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

### Patch Changes

- Updated dependencies [5ab8629]
- Updated dependencies [2796066]
- Updated dependencies [c050573]
  - @moxxy/desktop-ipc-contract@0.4.0
  - @moxxy/sdk@0.10.0
  - @moxxy/workflows-builder@0.1.1
  - @moxxy/chat-model@0.0.13

## 0.1.3

### Patch Changes

- a1e5df1: Workflows visual builder GUI (phase 2 of 2): a drag-canvas on desktop + an outline editor on mobile, both built on one shared, DOM-free model.

  **New shared model — `@moxxy/workflows-builder`.** A genuinely DOM-free, RN-safe package (zero React, zero DOM, zero node built-ins — proven by the Expo iOS export) that both apps import. It holds: the canvas `BuilderState` + a typed `builderReducer`; pure operations (`addStep`/`removeStep`, `connectNeeds`/`disconnectNeeds`, `setBranchTargets`/`setSwitchCase`, `setLoopBody`/`setLoopExit`/`setLoopConfig`, `moveNode`/`setViewport`/`renameNode`/`updateNode`/`updateMeta`); a `serialize`↔`hydrate` pair that builds a `Workflow` object + `ui.layout` from the canvas and re-derives the node graph (incl. an auto-layout when `ui.layout` is absent); a dependency-free YAML codec scoped to the workflow shape (chosen over the `yaml` package, which reaches for `node:process`, so the RN bundle stays clean — authoritative validation is server-side); and the validate/save bridges that map `workflows.validateDraft` issues back onto the offending nodes. 32 unit tests cover operations, the serialize↔hydrate round-trip (loop body + exit + branches + layout), validation-error mapping, and the loop node's body/exit modeling.

  **The loop node's two-region visual model.** A `loop` node exposes (1) a BODY region — the steps that run inside the loop each iteration, toggled in the inspector and rendered as dashed "body" edges — and (2) a single EXIT edge to the next step, taken when the condition is met OR a body step errors, labeled "on done / error → next". The exit is modeled as the body-excluded step that `needs` the loop, so there's always exactly one exit edge and the on-disk schema is unchanged.

  **Desktop canvas (`apps/desktop/src/workflows/`).** `WorkflowsPanel` becomes a list↔builder switcher (keeping enable/disable + run-now + last-run, adding per-row Edit + New). The builder is a hand-rolled SVG drag-canvas (no react-flow — the graph is ≤40 nodes, so a graph lib's bundle cost wasn't justified): color-coded node cards per step kind, derived `needs`/branch/loop edges with labels, draggable nodes that persist x/y to `ui.layout`, a node inspector (edits each kind's action fields incl. the loop's body/exit/condition/maxIterations), an add-node palette, live validation that decorates the offending node, and Save (`validateDraft`→`save`). 7 testing-library tests.

  **Mobile editor (`apps/mobile/`).** New `app/workflow-edit.tsx` screen + `WorkflowEditor` component + `useWorkflowEditor` hook, consuming the same shared model over the mobile frame bridge (new `buildWorkflowValidateFrame`/`buildWorkflowSaveFrame`/`buildWorkflowDetailFrame`, wired to the `MobileSessionHost` handlers the engine added). v1 is an OUTLINE editor (a node list with the same operations, incl. the loop's body/exit/condition), not a touch-drag canvas — a graphical touch canvas was disproportionate for v1.

  **Shared IPC glue.** `client-core` gains `useWorkflowBuilder` (DOM-free) that drives `workflows.getRun`/`validateDraft`/`save` over the injected transport — the Electron preload bridge on desktop, the WebSocket bridge on mobile — so the validate/save flow is identical across platforms.

- 4a8ec5d: Workflows round-2 correctness: gate the unshippable `awaitInput` resume, make the visual builder work on the desktop, and fix loop/validation correctness.

  **`awaitInput` is gated (was a hang-forever dead-end).** The executor can pause + checkpoint an `awaitInput` step, but the resume trigger/channel that delivers the operator's reply never shipped to `main` — `resumeWorkflowRun` had zero production callers. So an agent-drafted "ask me, then act" workflow would pause forever, leak a retained child session for the process lifetime, and orphan a checkpoint file. `awaitInput` is now **rejected at validate/save time** with a clear "requires the resume channel, not available in this build" message, and `draft.ts` no longer teaches it (it steers the author to `inputs` fields instead). Defense-in-depth: the CLI runner treats a `paused` result as non-terminal (no inbox delivery), `Session.close()` clears retained child sessions so they can't leak, and a `WorkflowRunStore.sweepStale()` sweeper (7-day TTL, run on workflows boot) reaps orphaned `~/.moxxy/workflow-runs/active/` checkpoints. The executor pause/resume path is kept intact so re-enabling is a matter of landing a resume trigger and removing the schema gate.

  **Visual builder works on the desktop now.** The desktop drives a `RemoteSession`, whose workflows view only forwarded `list`/`setEnabled`/`run` — so the builder's `validateDraft`/`save`/`getRun` were `undefined` and threw "not supported on this session". Added a `workflow.validateDraft|save|getRun` runner-RPC family (**protocol bumped to v4**) with RemoteSession client methods + server handlers, so the desktop builder validates/saves/loads against the runner.

  **Loop + validation correctness.** A condition/switch step used as a loop body is rejected (its branch routing was silently ignored). A non-loop-body step that `needs` a loop-body step is rejected (it would stall — body steps are excluded from the main DAG). A loop-body step's own `when` guard and any `needs` other than its loop step / a sibling body step are rejected (body steps run unconditionally each iteration). Logic-step `vars` now drop `__proto__`/`constructor`/`prototype` keys (prototype-pollution guard). Paused-run checkpoints persist + restore `vars` set before the pause. Renaming a workflow via the builder removes the old file/entry instead of leaving an orphaned duplicate (`save(workflow, previousName)`, threaded through the view → IPC → runner RPC → builder hook).

- Updated dependencies [1e4ed09]
- Updated dependencies [00d7425]
- Updated dependencies [cdc2cc5]
- Updated dependencies [e606178]
- Updated dependencies [a1e5df1]
- Updated dependencies [4a8ec5d]
- Updated dependencies [6afc4c0]
  - @moxxy/sdk@0.9.0
  - @moxxy/desktop-ipc-contract@0.3.0
  - @moxxy/workflows-builder@0.1.0
  - @moxxy/chat-model@0.0.12

## 0.1.2

### Patch Changes

- Updated dependencies [cf2f651]
- Updated dependencies [cf2f651]
- Updated dependencies [cf2f651]
- Updated dependencies [cf2f651]
  - @moxxy/sdk@0.8.1
  - @moxxy/chat-model@0.0.11
  - @moxxy/desktop-ipc-contract@0.2.2

## 0.1.1

### Patch Changes

- Updated dependencies [0326fb0]
- Updated dependencies [2e4bc37]
- Updated dependencies [f3c798f]
- Updated dependencies [0326fb0]
  - @moxxy/sdk@0.8.0
  - @moxxy/chat-model@0.0.10
  - @moxxy/desktop-ipc-contract@0.2.1

## 0.1.0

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

### Patch Changes

- Updated dependencies [85f9b91]
  - @moxxy/sdk@0.7.0
  - @moxxy/desktop-ipc-contract@0.2.0
  - @moxxy/chat-model@0.0.9
