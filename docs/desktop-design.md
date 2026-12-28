# Desktop design: the messenger look

The desktop app is being redrawn as a messenger. The conversation is the main
thing on screen. Everything else is reachable but out of the way.

This document is the contract for that redesign. It covers the desktop app
only; the TUI and the web channel keep their own look.

## Decisions

| Question | Decision |
|---|---|
| Themes | Light and dark, both designed. The Appearance setting keeps working. |
| Accent | The brand's Signal orange. It is the only accent. |
| Chrome colour | Neutral greys with no hue. |
| Typeface | Each platform's own text face (SF Pro, Segoe UI). No bundled webfont. |
| Geometry | Rounded: 4 / 6 / 8 / 12 px, plus rounder bubbles and sheets. |
| Sidebar row | A session. Workspaces are collapsible section headers above their sessions. |
| Other destinations | One account menu at the foot of the sidebar, and the ⌘K / Ctrl+K palette. |
| Waiting for content | Content that takes a moment to arrive (a list, a card, a value the agent is still asked for) is held by a skeleton of its own shape from `@moxxy/desktop-ui` (`Skeleton.Line`, `Row`, `Card`), not by a spinner or an empty gap. Only the part still waiting shows one; what is already known stays in place while it is asked again. The shimmer stops under reduced motion. Where the name is already known and only one answer about it is missing, the name stays, dimmed, with a small accent ring (`.wait-ring`) where the answer will be; one line that says what is being checked can carry the ring too, as a skeleton cannot be told from the model picker's darker column. The ring only shows once the wait has lasted 200 ms, so a quick answer never flashes it, and it never turns without end: after 30 seconds words take its place. Waiting on the person (an approval, a question) is not loading and never shows a skeleton. |
| The mark | One cut-out picture (`public/moxxy-mark.png`, built in `assets/brand/`): a metal ribbon around a dark visor with two lit eyes. It is the same on both themes and never takes a text colour. A loading mark breathes (scale 0.92 and opacity 0.7 over 2.4 s); it does not turn, because the face is not symmetric. The sidebar masthead and the macOS menu bar blink now and then; nothing else does, so the blink stays a sign of life rather than noise. Reduced motion holds every mark still. The menu-bar glyph is drawn from shapes, not cut from the picture: a bubble whose ring of ink holds a clear visor with the two eyes in it, because a 22 px silhouette of the 3D ribbon came out ragged. |

## Layout target

| Area | Target |
|---|---|
| Sidebar | 280 px wide, resizable between 220 and 400 px. It collapses with ⌘B / Ctrl+B. |
| Sidebar row | 54 px high: a 36 px avatar, the name with the time beside it, and a one-line preview. A small badge on the avatar shows the state (needs you, working, unread). A run waiting on the person (an approval or a question) also says "Needs you" beside its name, in amber, and a folded workspace rolls that up onto its heading. Waiting outranks working and unread; it reads the same state as the chat header's "awaiting you" (`attention/useSessionActivity.ts`). |
| Header | 40 px, no bottom line: the avatar and name on the left; on the right the model, a voice conversation, focus mode, the work panel and one menu. Search and rename sit in that menu. The run's state shows only when it needs attention. |
| Transcript | Bubbles. The user's are on the right in a contrasting fill, the agent's on the left in the surface fill. Tool activity stays as quiet markers between them. |
| Composer | One rounded card, 48 px when empty: a round add button, the field, and a round voice or send button. |
| Right panel | Closed by default. Files, terminal, browser and diff open in it from a header icon. |
| Motion | 120 to 240 ms, ease-out. A pressed control scales to 0.97. |

On a build with device sync, setup offers a returning user an account button before they connect a model. The signed-in account panel groups device backup, restore and removal together. Each action names which copy it changes before confirmation.

## Motion rules

Motion follows Emil Kowalski's design-engineering rules. They apply to every
step of the redesign.

| Rule | In practice |
|---|---|
| Decide whether it should animate at all | Nothing triggered from the keyboard animates: the ⌘K palette, shortcuts and list navigation appear at once. Menus, sheets and panels animate. |
| Use the curves, not the keywords | `--ease-out` for entrances and presses, `--ease-in-out` for things that move across the screen, `--ease-drawer` for panels that slide. Colour and hover changes keep `ease`. Nothing eases in. |
| Stay fast | State changes take `--motion-shift` (160 ms), a press `--motion-press` (120 ms), an overlay `--motion-overlay` (240 ms). No interface animation runs longer than 300 ms. |
| Answer a press | Every pressable control scales to 0.97 while pressed. |
| Enter from somewhere | An entrance starts at `scale(0.96)` with zero opacity, never from `scale(0)`, and never overshoots. A menu grows from its trigger; a modal stays centred. |
| Animate what is cheap | Only `transform` and `opacity` move. Widths, heights and margins do not animate. |
| Leave faster than you arrive | An exit is shorter than its entrance. |
| Hover is for pointers | Hover effects sit behind `@media (hover: hover) and (pointer: fine)`. |
| Respect reduced motion | Movement is removed; opacity and colour changes stay. |

`apps/desktop/src/styles.motion.test.ts` holds the rules that can be checked in
the stylesheet.

## The shell

The window is a sidebar, the conversation, and a work panel. There is no rail.

In the desktop concept, when the work panel overlays the conversation in a
narrow window, focus enters the panel and Tab stays inside it. Escape closes
the panel and returns focus to the control that opened it. In the side-by-side
layout, both the panel and the conversation are available.

The sidebar lists the runs in one section per workspace. A run row shows what
the session list knows (name, time of last activity) and what this window knows
(the newest message and whether a turn is running, for conversations it has
open). The session list does not carry a last message, so a run that has not
been opened in this window shows its first prompt if it was renamed, or its
model otherwise.

In the desktop concept, moving a conversation between Open, Done, and Pinned
with the pointer animates the row into its new position. Unpinning returns
the chat to its saved position in Open or Done. When marking a chat done
with Done collapsed, the card moves toward the section heading. The surrounding
rows slide into place. Expanding or collapsing a workspace or its Open,
Pinned, or Done section moves the following sidebar items with the section.
A second click reverses the motion from its current point. During a drag,
neighboring chats open a gap within the current group. Release settles the
chat in the new slot and saves the order.
Escape restores the order at the start of the drag. New chats and workspaces
appear with a short entrance animation. On narrow screens the new chat's
empty state animates as the sidebar closes. Keyboard activation updates the
list immediately. Reduced motion keeps a static drop marker during dragging
and expands or collapses sections immediately. Removing a chat requires
confirmation. Its card fades as the surrounding rows slide into position.
The following workspaces move as whole sections, and the sidebar stays open
on narrow screens. The confirmation toast has
no Undo action. Edit workspace offers a separate confirmation that names the
workspace and counts its chats. The whole section fades together and the
following workspaces slide up. If the active chat was removed, the next
available chat opens.

The desktop concept uses round swatches for the folder color in the New
workspace and Edit workspace dialogs. The enlarged folder preview shows the
selected color with the sidebar's glyph and theme tint. Custom expands a
color plane and hue slider and shows the preview alongside the editable hex
value. Saturation, brightness, and hue can be adjusted with the keyboard.
Workspace forms use the main orange action with white text.

Every other place is reached two ways, and both read one list,
`apps/desktop/src/shell/navigation/destinations.ts`:

| Way in | Where |
|---|---|
| Account menu | The row at the foot of the sidebar. It lists every place, the command palette and the keyboard shortcuts. |
| Command palette | ⌘K / Ctrl+K, from any view. It lists the same places and the current run's actions, and it finds what is inside a place by its own name. The actions are the ones the slash menu offers (`chat/command-palette/window-commands.ts`). |

The palette searches one index, `shell/navigation/places.ts`: the places above,
every settings section and the options inside it (`settings/sections.ts`), the
kinds of automation, the channels that are set up and the apps that are
installed. Typing "provider", "gpt live", "theme" or "webhook" opens the view
on the section that holds it, so nobody has to remember which view an option
lives in. `shell/navigation/search-places.ts` ranks the matches: the option's
own name first, then its other names. With nothing typed the palette lists the
places only. An option added to a settings section is named in that section's
`finds`, and `shell/navigation/search-places.test.ts` holds the words people
type against the place each one opens.

Settings sections are listed once, in `settings/sections.ts`, and the sidebar,
the pane and the palette all read that list. Settings holds Providers, Voice,
Jev, Vault and Preferences, and opens on Providers. Extensions holds MCP and
Skills.

Google appears alongside the other account choices during setup. In Providers,
Google Antigravity uses the existing connection row, its letter tile and the
masked authorization prompt. Searching for Google, Gemini, Antigravity or
install agy opens Providers. The header and model setting use the account's
selected model when the person has not chosen one. The connection row and
the update card both offer Update only when Moxxy can run the updater.
Otherwise they show the same manual instructions.
For a CLI managed by a desktop app, optional updates stay quiet. A required
update names the app when known and offers no Update button. A previous
failure only offers Try again while the current check still allows the update.
Claude Code's own macOS bundle in its native installer directory can update
itself.
OpenCode remains the account-free option.

The Skills gallery has a "Workspace skills" box: a card holding a workspace
picker (the active workspace until another is picked), the chosen folder in a
small mono line, and that workspace's own skills, or a note naming the folders
Moxxy reads there. The global skills follow under a plain sentence-case
"Global" heading (`skills/useSkillWorkspace.ts` reads the chosen workspace's
list). A card from another folder than
`~/.moxxy/skills` names that folder in a small mono line under the description
(`.agents/skills`, `~/.claude/skills`), and opens read-only: no edit toggle,
delete or save (`settings/skills/skill-groups.ts`). A skill saved in several folders
gets one card, the copy the loader keeps (`listSkills` in desktop-host). Under
the header sits one switch row, "Skills from Claude Code and Codex", which adds
`~/.claude/skills` and `~/.agents/skills` (`skills/SkillHomeFoldersSwitch.tsx`,
state in `useSkillHomeFolders`).

Holding ⌘ (Ctrl on Windows and Linux) for a moment writes each control's
shortcut on it, so the keymap can be learnt from the window itself
(`hotkeys/HotkeyHints.tsx`). A control opts in with `data-hotkey="<binding
id>"`; the chord is read from the keymap, and `hotkeys/hint-controls.test.ts`
fails for a name the keymap does not bind. The hints go the moment a second key,
a click or the wheel shows the hold was the start of something else
(`hotkeys/useModifierHeld.ts`), and they do not animate.

No view stands without the sidebar. A view with sections of its own
(Automations, Channels, Extensions, Settings) lists them there; a view with
none (Apps) keeps the runs beside it, and picking a run
goes back to the conversation. `shell/views.ts` holds that rule. In any view
other than the runs, the sidebar's head carries a back control. A place that
needs a loaded session (Automations, Apps) is shown disabled, with
the reason, while the session loads.

In Channels, the list, folded group and sidebar share the same live indicator.
Telegram shows Connecting during startup and Pairing while waiting for a chat.
Only a paired bot shows Live. The chat header and Setup share the workspace’s
connection and model catalog. Each bot keeps its own selection.

First run is the one screen with no sidebar, because there is nothing to move
between yet. It is one form on the sidebar's ground: the mark and a card
(`onboarding/chrome/Shell.tsx`). It is written for someone who never
programmed: no screen says provider, CLI, npm, PATH, vault, OAuth or SDK, and
`StartStep.test.tsx` holds that.

Most people see one screen, the question "How do you want to start?"
(`onboarding/steps/StartStep.tsx`). Its answers are whole-row buttons
(`onboarding/chrome/ChoiceRow.tsx`):

| Answer | What one press does |
|---|---|
| Continue with Claude / ChatGPT / Google | Appears first in the accent color when the agent is installed and signed in. One press selects it and opens the chat. |
| Use an existing account | Offers Claude, ChatGPT and Google (including free Google accounts). Each row shows the next step. Moxxy installs the selected CLI if needed and guides the user through sign-in. For Google Antigravity, paste the one-time code or return URL into the masked field to finish. |
| Start free | Installs OpenCode's free model if needed, then opens the chat. One press shows “Preparing…” while the installer waits for the bundled tools, then starts the installation automatically. |
| I have an API key | A quiet link to the key form: the service, the key, a link to where keys are made, Connect. |

The chain lives in `onboarding/useStartStep.ts`; what each agent state means to
a person is `onboarding/start-options.ts`. "Skip for now" leaves onboarding
without a connection; the provider gate asks again later. Connecting ends the
first run at once: there is no welcome screen before the question and no
"You're all set" after it, and no folder is asked for: the app starts in the
built-in Moxxy workspace, whose folder is `~/Moxxy` (inside `MOXXY_HOME` when
that is set; `initialRunnerTarget` in `@moxxy/desktop-host`), and the sidebar
adds folders later. The answers arrive 40 ms apart and hold still under reduced
motion; a press scales to 0.97 like every button.

Two screens can come before the question, only when something is really
missing: "Getting Moxxy ready" when the computer has no Node, and "Set up
Moxxy" when the CLI is not found (the installer carries both, so a normal
install shows neither). Their raw output stays folded under "Show details".
"Step n of N" over a line of step marks shows only when there is more than one
screen. While the first launch still sets up behind the form, one muted line
under the card names the setup step and says that signing in and starting the
agent wait for it (`onboarding/setup-notice.ts`); the full setup screen does
not cover onboarding.

Menus are one component, `shell/menu/PopoverMenu.tsx`, positioned by
`shell/menu/usePopover.ts`. A menu opened with the pointer grows from the
control that opened it. A menu opened from the keyboard appears at once.

Tooltips are one layer, `components/tip/TipLayer.tsx`, mounted once at the
root. A control asks for one with `data-tip` (and `data-tip-side` for the side
it prefers). The bubble is drawn over the window, not inside the control, so
no scrolling or clipped container can cut it; it flips to the other side and
shifts along its edge to stay inside the window (`components/tip/placeTip.ts`).
The first one waits 140 ms; moving on to the next control, or reaching one
with Tab, shows it at once with no fade.

## The conversation

A run reads as a messenger conversation, on a 760 px measure centred in the
pane.

In the interactive desktop mockup, a narrow agent group shows its status
summary below the group label. The label fits on one line and the summary stays
visible when the group is collapsed.

| Entry | How it is drawn |
|---|---|
| What the person said | A bubble on the right, filled with the action colour. A prompt over 12 lines opens clamped, with a control that says how many lines it holds. Attachments sit above the bubble. |
| What the agent said | A bubble on the left, in its own neutral tone. Code, tables and quotes inside it are tinted against the bubble, and each has a copy control in its corner (shown for the block under the pointer or holding focus, always on a touch screen). A table copies as tab-separated rows. |
| Tool calls, reasoning, sub-agents | Quiet lines down the left, no wider than a bubble. The ones with a body open in place. Thoughts one after another are one folded "Thinking" line with their count, opening to every thought in order (`groupThinkingNodes` in client-core, `ThinkingGroupView`), so an agent that thinks before every step does not stretch the conversation with a line per thought. The images a tool returned (screenshots an agent looked at, an image file it read) show under its line as a wrapping row of thumbnails drawn like attached images, every one of them, and each opens in the same preview; opening the line shows the text beside them, never an image as text (`chat/blocks/ToolImages.tsx`). When those lines are folded into a closed row ("Worked for…", "Tool activity", a skill), the images that are a tool's result (a generated image, an image the agent looked at) show right under that closed row, each once, so a picture the person asked for never hides behind a disclosure. Screenshots a tool took only to see where to act next stay inside the details. Opened, the details show those working screenshots and leave out the results already shown above (`chat/result-images/`). That strip is memoised, so a streamed answer does not rebuild its pictures on every word. |
| Reading earlier messages | Main chat and Mini Chat start fetching earlier messages within four viewport heights of the top. Older pages start at a prompt when one is within the bounded read, so the next page does not rearrange a partly loaded turn. Reserve a 160 × 112 px slot for each image on a user message so reading or decoding a thumbnail does not move the text below. A plan card and its preceding work row keep their identity as earlier updates of the same plan load. Once an answer is available, intermediate commentary stays in the work details even across plan cards. Anchor the message being read as rows above it are measured. Row positions and the total list height update immediately, including when the system requests reduced motion. Expanded work keeps its disclosure and keyboard focus when its original prompt arrives. A read that lasts over 150 ms shows “Loading earlier messages…” in a reserved 20 px strip above the messages. The strip keeps its height throughout the read, including when it clears. Consecutive reads share the same announcement across brief gaps. A short segment in the theme’s accent colour travels left to right on a 40 px track beside the label. It repeats while the history loads. With reduced motion the accent bar stays still. |
| Work in the main chat | When reopening a long chat, work stays collapsed even before its original prompt loads. While a turn runs, one disclosure says what the agent does now, the way a person would tell it (`Running the tests`, `Reading cart.js`, `Searching for “total”`), beside a gently breathing Moxxy head with blinking eyes. Up to three things it did just before stand above it, a quiet line with a check for each (`Ran the tests`, `Looked through 4 files`): several steps of one kind in a row share a line that counts them, a failed step has none, and the list starts over after the agent's own words, which already tell what came before. The lines leave when the history is opened or the answer starts, and a new one fades in over 160 ms, 6 px from below. No line shows a raw command, a full path or a tool's internal name; those stay in the disclosure. Every agent and provider gets the same words from `chat/step-words/`, and `chat/work-trail.ts` picks the lines. The face stays in place as the caption changes, stays still with reduced motion, and disappears when the turn settles. Between steps, while the model thinks, prepares a tool call, searches, writes, waits for approval, tries a failed request again, or reconnects, the row says that instead (`Working out the next step…`, `Waiting for model…`, `Thinking…`, `Preparing a command…`, `Drafting an edit…`, `Searching the web…`, `Writing…`, `Waiting for approval…`, `No connection to the model. Retrying…`, `Model request failed. Retrying…`, `Reconnecting…`, `Connection lost`) and shows a quiet tabular-nums clock on the right, counting from the start of the work so a reloaded window or Mini Chat shows the same time. A running command or helper keeps its clock however long it is quiet, with the time of the last signal in the tooltip, and so does an open approval or question. Otherwise, after 60 seconds with no live signal, the clock switches to a calm `No update for Xm` notice without marking an error or cancelling the turn, and resumes as soon as the next signal arrives. A navigation names only the host. Detailed input stays inside the disclosure. Reasoning and tool calls stay inside it. One left-aligned bubble shows the latest progress comment. A newer comment replaces its text with a 120 ms fade and the earlier words remain in the disclosure in their original order. The latest comment stays visible until there is readable answer text. In that same update it joins the earlier steps inside the disclosure and the answer appears below. An interrupted turn keeps its last comment if no answer arrived. The gap to the action is 6 px. Hover and keyboard focus reveal its message actions above the bubble; touch keeps the controls in flow. Streamed text identified as commentary goes to the progress bubble. Other streamed words use the answer position below the disclosure from the first token. A direct reply needs no empty work row while its words are coming. When they stop for 5 seconds, or the agent goes on to a tool, a thought or a retry, the row comes back under them and says what is happening, and leaves again with the next words. When a reply breaks off and the agent writes it again, the new words take the place of the old ones, also in the terminal, on Telegram and Discord, and read out loud. Finishing a table keeps the same cells, reading position and selection. As an inline citation arrives, its label stays in place and becomes clickable once its destination is complete. Unfinished bold text and code spans show without their markers while they are written. In the foreground, text that arrives faster than about 1,500 characters a second types out at that pace, updating up to 60 times a second, including a burst that comes with the end of the message, and is all on screen within 150 ms of arriving. Text arriving at a model's usual pace shows as it comes. Reduced motion, a hidden window or an expensive parse skips this pacing, and a finished text that does not continue the streamed one shows at once. The action caption crossfades for 140 ms. Reduced motion makes both changes immediate. Expanding it keeps the history open as more steps arrive. Step totals, unsuccessful attempts and their individual outcomes appear when the person opens the disclosure. A retry updates the caption as soon as the next action starts. On completion the row shows “Worked” and the elapsed time, with the final answer below. User messages, approvals, questions, stop and error notices, plans and other interactive cards remain visible. Separate runs of work on either side of a card preserve its position. A single finished step uses its compact row if the history is closed. If the person is reading a retry or its output, that history and keyboard focus stay in place when the answer arrives. The chat keeps the newest text in view while it arrives, however much lands at once, until the person scrolls up; then it stays where they are. The jump-to-latest arrow, sending a message or scrolling back to the end follows again, and a reopened chat starts at the end of its last message. Scrolling up pages in older history until the first message, even when a page lands inside one long turn; a page starts loading four screens before the reader reaches the top, so it is laid out above them before they get there. A window reloaded while the answer is being written shows all of it at once, including what streamed before the reload. The main chat and Mini Chat share this behavior. |
| A helper that outlives its turn | An agent's helper still working when its turn ends keeps its row there, saying "in the background" with the accent light held still (no breathing: that row no longer follows it). What it does after that, up to its answer, is a row of its own where it happens, marked "from the background"; the earlier row is left as it was, so a terminal that froze it and the desktop tell the same story (`chat/blocks/SubagentGroupView.tsx`). |
| An agent's account limit | The limit an agent reports for the person's account, said in one sentence that names the agent, the window and when it resets: "Claude has used 94% of its weekly limit · resets Sat at 08:00". It sits under the effort and fast mode in the Model & usage window (the telemetry in the instrument bar opens it), dim while there is room, amber when nearly used up and red once it is, and leaves by itself when the window resets (`shell/instrument/Telemetry.tsx`, `chat/useAccountLimit.ts`). It is not a line above the message box: that line could not be closed and stood over every message for days. A turn that stopped on it ends with a "Limit" note in the conversation saying the same, in place of the agent's raw error. |
| An agent's CLI | Each agent that needs attention gets a card in the toast corner, with the active agent first. The card uses the theme's solid card background so chat content behind it cannot tint the text. Install, Update and Try again use the standard Signal orange action button. During an update, the accent bar shows progress on a neutral track. A failure turns only the title red, keeping long details readable in the usual muted text. Optional offers stay dismissed until a newer version appears (`dismissedAgentUpdates`). Required offers cannot be dismissed. See `notices/AgentUpdateToast.tsx` and `chat/useAgentCliNotice.ts`. |
| An agent's list of steps | One card per turn, drawn where the agent first wrote the list and updated in place each time it changes it: a "Steps" head with how many are done, then one row per step with a round mark (green tick done, accent dot in progress, empty ring waiting, struck through when dropped). The calls that changed the list never show as lines of their own; they sit under the card in the turn's activity (`chat/blocks/StepList.tsx`). Once the turn's goal is met ("Goal complete"), every step shows as done, also one the agent left in progress or waiting, since the agent said all of it is done; a step it dropped stays struck through. A goal that is paused or ended without being met leaves the list as the agent left it (`stepsAllDone` in the SDK, read by every surface). |
| Triggers, stops, errors | A note with a short label. A turn the agent opened by itself (Claude going on after its background helper finished) is the same note, "Agent continued" with what finished, on every surface: desktop and terminal (`chat/blocks/trigger-meta.ts`). |

In the workflow mockup, History sits by the trigger and delivery controls. A
selected execution restores its graph and shows inputs, output and status on
each step. Comparison marks steps whose outcome changed. The graph stays in
view when the inspector opens. The inspector docks beside it on a wide board
and below a fitted overview on a narrow board. Its form scrolls between a
fixed title and the step actions. Checkbox rows use a visible checkmark and
keyboard focus, with a 44 px target in the narrow layout. A single-step test
records a separate preview without a delivery. An AI edit shows the proposed
change before it can modify the graph.

Clicking a prompt or approval card opens its instruction or question on the
graph, with the text field focused. Adding either kind of step starts in the
same editor. The approval editor explains that the run waits for a decision.
The prompt editor can insert a result by choosing an earlier step by name.
During a preview the approval card shows the saved question with **Approve**
and **Reject**.

A condition card opens the check and its **If yes** and **Otherwise** menus.
Each menu accepts several destinations and keeps their selection visible in
its summary. The menus list steps that can follow the condition without
creating a cycle. The sub-workflow card opens **Workflow to run**, with saved
workflows and a way to enter a name. The same editors open when these cards
are added. Conditions keep their test path in Step settings, and sub-workflows
keep their custom inputs there.

Each card shows its type, name, two lines of instructions and the last
recorded status. The footer keeps the history count, **Run** and the
three-dot menu on one line. The history icon and count open **Step history**.
Each entry shows the time, status and output or the reason a step did not
produce a result. **Inputs** expands the values and instruction saved for
that run. Branches show the name of the destination. **View on board**
restores the graph for that run. Testing another card does not add a record
here. Renaming a step or changing its key preserves its history.

**Test run** shows each step’s output below its card as soon as the step
finishes. Earlier results stay readable while a question awaits approval.
A branch names its destination. Skipped, rejected and stopped steps explain
why they have no output. An untouched step is marked **Not run**. Each
result can be collapsed independently. **Collapse results** and
**Expand results** apply to the whole run, including steps still in progress.

The graph reserves space for the actual height of the outputs. Connections
on a vertical board start below the results. Folding an output never changes
the saved positions of the steps. A new run starts with a clean board and
opens the results as they arrive. Reloading restores the last full run and
its fold choices. Editing the graph clears the board results while preserving
the recorded runs in History.

**Run** previews one saved step using the latest available upstream outputs
or sample data. Its result opens directly below the card. The board makes
room by moving the rows below the result and redrawing the connections.
This temporary layout follows window resizing and leaves saved positions
intact. Closing the result restores the layout and returns focus to **Run**.
Another card can be used without dismissing the result first. When a full
run is already visible, a step preview temporarily replaces only that card’s
output. Closing it restores the full run’s result and its fold state.

The card’s three-dot menu opens **Step settings** and offers shortcuts to
**Rename**, **Run after**, and **Test this step** where they apply.
**Run after** summarizes the current dependencies and lets the user select
other steps by name. **How this step runs** and **Data and references** open
with the settings. Rule and retry controls appear when their options are
selected. The sub-workflow target, retry count, and step key use the same
selection row as chat assignment. A step key can be kept, generated from the
step name, or entered by hand. Changing it updates the graph and existing
references to that step. Closing settings restores focus to the card action
that opened them. On wide boards the settings and graph align at both edges.

Workflows, schedules and webhooks share the same fields, choice menus and
chat search. A check mark identifies the current choice. **Enter** confirms a
choice, **Tab** moves to the next field and **Escape** closes the menu first.
**Ask for approval** uses the same switch as model settings. Loop limits can
be typed or changed with the minus and plus buttons. Schedule dates and
times can be picked or typed. The clock aligns the selected hour and minute.
Validation messages appear next to the relevant field and clear on correction.

The trigger and delivery cards open their editors next to the route.
**Delivery** uses the shared choice menu for the assigned chat, a notification,
or run history. The assigned chat can be picked from the searchable chat list
in the same editor. The last delivery outcome stays visible there. Field menus
open next to their controls without resizing the canvas. **Add step** opens a
searchable palette anchored to the board. On a narrow window its list scrolls
within the palette. Saving or cancelling an editor returns focus to its opener.

Under a message sit its time and, for an answer, copy, read aloud and feedback.
That line always takes its height and is shown for the message under the
pointer or holding focus, so revealing it moves nothing. On a touch screen it
is always shown.

When the chat microphone finds no active transcriber, a dismissible setup hint links to Settings → Voice. It stays long enough to use the link. A connection error offers a retry.

The dictation models in Settings → Voice pick where speech becomes text, for
the chat microphone and Voice Mode's Classic engine. OpenAI runs in the cloud on
the person's API key. Parakeet TDT 0.6B v3 and Whisper turbo run on this
computer (`@moxxy/plugin-stt-local`, shipped in the plugin seed without any
model). Each row says what sets the model apart and how big it is, and nothing
downloads until someone presses Download there. The main process then fetches
the model's int8 files from Hugging Face, in parallel and pinned by size and
sha256 (`ensureModelFiles` in `@moxxy/model-fetch`), into
`~/.moxxy/models/stt/<model>`, where the plugin finds them; nothing is unpacked,
so it takes about as long as the bytes do. The row shows a progress bar with
Cancel, and since the switch runs in the main process and reports on
`voice.transcription.changed`, the download goes on and shows again when the
person leaves the tab and comes back. After the download the switch enables the
plugin, makes the model's transcriber active, restarts the runners and
transcribes half a second of silence to load the model, so the first dictation
does not wait. A notice says when the model is ready or why it could not start
(see "Toasts"). A failed or cancelled switch leaves Moxxy on what it had; the
row then offers Try again. A downloaded model that is not in use can be removed
from its row (`local-transcription.ts` in `@moxxy/desktop-host`,
`useTranscriptionSettings` and `DictationSection` in the desktop).

Read aloud speaks with the voice chosen in Settings → Voice. With Supertonic 3
(or any voice but Gemini) it reads sentence by sentence, as Voice Mode does.
A clock time such as 10:10, the number of a list item and a web address stay
inside their sentence: only a mark followed by a space ends one
(`IncrementalSpeechSegmenter` in `@moxxy/chat-model`). A table is read row by
row once it is complete, each row one sentence that names the column of every
value ("Claude: Wynik 9 z 9."; `speech-tables.ts`). A table may be written
without the pipes at its edges (`Agent | Wynik`): what makes it a table is the
line of dashes under every column name, so a sentence with a pipe in it is read
as a sentence. An address is never spelled
out: a link is said as a link to its site ("link do strony github", "a link to
github"), a bare domain as the site's name, and a link with its own text by that
text (`speech-text.ts` and `spoken-links.ts` in `@moxxy/chat-model`, which the
TUI and the Telegram and Discord voice replies use too). Supertonic reads
at 1.3 times its own speed, about 140 words a minute, and a reply of one or two
words at its own speed, because faster it blurs. It pads every sentence with
about half a second of silence on each side, so `@moxxy/plugin-tts-local` cuts
that to 30 ms before and 100 ms after the speech; with the queue's own pause
sentences follow each other after about a quarter of a second
(`speakingPace` in `voices.ts`, `trim-silence.ts`).
With Gemini Flash-Lite it sends the whole answer in one request, or in parts
of up to 3,000 characters cut between sentences for a long one, so it does not
spend a request per sentence against Gemini's rate limit. Each part is kept on
disk in `$MOXXY_HOME/cache/speech`, one WAV file per part, named by a hash of
the voice, model, language, pace and text, so hearing it again plays the file
and calls nothing. The store holds 500 MB; a file's modification time is when
it was last heard, and after each new file the ones heard longest ago are
deleted until it fits. A part that cannot be read or saved is synthesized
again; the store never stops speech (`speech-cache.ts` in
`@moxxy/desktop-host`, `useReadAloud` and `read-aloud-parts.ts` in
`@moxxy/client-core`).

When a turn marked "Agent continued" finishes without assistant text, tool
activity or a helper's activity, one neutral note says "The agent finished
without replying." The agent loop records it only after finishing, so live
clients and reopened history show the same note. A stopped turn, an error or
an exhausted account limit already explains the end and gets no extra note.
The terminal and messaging channels use the same wording; the note
does not become an assistant message or get read aloud by a channel.

A click on a link the agent wrote opens a small menu beside it, in the main
chat and the mini chat alike (`chat/ChatLink.tsx`, `chat/useLinkMenu.ts`,
`chat/link-menu.ts`). For a page: Open in Moxxy browser, Open in browser (the
default browser), Copy link. For a file on this computer: Open, Show in Finder
(File Explorer on Windows, the file manager on Linux), Add to agent, Copy path.
Cmd-click on a Mac, Ctrl-click elsewhere, skips the menu and does the usual
thing: a page in the default browser, a file in its app. Right-click opens the
menu too. A link the app cannot open (`mailto:`) reads as plain text.

The Mini Chat leaves Open in Moxxy browser out of a page's menu: the Moxxy
browser is in the main window, and opening a page there would pull that window
up, out of focus mode, and with the main window closed it would have to make
that window and wait until it listens. The focus
widget sets `MoxxyBrowserContext` to false (`chat/moxxy-browser-context.ts`),
and the menu reads it; everywhere else it is true.

A page never opens in a window of the app. A link used to go through
`target="_blank"`, and the main window turns a new window on a sign-in host
(github.com, accounts.google.com) into the in-app sign-in popup, so a link to a
pull request opened there; the mini chat refuses new windows, so its links did
nothing. Now the chat asks the host: `onboarding.openExternal` for the default
browser, `browser.showUrl` for the Moxxy browser. The pane lives in the main
window, the only window that offers it, so main sends that window
`browser.showUrl` with one id per click (and says the browser is unavailable
when the window is closed); the workbench shows the browser and the pane opens
the address in a new tab (`shell/surfaces/browser-requests.ts`), even when
the pane was not open yet. A pane opened for a link starts at the link alone,
without its home tab: with both, whichever page loaded last came to the front,
often Google. A tab an agent asks for (`browser.openTab`) takes the same way, so
an agent browses in any chat, also one the person is not looking at: the pane
starts out of sight (`shell/surfaces/useBrowserStarted.ts`) and what is on
screen stays. In the browser's own tab strip a tab is a share of the strip's
width (`22cqi`, the strip being a size container), not of the tab list: the list
is only as wide as its tabs, so a share of it left the list wider than its one
tab and the + for a new tab past an empty gap.

A file link is a `file://` URL or an absolute path, spaces and all: `/Users/…`
on macOS and Linux, `C:\…` or `C:/…` on Windows, and `file:///C:/…` reads as
`C:/…`. So does `/C:/…`, the way agents often write a link on Windows; left
as written, Windows looks for it at `\C:\…`, which is never there. Markdown drops a backslash before punctuation (`C:\Users\.config`
would read `C:\Users.config`), so before parsing, a link to a Windows drive gets
forward slashes, which Windows reads the same (`windowsLinkSlashes`).
A network path (`\\server\share`, `//server`) is not one: opening it
makes Windows sign in to that server. Open goes through the host, never the
browser: the file's own app for a type that only views or plays, otherwise the
file manager (`chat/local-file-link.ts`, `files.open`); Show in Finder always
only shows it (`files.reveal`). Add to agent attaches the file as the file tree
does, so a file outside the workspace is refused with a pointer to Attach file.
An action that fails leaves a short red note beside the link, "This file is not
there" for a missing file, otherwise "Couldn’t open this file" or "Couldn’t open
this link", with the host's reason under the pointer.

A file an agent cites as `:codex-file-citation{path="/abs/report.xlsx"}` (see
"In the conversation" in `docs/agent-connections.md`) becomes, before
parsing, a file link named after the file, so it opens like any other; its
`purpose` and locators (`sheet`, `range`, `page_number`) open the whole file.
A relative or network path shows as text, and Copy puts the file's path in its
place. A link to a line in a file (`a.ts:546`, `a.ts:415:12`, `a.ts#L546`), as
agents link code, opens that file.

`chat/trace/TraceEntry.tsx` maps an entry's kind to its side and owns the row.
The bubble is drawn by the block inside it (`UserBlock`, `AssistantBlock`).

The composer is one card on the same measure: a round add button, the field, a
dictation button, and a round button that sends. While a turn runs the send
button is Stop, and the field says a new message will queue. Attach, actions,
goal, auto-approve, voice conversation and mode are in the add menu. The
composer says what the next turn will do only when it is not the default: a
mode other than the default one, auto-approve on, or a goal waiting for its
objective. It says it the way a run says its state, as a toned dot and a line
of text (`.status-chip`), never as a filled capsule: amber for what runs
without asking, the accent for a goal. The model is read in the header.

A message sent while a turn runs waits as a chip above the field, with Edit,
Next and ×. Edit opens the whole message and its files in a dialog
(`QueuedMessageModal`), with the keys of the field: Enter saves, Shift+Enter
starts a new line, Escape cancels. The message keeps its place in the queue, and
what is in the field stays there. While the dialog is open the message is not
sent, and none behind it. If its turn comes meanwhile, the dialog says "The chat
is waiting for this message. It is sent as soon as you save or cancel." The Mini
Chat offers the same for the messages that wait in it.

While a chat starts for the first time, the field opens as soon as its
conversation is on screen; until then the loading screen stays. The field says
"Moxxy is starting. You can already write…", and a message sent then waits as a
queued chip over the line "This chat is still starting. Your message will be
sent as soon as it is ready." When the chat has not said yet whether its tools ask
first, the line says that too. "Auto-approve on" shows, and can be switched off,
while the chat starts. A line that starts with a slash and an armed goal
stay in the field, because only the runner knows what they mean. After a failed
start or a lost runner the field is locked, as before, and a message that still
waits says so: "This chat is not connected right now. Your message waits, and
will be sent when the chat is back."

Messages a chat did not take come back to the field with their files, after what
is already written there, each as its own paragraph. The field takes the
keyboard then only if no other field has it. How messages are kept, sent and
given back is in the [developer guide](developer-guide.md#writing-while-a-chat-starts).

While a turn runs and the agent keeps a list of steps, a thin bar sits above
the composer card and says where it is: "Step 2 of 3" and the step's text, or
how many are done once none is left. Pressing it shows the whole list under it.
It goes when the turn ends (`chat/composer/TurnStepsBar.tsx`,
`chat/useTurnSteps.ts`).

When the agent of an agent connection (Claude, Codex, OpenCode) uses the
person's computer with its own tools, the strip Moxxy's own Computer Use draws
sits at the top of the conversation: "Codex is using your computer", the app it
last named, and Stop, which stops the turn. Moxxy cannot pause that agent or
take over from it, so the strip offers neither. It shows from the agent's first
computer call in the turn until the turn ends, and only while Moxxy's own strip
is not shown (`computer-control/useAgentComputer.ts`, the call recognised by
name in `agentComputerUseOf` of `@moxxy/sdk`).

Files reach the composer four ways: the add menu, the file browser, a paste,
and a drop anywhere on the conversation, which says it will take them while
they are held over it (`chat/useFileDropZone.ts`, `chat/DropVeil.tsx`). A
dropped or pasted file crosses to the host as bytes, never as a path the
renderer names (`session.saveAttachment`). The sizes bound only those bytes
and are one table for the renderer and the host (`ATTACHMENT_LIMITS` in
`@moxxy/desktop-ipc-contract`: 8 MB for an image, 32 MB for another file); the
refusal says that Attach file takes a larger one, because a picked file goes
by its path at any size. A file that cannot be attached is refused when it is
staged, by name and with the reason, in an alert inside the composer card
(`chat/composer/ComposerAlert.tsx`); the rest of the batch stays. Only a folder
or a file that cannot be opened is refused by the host. A file the model cannot
take whole (too large, a scan with no text, an unknown binary) is never dropped
when the prompt is sent: it goes as a note naming its path on disk, so the
agent can open it with its tools.

An attachment in the conversation is drawn from what the runner sends, and the
runner sends a large one by name and size only (`eventForClient` in
`@moxxy/sdk/attachment-payload`), so no history page grows past a few
megabytes however many scans the chat holds. The file chip shows the real size.
An image whose bytes were left out is read back in slices when its thumbnail
is drawn (`chat/attachments/`, `chat.readAttachment`); until then, and if the
read fails, it is drawn as the file chip.

### The slash menu

A slash as the first character of the field opens a menu above it with four
named groups: the modes, the skills, the workflows and the run's actions. Typing narrows it,
the arrows move, Enter or Tab picks, Escape closes it and keeps the draft. It
opens without animation, because it is opened from the keyboard.

| Pick | What it does |
|---|---|
| A mode | Switches the session's mode. Not offered as a change while a turn runs. |
| Goal | Arms a goal: the next message is its objective. |
| A skill | Puts the skill's `@mention` in the field, ready for the rest of the prompt. |
| A workflow | Runs it in this run, through the run's own `/workflows run <name>`, so the result lands in the conversation and a step that needs a reply asks in the question card. Only workflows that are on are listed; the list is read each time the menu opens (`useSlashWorkflows.ts`). Typing `/workflows` reaches the action itself, never a workflow. |
| Auto-approve | Switches it for the session. |
| An action | Runs it. One that needs values opens its form; in the Mini Chat, which has no room for a form, its name stays in the field and the values are typed after it. |

A line typed in full does the same: `/plan <prompt>` and `/goal <objective>`
switch the mode first and then send, `/compact <words>` hands the action its
words, and `/workflows run <name>` runs a workflow. A line that starts with a slash and names none of these (a path) is
sent as written.

`chat/composer/slash/slash-commands.ts` holds what is offered (pure rules),
`useSlashMenu.ts` what a pick does, and `SlashMenu.tsx` draws it. The desktop
composer and the Mini Chat use the same three.

### Modes

Plan, goal and research are drawn with the same pieces as the default mode,
so no mode has a look of its own.

| Piece | Where | Rule |
|---|---|---|
| Name and hint | `chat/modes/mode-meta.ts` | One place says what a mode is called, what it does in one line and what the empty field asks for. A mode it does not know is shown by its id, tidied, with no claim about what it does. |
| Mode chip | `chat/modes/ModeChip.tsx` | In the composer's status row for every mode but the default: "Plan mode · read-only", "Goal mode · unattended", "Research mode". Its × goes back to the default mode. A mode that acts without asking takes the caution tone. |
| Mode menu | the add menu | Each mode by name with its one-line hint under it. |
| Outcome card | `chat/modes/ModeOutcomeCard.tsx` | What a mode hands back (a plan, a finished or paused goal, a research plan, a follow-up round) is a card with a title and its facts as chips, then the text. The signal tool call that precedes it is not drawn unless it failed. |
| Plan answers | `chat/modes/plan-next.ts`, `chat/modes/plan-dismissals.ts` | The plan nothing has followed offers "Implement" and "Run as goal", the one it recommends filled, then "Rewrite" and "Dismiss". Each way on switches the session's mode first and then sends the prompt, so the prompt cannot run as another round of planning. A goal run starts from the default mode, which is where it hands back. "Rewrite" puts a field in place of the answers for what does not fit (Enter sends, Escape goes back) and sends it in plan mode. "Dismiss" puts the answers away and tags the plan "Dismissed"; the agent is not told, and the dismissal is kept in this window's storage because only the desktop draws plan answers. Only the person moves past a plan: the agent saying more after it in the same turn leaves the answers in place, so a second or third plan offers the same four. They are not offered while a turn runs, while a question waits, or on an older plan. |
| Step note | `chat/modes/ModeNoteLine.tsx` | A phase of the run (goal started, research round, research complete) is one quiet line with a toned dot. |
| Agents | `chat/blocks/SubagentGroupView.tsx` | A fan-out lists its agents as rows: a state light, what the agent is working on, its tool and token counts, and its state. A research agent is named by its question. Its one-line summary ("2 agents finished, 1 failed") is `subagentGroupHeader` from `@moxxy/chat-model`, so the terminal says the same words. |

`chat/modes/mode-events.ts` reads the modes' own events out of the run's log
and says which message is an outcome and which event is a note. The desktop
asks for those events with `registerModeEvents()` at start.

### A question that blocks the run

When the runner waits on the person (a tool needs approval, a mode asks which
way to go on, a workflow wants a reply) the question is a card directly above
the composer, on the same measure and of the same make.

One model says what the card holds and one component draws it, for the desktop
and for the focus window alike: `chat/ask/ask-prompt.ts` turns the request into
a title, the text, the call and the answers, and `chat/ask/AskCard.tsx` draws
them. `chat/AskSheet.tsx` adds what only a dialog needs (the focus trap and
Escape); the focus window shows the same card beside the mark or at the head
of the Mini Chat.

What the agent wrote is read as prose. A tool's call is shown whole, never
summarised, in a monospace well that scrolls instead of wrapping
(`chat/ask/tool-call-text.ts`): the person approves exactly what will run. One
answer is filled, the rest are quiet pills, and the one that throws work away
is red. Asking leave to act marks the card amber; asking which way to go on
marks it with the accent. Focus goes to the safe answer, Tab stays inside the
card and Escape gives the safe answer.

### A Question from the agent

When the agent asks the person something (the `ask_user` tool, or a connected
agent's own question) the card sits in the same place and is of the same make,
titled "Question" with the accent mark (`chat/ask/QuestionCard.tsx`, placed by
`chat/QuestionSheet.tsx`). An approval the run is blocked on comes first; the
Question shows once it is answered.

Each question is a group: an optional short header as an accent chip, the
question as prose, the suggested answers as bordered chips (a picked one takes
the accent border and soft fill), and, where the question takes one, a field
for an answer of the person's own. Several questions stack in one card and go
out with one "Send answer". Send stays disabled until every question has an
answer, and its tooltip says which one is missing. A failed send says why in a
red line above it.

A Question blocks no action, so nothing in the card is safe to pick for the
person: no answer is preselected and Escape answers nothing. Focus goes to the
first suggested answer, Tab stays inside the card and ⌘↵ / Ctrl+↵ sends. The
question is read from the conversation's own events (`useQuestion` in
`@moxxy/client-core`), so every client of the conversation shows the same card
and the first answer from any of them closes it everywhere. A chat with an
open Question counts as waiting on the person in the sidebar and the
instrument bar.

An open Question stays visible when another turn becomes active; changing the
active turn alone never hides it. Codex's asynchronous questions appear while
it works. When it finishes after moving past the question, the card closes and
the transcript says "Question closed: the agent went on without an answer."
Writing a new message instead closes the earlier question, releases any turn
blocked on it, and leaves "Question closed: you sent a new message instead."
Stop closes the question with its turn. A final question still waits for an
answer, which reaches Codex before its next step.

The focus window shows the same card, after any approval, beside the mark and
at the head of the Mini Chat (`focus/FocusAskCard.tsx`, read by
`focus/useFocusAsk.ts`). There it is a group, not a dialog: it takes no focus
and no key, and drops the ⌘↵ hint, because the window floats over other work.
Picks and the field work as in the desktop, and Send answer sends. Its frame
is fixed, so the questions scroll inside it and Send stays in view below them.

Once answered, the card goes and the transcript keeps the decision: a quiet
bordered block headed "You answered", each question in muted text (with its
chip) and what the person chose under it in the text colour, their own words
in italics and quotes (`chat/blocks/AnsweredQuestionBlock.tsx`). It reads the
`question-answer` display `ask_user` returns, so it is never folded away like
an ordinary tool row.

### A voice conversation

The desktop concept has a handset before Focus mode. It starts and ends the
voice preview, and a card above the composer shows the status, microphone
control, and End. The composer microphone still opens the dictation preview.
When space is tight, the status and the actions use separate rows. Muting keeps
both rows in place.

Voice mode does not change the screen. While it is on, one card sits between
the conversation and the composer, on the composer's measure and of its make
(`voice-call/VoicePresenceRail.tsx`). At rest it is a capsule in the middle of
that measure: the mark, what Moxxy is doing, the microphone, and dots while a
tool runs. Under the pointer or the keyboard's focus it opens to the full card:
the tool at work on the left, and on the right a pill that ends the call. A call makes no
sound of its own while Moxxy works: the card shows the work, and the only thing
heard is the answer (`voice-call/voice-silence.test.ts`).

| Rule | Why |
|---|---|
| The card is always laid out at full size and cut to the capsule with `clip-path` | Nothing is measured or reflowed while it opens, and the conversation above never moves. |
| It stays open when the call needs the person (an error, a voice to install), on a narrow column, and where there is no hover | A control must never be reachable only by a gesture the device does not have. |
| It closes a moment after the pointer leaves, and opens at once | A pointer that slips off on its way to End does not lose it. |
| Why a call stopped is said once, beside the state, on up to two lines at every width; a reason longer than that, like any line of the card that is cut, gives all of itself in the tooltip (`components/tip/ClippedText.tsx`) | The reason is the one line here that has to be read, and text that is all there needs no tooltip. |
| The phone starts a call and the phone laid down ends one, in the header, the Mini Chat, the focus pill and here | One pair of signs for one pair of actions. |
| The microphone is a small round button beside the state, in the capsule, on or off: in the accent while it listens, cut and red while it is off, in every phase ("Speaking", "Thinking", "Working"…). Its tooltip says the state it is in, and while it is off a screen reader hears "…, microphone off" after the state (at rest the state itself reads "Microphone off"). Flipping it, by click or ⌘D, changes the same button in place, with no motion; it stays where it is as the card opens, and there is no microphone on the right. The capsule still hugs its state, so "Listening" becoming "Microphone off" moves it about 19px; its target reaches 24px to each side of its middle, so a second click in the same place still turns it back on | At rest only the capsule shows, so a microphone among the hidden controls could not say it was off while Moxxy thought or spoke. The card opens under the pointer that is already on the microphone, so it must not move away from it, and one place for it, on or off, is one thing to learn. |
| ⌘D / Ctrl+D turns the microphone off and on during a call, in the main window and in Focus Mode, also while typing; it is listed under Voice in the shortcuts sheet (`voice-call/useVoiceMicrophoneShortcut.ts`). Not ⌘M, which macOS keeps for minimizing the window, nor ⌘⇧M, which is Focus Mode | The microphone is the control a call reaches for most; a key reaches it without finding the pointer. |

`apps/desktop/src/styles.conversation.test.ts` holds the drawing rules that can
be checked in the stylesheet.

### A chat that needs you

A chat calls the person back twice: when it finishes its answer, and when it
stops to ask for a decision, which leaves its turn open
(`attention/calls-for-attention.ts`). The chat being read needs nothing. What
any other gets is decided in one place, `attention/attention-plan.ts`:

| Where the person is | The chat that calls | Chime | System banner |
| --- | --- | --- | --- |
| In the main window, reading that chat | the one on screen | no | no |
| In the main window | any other, or the active one while another view is open | yes | no |
| In the Mini Chat | the one it shows | no | no |
| In the Mini Chat | any other | yes | no |
| Elsewhere, the Mini Chat floating beside the work | the one it shows | yes | no: the widget shows it |
| Elsewhere | any | yes | yes |

Only the main process knows which window has the keyboard, so the renderer
asks it (`window.presence`) at the moment a chat calls; a main process that
cannot be asked counts as "in the main window". The chime is two soft notes
made in code (`attention/reply-chime.ts`), so there is no audio file to ship.
The banner is the system's own notification, silent, headed by the chat's name
and carrying the answer's first line or "Waiting for your decision."; a newer
one for the same chat replaces the older, and a click brings the main window
forward on that chat (`attention/show-banner.ts`). A chat removed while it
answered calls for nothing, and an answer followed at once by its queued
message calls only when the last of them is done.

While the main window has the keyboard, a chat that calls also gets a toast in
the top-right corner, under the header bar, with the same words as its banner;
a click opens it.

Each of the three has its own desktop preference, all on by default and
switched in Settings → Preferences → Notifications: `replySound` for the
chime, `inAppToasts` for toasts inside Moxxy and `systemNotifications` for the
system's own notification (macOS, Windows or Linux) while Moxxy is in the
background. Turning one off silences only that one, for chats and for
`app.notice` alike; with toasts off, a notice that arrives while the main
window is in front shows nothing rather than falling back to a system
notification.

### Toasts

A toast is a short note about work that finished while the person was
elsewhere in the app: a chat's answer (above) or work the host ran in the
background, such as the Whisper download. The host sends that work as an
`app.notice` (an id, a tone, a title, words and, optionally, the Settings
section it is about); `notices/useAppNotices.ts` shows it as a toast while the
main window has the keyboard (when in-app toasts are on) and hands it to the
system as a banner otherwise (when system notifications are on). One store holds the toasts
(`notices/toast-store.ts`): at most three, in the top-right corner clear of
the composer, newest at the bottom, a newer one
with the same id replacing the older; they leave on their own after six
seconds, an error after ten. `notices/ToastStack.tsx` draws them.

## The work panel

The terminal, the file browser, the diff and the browser share one panel on the
right. Closed, it draws nothing and takes no room. The run's header has the
button that shows and hides it, and ⌘J / Ctrl+J does the same; both call one
toggle (`shell/useWorkbench.ts`), which reopens the pane that was last in use.
The panel still opens by itself the first time the agent drives its browser or
terminal.

The terminal is drawn on the panel's own background in the palette's colours
(`shell/surfaces/terminal-theme.ts`), and repaints when the theme changes; it
has no frame or colour of its own. It opens with the word Moxxy, set in block
characters two rows high, and one line that says the agent shares it
(`shell/surfaces/terminal-welcome.ts`).

The padding around the terminal belongs to a frame (`.term-pane__host`), never
to the box xterm is mounted in (`.term-pane__mount`): xterm works out its rows
from that box's height, so padding on it adds a row that is cut off at the
bottom.

In zsh and bash the agent's commands appear as typed and nothing else: the
shell reports the end of a command in a control sequence the terminal does not
draw (`packages/plugin-terminal/src/shell-hooks.ts`). Other shells, and
Windows, still show the tool's end marker.

Its width is never animated: the terminal measures its columns when it mounts.
The closed panel stays in the layout at zero width instead of being removed,
because the browser parked inside it has to keep painting to keep its pages.
The window owns one work panel. Leaving a chat for Settings, Skills or MCP
parks its browser there. Returning shows the same live pages, with the active
tab, history and form contents intact. Channel chats use this panel too.

### Shared media

Media is a fifth pane beside Terminal, Files, Diff and Browser, also found by
name in ⌘K. Five labelled tabs are wider than the strip at the panel's default width, so
below that width an inactive tab is drawn as its icon alone, named by its
tooltip and for assistive tech; the open tab keeps its word, and every tab
stays in view (`@container bench-tabs` in `styles.css`). It belongs to the current chat, including its older history, and
does not open automatically when the agent captures a screen. Its three
sections — Media, Files and Links — use the existing recessed segmented
control. Search and the All / You / Agent sender filter sit below it; changing
chats resets these controls. Typing and switching filters do not animate.

Images form a responsive square grid under quiet month headings. Only visible
tiles and their immediate neighbours request thumbnails, one at a time per
chat, in the order the tiles asked. A tile that leaves the view before its turn
is never asked for, and asks again when it comes back. While an image opens in
the preview, no new thumbnail starts, so the image waits for one thumbnail at
most; closing the preview or moving to another image stops reading the old one
(`thumbnail-queue.ts` in client-core). The host shrinks PNG and JPEG and
draws any other image up to 1.5 MB whole. For a larger image of another type
(a BMP scan, a WebP, a GIF) it answers with no thumbnail before reading it,
and the tile draws its own: it reads the image slice by slice in its turn
(up to 32 MB), the window decodes it and draws a copy of at most 640 px, a
PNG when it has transparency and a JPEG otherwise (`shrink-image.ts` in the
Media pane). That read stops at the next slice when the tile leaves the
view, and when an image opens in the preview, after which it starts over. An
image the window cannot draw either keeps its icon and is not read again
until it changes. The tile shows its drawing at once and hands it to the host
(`chat.saveMediaThumbnail`), which keeps Electron's own copy of it (bytes it
cannot read are refused) beside its other thumbnails, so the next look, also
after a restart, does not read the image again. A picture file's drawing is
kept only for the version of the file it was drawn from, and every tile of a
picture file names that version, so a rewritten file gets a new thumbnail in
the window and on the disk. Every chat's thumbnails together are kept to
about 500 MB: a thumbnail is dated when it is shown, and the room is checked
at start and every 32 thumbnails written, when those shown longest ago are
removed until the rest fit. Between two checks the thumbnails written since
can pass the limit by up to 31 thumbnails (usually a few MB); on Windows a
thumbnail being read at that moment stays until the next check. A small spark marks
an agent image without making its tile a different colour. Clicking opens the
existing image preview, with previous/next controls and arrow keys through the
filtered images. If an image file is unavailable, the pane shows a notice. Clicking
the tile again retries the read, so restoring the file makes it available immediately.
File and link rows share one layout: a quiet icon, a truncated
name, then size or host and date. Missing local files say so and cannot open.
Links open through the same link menu as in the chat; the library never fetches a page preview.
Empty, loading, search-without-results and read-error states are distinct.

The full log is indexed into a disposable cache per chat that holds no
attachment bytes; an attached file is copied there only when it is opened. Completed messages supply links; code and pages merely visited
by browser tools do not. Repeated images and links appear once. Rebuilding
the cache never rewrites the conversation.

A picture a message shows from a file on this computer (`![alt](/path/picture.png)`,
also `%20`-escaped or as a `file://` address) is listed as an image too. The
chat cannot load a local path itself, so it asks the host for the picture by the
address the message wrote (`p:<address>`); the host reads only a picture file
(PNG, JPEG, GIF, WebP, BMP, AVIF or SVG, up to 32 MB) that this chat's own
messages showed, and opens on a click in the same preview as every other
picture in the chat. The host reads the file only where each slice of it lies
(a slice of 1 MiB of base64 is 786,432 bytes of the file), so it never holds a
whole picture, and every slice names the file's version: when the file changes
while it is read, the chat starts over rather than join two versions. The
window keeps the pictures it read up to about 20 MB together, letting the least
recently shown go first; a larger picture is read again when it comes back. While it is read the message says "loading image…"; a file
that is gone, too large or not a picture shows its description with "image not
available" instead of a broken image. A relative address and a picture from the
web are drawn as the message wrote them.

Every read the pane makes (the list, each thumbnail, each slice of an image)
first checks that the chat is one this desktop shows, and refuses any other.
A plain chat is checked from its own description, its log and the desk file
(`canReadSession` in workspace-registry), so the check does not grow with the
number of chats on the computer; an older save, an unusual id, or a hidden or
unknown chat gets the answer of the full chat listing, which is the same answer
the desk list gives. Nothing about a chat is remembered between reads, so a
removed chat stops being readable at once.

### Agents

Agents is the sixth pane, also found by name in ⌘K ("background work", "helpers"). It lists the times the agent set itself to come back ("Scheduled"), then the chat's helpers and the commands its agent left running, those that run now first (`shell/surfaces/agents`). It is drawn with the Media pane's pieces: the same header with its count, captions in the muted text colour, and rows with the icon on a 32 px tile, the name and one line under it. A state is a dot and a word (an accent dot running, green done, red failed), the way a run says its state. A scheduled wakeup says when the agent comes back and how soon ("Back at 22:59 · in 3 min", or "Next at" for one that repeats), read from Claude's own list of what it set (`SessionInfo.scheduledWakeups`, from its `Stop` hook); Moxxy cannot cancel one, so the row has no control, and the agent cancels it when asked in the chat. Picking one opens its mini chat: a helper's task in a bubble on the right, what it said and the tools it called in order, then its answer; for a command, what it printed last (its line is the heading, and the agent's summary shows only when it says more). While the command runs that text is read again each second, and the view follows its end for as long as it is scrolled there. A running work has Stop; nothing here writes to the agent. When a Stop does not go through, a red line under the state says "Couldn't stop it. It is still running." until Stop is pressed again or the work ends. Durations count up while something runs and do not animate otherwise. "Show in chat" scrolls the chat to the "Agent continued" entry the work opened, and marks it a moment.

In both Running and Earlier, helpers appear first. Background commands share a collapsed row labelled “1 command” or “3 commands”, with its terminal icon aligned to the helper tiles. Expanding it reveals the commands in their usual order, indented 16 px. Selecting a command opens its output, live while it runs, and its Stop button. Each section remembers its own expansion while the list updates and when returning from a detail. An empty section has no command row.

In a helper's mini chat, consecutive tool calls fold into one row. While the helper works, the latest group names its last reported action ("Reading package.json") beside the count. A message or the end of the run settles the row to its count. The main chat also names the latest pending action when several tools overlap. Shell arguments and full paths are available in the details. In the main chat the expanded history includes the failure count, the total and the individual attempts. Each row opens in place to show its calls in order, even while the helper is still adding to it. The task, messages, answer and any error stay visible.

In the chat, "Agent continued" is one chip without a box under it (its prompt is its name). When it says which work ended, clicking it opens that work here; a turn the agent woke itself up for reads "Agent continued · Scheduled check-in". Above the message box, drawn as the steps bar is (the lead in the text colour, the rest muted, 18 px), one quiet line says what runs in the background ("In the background npm run dev") and another when the agent comes back by itself (a clock, "Back at 22:59 · in 3 min", what for, and how many more are set); each opens this pane. The running dot breathes in opacity the way the mark does and holds still under reduced motion. The pane does not open by itself.

No control or note draws a text glyph or an emoji for an icon (✕, ⚠, ✓, ⛶, 📣): they come from the one icon set, `Icon` in `@moxxy/desktop-ui`, so their weight and size match the rest. The terminal, Telegram and Discord, which have no icons, keep their characters.

## The other views

Every view outside the conversation is built from one small kit, so they read
as the same app.

| Piece | Where | Rule |
|---|---|---|
| Labels | everywhere | Sentence case. No label is set in capitals or tracked out; `styles.type.test.ts` holds that for the stylesheet and for inline styles. |
| Sidebar row | `IndexRow` in `shell/IndexColumn.tsx` | One row for a settings section, an automation or a channel: the run row's fill when open, an optional icon, state light and note. A settings section always has its icon. |
| Sidebar caption | `IndexGroup` in `shell/IndexColumn.tsx` | A caption over a group of rows is small and dim, with no icon, so it never reads as a row. A list whose groups each hold one row draws no captions. |
| State chip | `.tag`, `components/StateToggle.tsx` | A state is a word in a filled pill, toned good, bad or warn. The chip that switches a workflow, schedule or webhook on is the same chip. |
| Table | `.data-table`, `.data-row` | Fixed tracks for the trailing columns, so a head sits over its cells. |
| Approvals | `workflows/WorkflowApprovals.tsx` | Shown only while a workflow waits on the person. |
| Schedules | `automations/schedules/` | Cards in the Settings look (`Row`, `CardGroup`), not a table: the person's own under "Yours", then "From workflows and skills", which are read-only (no Delete, no session picker) because their source rewrites them. A card says its repeat in words ("Every 30 minutes", "On weekdays at 08:30", `cron-words.ts`; a cron with no words shows as the cron), and under it the window, next and last run on one line, cut, with everything in its tooltip (`scheduleRowView`). The list reads itself again every 30 s, as often as the scheduler checks. Delete asks first. |
| New schedule | `automations/schedules/NewScheduleModal.tsx` | Opened from the bar and from the empty list. One question per field, in the order a person thinks: what Moxxy should do, how often (repeats from a list, a cron only under "Custom"), optionally between which two dates, the name (filled from the prompt, kept a valid slug as it is typed), where it runs. A sentence at the foot says what will happen before anything is saved. A field says what is wrong under itself once it was left, and all of them when Create is pressed; the host checks again with the scheduler's own rules (`scheduleDraftProblem`) and its reason shows in the dialog, which stays open. ⌘↵ / Ctrl+↵ in the prompt creates. The rules are `schedule-form.ts`, the state `useScheduleForm.ts`; the form only draws. The dialog pops in (`.moxxy-modal--pop`: from `scale(0.96)` and no opacity, centred, in `--motion-overlay` on `--ease-out`), only fades under reduced motion, and leaves at once. |
| Provider groups | `CardGroup` in `settings/settings-primitives.tsx` | Providers is two lists, not one, split by how the person signs in: "SDK · OAuth login" (an agent app on this computer, on its own sign-in) above "API · API key login" (a model Moxxy calls with an API key, or one on this computer). The names live in `settings/provider-kinds.ts`, shared with the model picker, so a kind is called the same everywhere; ⌘K still finds them by the old words ("coding agents", "model providers"). People using Moxxy need not know how either works, so no line explains a kind: the name is enough. Each has a quiet heading with its count; a hairline and 20 px of air sit between them, so the split reads before any row does. A kind with no rows shows no heading. No motion: it is a list. |
| Model picker providers | `chat/agent-picker/ProviderModelGrid.tsx`, `useConnectedProviders.ts` | The provider column of the model picker (Model & usage, and a channel's model) lists only the providers Settings → Providers shows as connected — an agent installed and signed in, a provider whose key resolved, a local server that answers — read from the same `settings.providers` answer through `isProviderConnected` in `@moxxy/client-core`, so the two never disagree. The running provider always stays. It splits them the way Providers does: "SDK · OAuth login" above "API · API key login". Each heading is the kind's name alone, in the text colour, and a hairline with a little air sits between the kinds, so the split reads before any provider does. A kind with none shows no heading. An agent that has yet to say whether it is signed in (`isProviderChecking`, the row Settings shows as "Checking…") keeps its place in the list, dimmed, with the accent ring where the running provider has its green dot, and cannot be picked. Its name brightens when it answers, and the row leaves only when it is signed out, missing or too old. The running provider can always be browsed, but until it answers it has the ring too, instead of the dot. After 30 seconds the ring gives way to "no answer"; Moxxy goes on asking, so the row still turns into one to pick by itself. Until Settings answers, one line with the same ring ("Checking providers…") stands under the running provider; when Settings cannot answer, every provider shows rather than none. |
| A switch that waits | `chat/agent-picker/providerSwitch.ts`, `shell/instrument/Telemetry.tsx` | Switching to an agent asks it first whether it is signed in. When that takes longer than 200 ms, the header shows the accent ring and "Checking Claude…" beside the model the chat still runs on, until the switch is made or a toast says why it was not. It belongs to that chat, also when it is left and opened again. The last pick counts: an agent that answers after another model was picked changes nothing. In a narrow bar only the ring stays. |
| An agent that has not answered at the start | `chat/agent-picker/useOwnAgentAnswer.ts`, `shell/instrument/Telemetry.tsx` | A chat whose own agent has not said yet whether it is signed in opens all the same. The header shows the same ring and "Checking Claude…"; its tooltip says that a message waits for the answer. After 30 seconds the ring gives way to "No answer from Claude", in the same quiet text, and the tooltip says that another model can be picked. The 30 seconds count once for each start, also when the chat is left and opened again. It goes away as soon as the agent answers, and a signed-out agent is reported in its own place instead. |
| Agent connection | `settings/agents/AgentConnectionRow.tsx` | Claude, Codex and OpenCode each get a row in the "SDK · OAuth login" group at the head of Providers: the agent's name with its state as a chip beside it (so the line under the name has the whole width and stays one line), one line under it (the account it is signed in to and the version, or what is wrong), the one action that moves it on (Install, Update, Sign in, Check again) and a menu with "Sign-in and settings" and, while it is signed in, "Sign out" (asks first; `provider.logout` has every runner end the agent's live sessions through `provider.closeAgentSessions`, since a running `codex app-server` would write the account back, then runs `moxxy login logout <provider>`; not while a turn runs). One "Check for updates" button on the group's heading checks every agent; the agents are also checked again when a sign-in from Settings ends and when the person comes back to the window (at most every 30 seconds), so a sign-in done in a terminal shows without a click. While its CLI installs or updates, a thin bar under the line fills as the installer reports a percentage, or slides while it says none. After an install fails, the row offers Try again. Show details reveals one diagnostic, such as the name of a missing command. The full output goes to the local install log. The state comes from the runner (`ProviderEntry.agentCli`) and from the install this window runs (`agentConnectionView` in `@moxxy/client-core`). |

### The focus window

The focus window is the desktop continued in a small window, not a second
design. It is its own document, so it repeats the palette
(`focus/focus-styles.ts`), and `focus/focus-look.test.ts` fails when that copy
and `styles.css` disagree.

| Piece | Rule |
|---|---|
| Mini Chat | The same `Transcript`, mode cards and plan answers included (`registerModeEvents()` runs here too), in a rounded card. |
| Header | Back on the left, the mark in the middle, and on the right the voice conversation and the main window, in equal columns so the mark stays centred. The voice button is the desktop header's: a phone, "Voice conversation", lit with the accent and named "End voice conversation" while a call is on. A call started here is held here; the mark then shows what Moxxy is doing. It is absent where a conversation cannot be held. During a call the phone is laid down, here and on the pill. |
| Composer | The desktop composer's card, field, slash menu and send button (`.cmdbar__card`, `SlashMenu`, `SendButton`): Stop while a turn runs, and Enter queues. The add menu and dictation are left out. Files dropped on the Mini Chat are attached by the desktop's rules, with the same alert. |
| What the next turn does | The mode chip and "Auto-approve on" above the field, read from the session (`focus/useFocusSessionState.ts`, `client-core` `autoApprove.ts`), so a switch made on the desktop, in the TUI or by a bot shows here. |
| Placeholder | One rule for both composers (`chat/composer/composer-placeholder.ts`). |
| Questions | The same card as the desktop (see "A question that blocks the run"). |
| Reply bubble | One plain line, by the rule the run list uses (`lib/plain-line.ts`). |
| Tooltips | The same layer, mounted in `focus/focus-main.tsx`. |

## Where the values live

The desktop has its own palette pair, `desktopTokens` and `desktopDarkTokens`,
in `packages/design-tokens/src/desktop.ts`. The shared `tokens` and `darkTokens`
in the same package are the framework-neutral default, and the redesign does
not change them.

Both desktop palettes keep the shared token shape, so every CSS variable the
renderer already reads keeps resolving. `apps/desktop/src/styles.css` declares
those variables, and a parity test in the design-tokens package fails when the
stylesheet and the palette disagree. The same package tests colour contrast for
every palette against WCAG 2.1.

## Steps

1. **Foundation** (done): palette, typeface, radii, type scale and motion.
2. **Shell** (done): the rail is gone, the sidebar is a run list, the account
   menu and the palette lead everywhere else, and the header is lower.
   `PRODUCT.md` changed in the same step, because it names the desktop's
   primary navigation.
3. **Conversation** (done): bubbles, quiet work lines and the one-card
   composer.
4. **Right panel** (done): the work panel is gone while closed and opens from
   the run's header.
5. **Other views** (done): Settings, Extensions, Automations, Apps, Channels
   and onboarding share one kit, and the focus window wears
   the desktop palette.
6. **Review pass** (done): voice and focus mode on the header, one tooltip
   layer that is never clipped, settings sections with icons, plan, goal and
   research drawn with the conversation's own pieces, the blocking question as
   a card, and copy on quotes, code and tables.
7. **One app in every window** (done): the focus window uses the desktop's
   composer, question card and tooltips; the question shows the whole tool
   call; voice mode is a card above the composer; the terminal takes the
   palette; a finished plan offers to be carried out.
8. **In reach of the keyboard** (done): a slash menu for modes, skills,
   workflows and actions in both composers; the next turn's state as a dot and a line; a
   voice button in the Mini Chat header; the terminal greets with the mark,
   keeps its last row in view and no longer shows the agent's end marker.
9. **Found by name** (done): the palette finds every option by its own name
   and opens the section that holds it; Providers are the first section of
   Settings; first run is one form with no sidebar.
10. **First run for everyone** (done): one question in plain words (a plan, a
    free model, an API key) instead of six steps; no welcome, folder or
    closing screen.

## Voice settings and connection migration

Voice is one page with no sections to switch between: the Voice Mode engine,
then the dictation models, then the voices that read replies aloud. Each model
is a row with its name, one line on what sets it apart, an In use badge and one
action; a row's fields sit below it. The OpenAI key lives in the OpenAI row and
says that GPT-Live uses it too. While GPT-Live is the engine, a note replaces
the read-aloud rows, as that engine speaks with its own voice. The password
fields and actions use the existing input and button primitives, card border and
text tokens. Saved-key state and failures are written in text, not conveyed only
by colour. Each option is indexed for
⌘K. Existing read-aloud choices remain available. API billing is explained inline;
there is no paid-use modal. Recovery from the retired ChatGPT sign-in shows an
inline explanation in the provider form; a successful move uses the normal toast.

Account shows the personal plan from the signed-in user's Clerk session when available. Manage account opens the Clerk user profile. With Billing for users enabled, the profile also manages the personal subscription and payment methods. Configure user plans in Clerk Dashboard under Billing. For development, use Clerk's development gateway. Account access during setup requires only the publishable key.

Desktop features tied to a personal plan use `usePersonalFeature(slug)`. Device sync checks `device_key_sync` on automatic uploads and manual save and restore. A signed-in user can remove an account backup after losing the feature. Local model connections and the local assistant work offline.

API key forms and Account → Device sync share the same account-wide checkbox. It is checked by default for signed-in users. Turning it off asks for confirmation because it removes the account copy of the keys. The local vault keeps its entries.

Env Share uses the question dock and a masked field. The card identifies the vault entry and why it is needed. Save and Skip resolve the request. A footer explains local encryption and that Env Share keeps the value out of model requests. Screen readers announce this footer with the password field. The transcript shows only the receipt.

## MCP server sources

In **Extensions → MCP**, each server row has a button that tests its saved Moxxy entry. If the chat's agent (Codex, Claude Code or OpenCode) has its own entry with the same name and Moxxy offers its tools, a picker appears below the connection status. It is labelled **Source for new chats** and offers "<Agent> entry" (the default) or "Moxxy entry". The pick applies to new chats with any agent. The row also shows which entry the open chat uses. When the agent's own entry is not working, one line says so ("Codex's own godot is not working, so chats use the Moxxy entry."). A test reports the Moxxy result inline and says when the chat uses the other entry. While the agent is still being asked (Claude can take up to 5 s to start its servers when no chat is open), a skeleton the size of the picker holds its place; a picker already shown stays while it is asked again.

The **Add MCP server** dialog opens on **Describe**, which accepts a description or documentation link. **Paste config** accepts an MCP endpoint or server JSON and shows the result for each entry. Refreshing the settings list keeps the open dialog and its ongoing task mounted. Describe runs in a temporary session with the current chat’s model and auto-approval setting. Show one live status, approval or question cards inside the dialog, and the saved server and tool count when setup finishes. Keep the description available for retry after a failure. The task does not appear in chat history.
