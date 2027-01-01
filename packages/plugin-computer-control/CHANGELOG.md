# @moxxy/plugin-computer-control

## 0.56.0

### Patch Changes

- Updated dependencies [cd916ea]
- Updated dependencies [9712c69]
- Updated dependencies [a8eb123]
- Updated dependencies [07235a8]
  - @moxxy/sdk@0.56.0
  - @moxxy/jev@0.2.30

## 0.55.1

### Patch Changes

- edb63b6: Computer Use on Linux: a button that ignores the first click gets a real mouse click when it is clicked again, also while a text cursor blinks in the same window.
- Updated dependencies [54efba6]
  - @moxxy/sdk@0.55.1
  - @moxxy/jev@0.2.29

## 0.55.0

### Patch Changes

- 658f3ef: A chat with nothing to do for 15 minutes gives its memory back and stays in the list. Open it or write to it, and it goes on in the same mode, on the same connection and with what you allowed.

  For plugin authors: with the `onIdleCheck` hook of `@moxxy/sdk` a plugin says whether it still needs the process of its chat. A plugin with an `onShutdown` and without this hook keeps that process running.

- Updated dependencies [a7af989]
- Updated dependencies [a7af989]
- Updated dependencies [a7af989]
- Updated dependencies [a7af989]
- Updated dependencies [658f3ef]
- Updated dependencies [a7af989]
  - @moxxy/sdk@0.55.0
  - @moxxy/jev@0.2.28

## 0.54.1

### Patch Changes

- Updated dependencies [a82e594]
  - @moxxy/sdk@0.54.1
  - @moxxy/jev@0.2.27

## 0.54.0

### Patch Changes

- Updated dependencies [f5af1a3]
- Updated dependencies [8210cb3]
  - @moxxy/sdk@0.54.0
  - @moxxy/jev@0.2.26

## 0.53.1

### Patch Changes

- @moxxy/sdk@0.53.1
- @moxxy/jev@0.2.25

## 0.53.0

### Patch Changes

- Updated dependencies [8040fdd]
  - @moxxy/sdk@0.53.0
  - @moxxy/jev@0.2.24

## 0.52.0

### Patch Changes

- Updated dependencies [7311945]
- Updated dependencies [0c5189b]
- Updated dependencies [9769ca1]
  - @moxxy/sdk@0.52.0
  - @moxxy/jev@0.2.23

## 0.51.0

### Patch Changes

- Updated dependencies [31d5aa3]
- Updated dependencies [e3b63ab]
- Updated dependencies [f31e2fc]
  - @moxxy/sdk@0.51.0
  - @moxxy/jev@0.2.22

## 0.50.5

### Patch Changes

- @moxxy/sdk@0.50.5
- @moxxy/jev@0.2.21

## 0.50.4

### Patch Changes

- Updated dependencies [f5fc936]
  - @moxxy/sdk@0.50.4
  - @moxxy/jev@0.2.20

## 0.50.3

### Patch Changes

- Updated dependencies [7705890]
  - @moxxy/sdk@0.50.3
  - @moxxy/jev@0.2.19

## 0.50.2

### Patch Changes

- @moxxy/sdk@0.50.2
- @moxxy/jev@0.2.18

## 0.50.1

### Patch Changes

- @moxxy/sdk@0.50.1
- @moxxy/jev@0.2.17

## 0.50.0

### Patch Changes

- Updated dependencies [13507cf]
  - @moxxy/sdk@0.50.0
  - @moxxy/jev@0.2.16

## 0.49.2

### Patch Changes

- @moxxy/sdk@0.49.2
- @moxxy/jev@0.2.15

## 0.49.1

### Patch Changes

- Updated dependencies [15bc6b1]
  - @moxxy/sdk@0.49.1
  - @moxxy/jev@0.2.14

## 0.49.0

### Patch Changes

- Updated dependencies [ee0e285]
- Updated dependencies [2a163eb]
  - @moxxy/sdk@0.49.0
  - @moxxy/jev@0.2.13

## 0.48.4

### Patch Changes

- @moxxy/sdk@0.48.4
- @moxxy/jev@0.2.12

## 0.48.3

### Patch Changes

- Updated dependencies [757d4d0]
- Updated dependencies [98ecfa5]
  - @moxxy/sdk@0.48.3
  - @moxxy/jev@0.2.11

## 0.48.2

### Patch Changes

- @moxxy/sdk@0.48.2
- @moxxy/jev@0.2.10

## 0.48.1

### Patch Changes

- @moxxy/sdk@0.48.1
- @moxxy/jev@0.2.9

## 0.48.0

### Patch Changes

- @moxxy/sdk@0.48.0
- @moxxy/jev@0.2.8

## 0.47.1

### Patch Changes

- Updated dependencies [89457c4]
  - @moxxy/sdk@0.47.1
  - @moxxy/jev@0.2.7

## 0.47.0

### Patch Changes

- Updated dependencies [1e49040]
- Updated dependencies [5f83fb5]
- Updated dependencies [3879896]
- Updated dependencies [24bd7f3]
  - @moxxy/sdk@0.47.0
  - @moxxy/jev@0.2.6

## 0.46.0

### Patch Changes

- Updated dependencies [546836d]
  - @moxxy/sdk@0.46.0
  - @moxxy/jev@0.2.5

## 0.45.0

### Patch Changes

- e75cf4e: macOS: a click, drag or double-click in a background app no longer ends with a stray extra click. On macOS 27 the press that wakes up a browser before a background gesture landed in the app's own view after the gesture; it now lands far outside every window and screen.
- a06de31: Asking for an app again no longer takes back a level the person already approved. A browser granted full control stayed full only until the model called `computer_request_access` for it once more without `full_access`; that later grant came back read-only, typing into the page was then refused, and the model went round asking again. The grant now keeps the highest level approved in the conversation.
- a06de31: A tool can now narrow what "allow for this session" grants: `PermissionRule.sessionScope` names the input keys a session grant is tied to, so only the same request passes unasked later. The desktop honours it. `computer_request_access` uses it, because approving it grants access by itself: allowing one request for the session lets that same request through again, while another app, full control, the clipboard or system chords still ask.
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
- Updated dependencies [d118b03]
- Updated dependencies [2160501]
- Updated dependencies [2b9c87f]
- Updated dependencies [332e4c2]
- Updated dependencies [a06de31]
- Updated dependencies [066a949]
- Updated dependencies [fa44b8c]
  - @moxxy/sdk@0.45.0
  - @moxxy/jev@0.2.4

## 0.44.0

### Patch Changes

- Updated dependencies [d70839e]
  - @moxxy/sdk@0.44.0
  - @moxxy/jev@0.2.3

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
  - @moxxy/jev@0.2.2

## 0.42.1

### Patch Changes

- @moxxy/sdk@0.42.1
- @moxxy/jev@0.2.1

## 0.42.0

### Patch Changes

- Updated dependencies [1bde2f6]
- Updated dependencies [ac81f33]
- Updated dependencies [2f408fa]
- Updated dependencies [f529046]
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
  - @moxxy/jev@0.2.0

## 0.41.3

### Patch Changes

- Updated dependencies [6fefc59]
  - @moxxy/sdk@0.41.3

## 0.41.2

### Patch Changes

- @moxxy/sdk@0.41.2

## 0.41.1

### Patch Changes

- @moxxy/sdk@0.41.1

## 0.41.0

### Minor Changes

- 46136ab: Add an independent Windows x64 Computer Use helper with explicit window and observation targets, bounded UI Automation, capture metadata, input cancellation and desktop ownership. Preserve existing macOS operations and clean screenshot files after conversion failures.

  Preserve unchanged window identities, reject changed control values, explicitly restore minimized windows, support verified background EDIT value changes, and wait locally for focus without replaying interrupted input. Native protocol v2 separates active execution deadlines from human waiting and supports explicit pause/resume. An independent guardian retains the injected-input ledger across worker termination.

  Move accessible pause/resume/stop controls into a non-activating native guardian panel. Add an installed-application catalog and explicit reuse/new-instance launching with correlated window results instead of command-text interpolation.

  Expose session/turn-owned Computer Use state and human controls through an optional SDK service, runner protocol v12 and validated workspace-specific desktop IPC. Preserve stopped-turn tombstones and ordinary chat compatibility when the service is absent.

  Add filtered, observation-scoped accessibility reads and Windows-specific request guidance. Offer a consent-based offline Computer Use upgrade from full Windows installers with private dependencies, hash checks, backups, npm ledger alignment, isolated runtime verification and interrupted-update recovery; leave other extensions and user credentials untouched.

  Add semantic UIA action receipts with modal-safe execution, bounded accessible text reading and literal selection, and explicit window typing that rejects protected focus. Distinguish native-panel Stop from a process failure and present exact-turn human controls in the desktop chat surface.

### Patch Changes

- 9039517: Preserve model-facing schema bounds and null alternatives, ship Windows Computer Use schemas with the extension, and distinguish invalid observation references from focus changes. Add installed-tool and real Notepad typing regression coverage.
- 942df0d: Prevent Windows Computer Use from terminating when an observed control contains more than 512 UTF-16 code units. Preserve bounded Unicode text through an owning Windows Runtime string and cover truncation with native and installed-fixture regression tests.
- Updated dependencies [9039517]
- Updated dependencies [c6ee82d]
- Updated dependencies [b01809e]
- Updated dependencies [46136ab]
- Updated dependencies [f13cda7]
- Updated dependencies [ba473d9]
  - @moxxy/sdk@0.41.0

## 0.40.0

### Patch Changes

- Updated dependencies [7e47604]
  - @moxxy/sdk@0.40.0

## 0.39.0

### Patch Changes

- Updated dependencies [1d983d9]
  - @moxxy/sdk@0.39.0

## 0.38.0

### Patch Changes

- Updated dependencies [971fd32]
  - @moxxy/sdk@0.38.0

## 0.37.2

### Patch Changes

- Updated dependencies [84dd2c5]
  - @moxxy/sdk@0.37.2

## 0.37.1

### Patch Changes

- Updated dependencies [e80b9d6]
- Updated dependencies [abd9482]
- Updated dependencies [5e4ca9f]
  - @moxxy/sdk@0.37.1

## 0.37.0

### Patch Changes

- Updated dependencies [78938f8]
  - @moxxy/sdk@0.37.0

## 0.36.1

### Patch Changes

- @moxxy/sdk@0.36.1

## 0.36.0

### Patch Changes

- Updated dependencies [bc7844e]
  - @moxxy/sdk@0.36.0

## 0.35.4

### Patch Changes

- @moxxy/sdk@0.35.4

## 0.35.3

### Patch Changes

- @moxxy/sdk@0.35.3

## 0.35.2

### Patch Changes

- @moxxy/sdk@0.35.2

## 0.35.1

### Patch Changes

- @moxxy/sdk@0.35.1

## 0.35.0

### Patch Changes

- Updated dependencies [57f0810]
  - @moxxy/sdk@0.35.0

## 0.34.0

### Patch Changes

- 68f7e20: Make two flaky tests deterministic.

  The screenshot test shelled out to the real macOS `screencapture`, so it needed a display, the host to be macOS, and Screen Recording permission. Worse, it accepted a thrown error as a pass, so on any machine lacking that permission (every CI runner) it verified nothing while still reporting green. The process layer is now faked, so the contract it exists to protect (returning `{ mediaType, base64 }` rather than a stringified blob the model cannot decode) is asserted on every platform, along with the capture-failure, byte-cap, platform-gate and temp-file-cleanup paths that had no cover at all.

  The whisper test harness closed its HTTP servers with `close()` alone, which stops new connections but leaves a keep-alive socket holding the callback pending. `closeAllConnections()` now runs first. This is the most likely mechanism behind the occasional "all tests pass, exit 1" on that package, but that failure never reproduced across roughly ten runs and CI, so it is hardening rather than a proven fix.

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

## 0.33.0

### Patch Changes

- Updated dependencies [b241085]
  - @moxxy/sdk@0.33.0

## 0.32.0

### Patch Changes

- Updated dependencies [3b0c14a]
  - @moxxy/sdk@0.32.0

## 0.31.0

### Patch Changes

- Updated dependencies [8bb26b1]
- Updated dependencies [43926ab]
  - @moxxy/sdk@0.31.0

## 0.30.0

### Patch Changes

- Updated dependencies [c124a15]
  - @moxxy/sdk@0.30.0

## 0.29.0

### Patch Changes

- Updated dependencies [d99087f]
- Updated dependencies [f360bf6]
  - @moxxy/sdk@0.29.0

## 0.28.1

### Patch Changes

- Updated dependencies [6c0af71]
  - @moxxy/sdk@0.28.1

## 0.28.0

### Patch Changes

- Updated dependencies [3e4b2b4]
- Updated dependencies [e4e2941]
  - @moxxy/sdk@0.28.0

## 0.27.0

### Patch Changes

- 03e5f87: Declare honest `isolation` capability specs (fs/net/subprocess/env/time budgets) on every tool in the system plugins — computer-control, self-update, vault, and oauth.
- Updated dependencies [e791484]
- Updated dependencies [49b1d73]
- Updated dependencies [3b27404]
- Updated dependencies [0b6f40e]
- Updated dependencies [2cff46b]
- Updated dependencies [2cef8e1]
- Updated dependencies [98f545c]
- Updated dependencies [ee2967d]
- Updated dependencies [2a35357]
- Updated dependencies [67a3387]
- Updated dependencies [be28d55]
  - @moxxy/sdk@0.27.0

## 0.26.0

### Minor Changes

- 386e526: Slim wave, batch 1: seven plugins move out of the CLI binary and install on
  demand from npm — `@moxxy/mode-goal`, `@moxxy/mode-deep-research` (now
  npm-depends on `@moxxy/plugin-subagents` so one install brings both),
  `@moxxy/plugin-subagents`, `@moxxy/plugin-oauth`,
  `@moxxy/plugin-computer-control`, `@moxxy/plugin-channel-http`,
  `@moxxy/plugin-usage-stats`. All are in the installable catalog (the
  `/plugins` picker installs them one-keystroke; `/goal`, `/collab` and `/mode`
  offer the install at point of use), and `moxxy init` installs a picked
  non-bundled default mode during setup so the written config never floors
  back on first boot. New `scripts/e2e-slim-install.mjs` fresh-install smoke.

### Patch Changes

- Updated dependencies [8c70f3c]
- Updated dependencies [8c70f3c]
- Updated dependencies [ce56ef6]
  - @moxxy/sdk@0.26.0

## 0.0.38

### Patch Changes

- @moxxy/sdk@0.25.0

## 0.0.37

### Patch Changes

- @moxxy/sdk@0.24.1

## 0.0.36

### Patch Changes

- Updated dependencies [f71c8bd]
  - @moxxy/sdk@0.24.0

## 0.0.35

### Patch Changes

- Updated dependencies [aec6e0e]
  - @moxxy/sdk@0.23.0

## 0.0.34

### Patch Changes

- Updated dependencies [48542df]
- Updated dependencies [f980349]
- Updated dependencies [1dc1697]
- Updated dependencies [069cd0e]
  - @moxxy/sdk@0.22.0

## 0.0.33

### Patch Changes

- @moxxy/sdk@0.21.1

## 0.0.32

### Patch Changes

- Updated dependencies [074f845]
- Updated dependencies [3a4b604]
  - @moxxy/sdk@0.21.0

## 0.0.31

### Patch Changes

- Updated dependencies [2ccd62e]
- Updated dependencies [9bff8a1]
- Updated dependencies [bddaa83]
- Updated dependencies [5c1c334]
- Updated dependencies [2ccd62e]
  - @moxxy/sdk@0.20.0

## 0.0.30

### Patch Changes

- Updated dependencies [08f927a]
  - @moxxy/sdk@0.19.0

## 0.0.29

### Patch Changes

- Updated dependencies [e4fe785]
  - @moxxy/sdk@0.18.0

## 0.0.28

### Patch Changes

- Updated dependencies [0d6df6e]
  - @moxxy/sdk@0.17.0

## 0.0.27

### Patch Changes

- Updated dependencies [648c966]
  - @moxxy/sdk@0.16.1

## 0.0.26

### Patch Changes

- Updated dependencies [b19d401]
  - @moxxy/sdk@0.16.0

## 0.0.25

### Patch Changes

- Updated dependencies [92fecb8]
  - @moxxy/sdk@0.15.2

## 0.0.24

### Patch Changes

- Updated dependencies [e762d40]
  - @moxxy/sdk@0.15.1

## 0.0.23

### Patch Changes

- Updated dependencies [cbf115b]
  - @moxxy/sdk@0.15.0

## 0.0.22

### Patch Changes

- Updated dependencies [50a5b38]
- Updated dependencies [50a5b38]
- Updated dependencies [50a5b38]
  - @moxxy/sdk@0.14.5

## 0.0.21

### Patch Changes

- Updated dependencies [897a1fc]
  - @moxxy/sdk@0.14.4

## 0.0.20

### Patch Changes

- Updated dependencies [5f20dab]
  - @moxxy/sdk@0.14.3

## 0.0.19

### Patch Changes

- Updated dependencies [091ef41]
  - @moxxy/sdk@0.14.2

## 0.0.18

### Patch Changes

- Updated dependencies [640d036]
  - @moxxy/sdk@0.14.1

## 0.0.17

### Patch Changes

- Updated dependencies [e1fb6a6]
- Updated dependencies [e1fb6a6]
  - @moxxy/sdk@0.14.0

## 0.0.16

### Patch Changes

- Updated dependencies [89ad994]
  - @moxxy/sdk@0.13.0

## 0.0.15

### Patch Changes

- Updated dependencies [33e9640]
- Updated dependencies [143264a]
- Updated dependencies [7366a09]
- Updated dependencies [951f374]
  - @moxxy/sdk@0.12.0

## 0.0.14

### Patch Changes

- Updated dependencies [aacdf1d]
  - @moxxy/sdk@0.11.0

## 0.0.13

### Patch Changes

- Updated dependencies [2796066]
  - @moxxy/sdk@0.10.0

## 0.0.12

### Patch Changes

- Updated dependencies [1e4ed09]
- Updated dependencies [4a8ec5d]
- Updated dependencies [6afc4c0]
  - @moxxy/sdk@0.9.0

## 0.0.11

### Patch Changes

- Updated dependencies [cf2f651]
- Updated dependencies [cf2f651]
- Updated dependencies [cf2f651]
- Updated dependencies [cf2f651]
  - @moxxy/sdk@0.8.1

## 0.0.10

### Patch Changes

- Updated dependencies [0326fb0]
- Updated dependencies [2e4bc37]
- Updated dependencies [f3c798f]
- Updated dependencies [0326fb0]
  - @moxxy/sdk@0.8.0

## 0.0.9

### Patch Changes

- Updated dependencies [85f9b91]
  - @moxxy/sdk@0.7.0

## 0.0.8

### Patch Changes

- Updated dependencies [eac83e5]
  - @moxxy/sdk@0.6.0

## 0.0.7

### Patch Changes

- Updated dependencies [b928391]
  - @moxxy/sdk@0.5.1

## 0.0.6

### Patch Changes

- Updated dependencies [ad26425]
- Updated dependencies [e64aa0e]
  - @moxxy/sdk@0.5.0

## 0.0.5

### Patch Changes

- Updated dependencies [b014c3a]
  - @moxxy/sdk@0.4.0

## 0.0.4

### Patch Changes

- Updated dependencies [d362a6b]
  - @moxxy/sdk@0.3.0

## 0.0.3

### Patch Changes

- Updated dependencies [0afd61d]
  - @moxxy/sdk@0.2.0

## 0.0.2

### Patch Changes

- Updated dependencies [93d9a2d]
  - @moxxy/sdk@0.1.3

## 0.0.1

### Patch Changes

- Updated dependencies [c4352f9]
  - @moxxy/sdk@0.1.0
