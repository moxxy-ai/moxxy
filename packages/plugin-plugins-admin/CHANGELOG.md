# @moxxy/plugin-plugins-admin

## 0.56.0

### Patch Changes

- Updated dependencies [cd916ea]
- Updated dependencies [9712c69]
- Updated dependencies [a8eb123]
- Updated dependencies [07235a8]
  - @moxxy/sdk@0.56.0
  - @moxxy/config@0.56.0

## 0.55.1

### Patch Changes

- Updated dependencies [54efba6]
  - @moxxy/sdk@0.55.1
  - @moxxy/config@0.55.1

## 0.55.0

### Patch Changes

- Updated dependencies [a7af989]
- Updated dependencies [a7af989]
- Updated dependencies [a7af989]
- Updated dependencies [a7af989]
- Updated dependencies [658f3ef]
- Updated dependencies [a7af989]
  - @moxxy/sdk@0.55.0
  - @moxxy/config@0.55.0

## 0.54.1

### Patch Changes

- Updated dependencies [a82e594]
  - @moxxy/sdk@0.54.1
  - @moxxy/config@0.54.1

## 0.54.0

### Patch Changes

- Updated dependencies [f5af1a3]
- Updated dependencies [8210cb3]
  - @moxxy/sdk@0.54.0
  - @moxxy/config@0.54.0

## 0.53.1

### Patch Changes

- @moxxy/sdk@0.53.1
- @moxxy/config@0.53.1

## 0.53.0

### Patch Changes

- f9e4bc5: WhatsApp is hidden for now, because its only link is an unofficial client that can get the linked number banned. The desktop Channels place no longer lists it, the plugin catalog and `moxxy onboard` no longer offer it, and new desktop installs no longer carry `@moxxy/plugin-channel-whatsapp`. The package itself stays, and conversations it recorded still read back. Moxxy now talks through Slack, Telegram and Discord.
- 8040fdd: The Signal and iMessage channels are gone. The desktop Channels place no longer lists Signal or iMessage, the plugin catalog no longer offers `@moxxy/plugin-channel-signal` or `@moxxy/plugin-channel-imessage`, and `moxxy onboard` no longer offers Signal. Conversations those channels recorded still read back.
- Updated dependencies [fc849b4]
- Updated dependencies [8040fdd]
  - @moxxy/config@0.53.0
  - @moxxy/sdk@0.53.0

## 0.52.0

### Patch Changes

- Updated dependencies [7311945]
- Updated dependencies [0c5189b]
- Updated dependencies [9769ca1]
  - @moxxy/sdk@0.52.0
  - @moxxy/config@0.52.0

## 0.51.0

### Patch Changes

- Updated dependencies [31d5aa3]
- Updated dependencies [e3b63ab]
- Updated dependencies [f31e2fc]
  - @moxxy/sdk@0.51.0
  - @moxxy/config@0.51.0

## 0.50.5

### Patch Changes

- @moxxy/sdk@0.50.5
- @moxxy/config@0.50.5

## 0.50.4

### Patch Changes

- Updated dependencies [f5fc936]
  - @moxxy/sdk@0.50.4
  - @moxxy/config@0.50.4

## 0.50.3

### Patch Changes

- Updated dependencies [7705890]
  - @moxxy/sdk@0.50.3
  - @moxxy/config@0.50.3

## 0.50.2

### Patch Changes

- @moxxy/sdk@0.50.2
- @moxxy/config@0.50.2

## 0.50.1

### Patch Changes

- @moxxy/sdk@0.50.1
- @moxxy/config@0.50.1

## 0.50.0

### Patch Changes

- Updated dependencies [13507cf]
  - @moxxy/sdk@0.50.0
  - @moxxy/config@0.50.0

## 0.49.2

### Patch Changes

- @moxxy/sdk@0.49.2
- @moxxy/config@0.49.2

## 0.49.1

### Patch Changes

- Updated dependencies [15bc6b1]
  - @moxxy/sdk@0.49.1
  - @moxxy/config@0.49.1

## 0.49.0

### Patch Changes

- Updated dependencies [ee0e285]
- Updated dependencies [2a163eb]
  - @moxxy/sdk@0.49.0
  - @moxxy/config@0.49.0

## 0.48.4

### Patch Changes

- @moxxy/sdk@0.48.4
- @moxxy/config@0.48.4

## 0.48.3

### Patch Changes

- Updated dependencies [757d4d0]
- Updated dependencies [98ecfa5]
  - @moxxy/sdk@0.48.3
  - @moxxy/config@0.48.3

## 0.48.2

### Patch Changes

- @moxxy/sdk@0.48.2
- @moxxy/config@0.48.2

## 0.48.1

### Patch Changes

- @moxxy/sdk@0.48.1
- @moxxy/config@0.48.1

## 0.48.0

### Patch Changes

- c4949e3: Moving to Supertonic goes through the full installer, because its model and native plugin ship only with the app: runner protocol v33 changes nothing on the wire and refuses a JS-only update. The launch after the one that copied Supertonic removes the three Piper voices. Supertonic's Open RAIL-M licence now ships with the plugin, and a desktop build without it fails.
  - @moxxy/sdk@0.48.0
  - @moxxy/config@0.48.0

## 0.47.1

### Patch Changes

- Updated dependencies [89457c4]
  - @moxxy/sdk@0.47.1
  - @moxxy/config@0.47.1

## 0.47.0

### Patch Changes

- Updated dependencies [1e49040]
- Updated dependencies [5f83fb5]
- Updated dependencies [3879896]
- Updated dependencies [24bd7f3]
  - @moxxy/sdk@0.47.0
  - @moxxy/config@0.47.0

## 0.46.0

### Patch Changes

- Updated dependencies [546836d]
  - @moxxy/sdk@0.46.0
  - @moxxy/config@0.46.0

## 0.45.0

### Minor Changes

- 332e4c2: Collaborative mode is gone. The desktop no longer has a Collaborate tab, the terminal no longer has `/collab`, and the CLI no longer has the internal `moxxy collab` and `moxxy agent` commands. The `@moxxy/mode-collaborative` and `@moxxy/plugin-collab` packages are no longer bundled and were removed from the repo and from the install catalog. The `collab.*` desktop IPC commands and events and the `CollabRunSummary` type were removed, along with `CollaborationBlock` and its views in `@moxxy/chat-model`. Collaboration events in old saved runs are no longer shown.

### Patch Changes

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
- Updated dependencies [d118b03]
- Updated dependencies [2160501]
- Updated dependencies [2b9c87f]
- Updated dependencies [332e4c2]
- Updated dependencies [a06de31]
- Updated dependencies [066a949]
- Updated dependencies [fa44b8c]
  - @moxxy/sdk@0.45.0
  - @moxxy/config@0.45.0

## 0.44.0

### Patch Changes

- Updated dependencies [d70839e]
  - @moxxy/sdk@0.44.0
  - @moxxy/config@0.44.0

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
  - @moxxy/config@0.43.0

## 0.42.1

### Patch Changes

- @moxxy/sdk@0.42.1
- @moxxy/config@0.42.1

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
  - @moxxy/config@0.42.0

## 0.41.3

### Patch Changes

- Updated dependencies [6fefc59]
  - @moxxy/sdk@0.41.3
  - @moxxy/config@0.41.3

## 0.41.2

### Patch Changes

- @moxxy/sdk@0.41.2
- @moxxy/config@0.41.2

## 0.41.1

### Patch Changes

- @moxxy/sdk@0.41.1
- @moxxy/config@0.41.1

## 0.41.0

### Patch Changes

- Updated dependencies [9039517]
- Updated dependencies [c6ee82d]
- Updated dependencies [b01809e]
- Updated dependencies [46136ab]
- Updated dependencies [f13cda7]
- Updated dependencies [ba473d9]
  - @moxxy/sdk@0.41.0
  - @moxxy/config@0.41.0

## 0.40.0

### Patch Changes

- Updated dependencies [7e47604]
  - @moxxy/sdk@0.40.0
  - @moxxy/config@0.40.0

## 0.39.0

### Patch Changes

- Updated dependencies [1d983d9]
  - @moxxy/sdk@0.39.0
  - @moxxy/config@0.39.0

## 0.38.0

### Patch Changes

- Updated dependencies [971fd32]
  - @moxxy/sdk@0.38.0
  - @moxxy/config@0.38.0

## 0.37.2

### Patch Changes

- Updated dependencies [84dd2c5]
  - @moxxy/sdk@0.37.2
  - @moxxy/config@0.37.2

## 0.37.1

### Patch Changes

- Updated dependencies [e80b9d6]
- Updated dependencies [abd9482]
- Updated dependencies [5e4ca9f]
  - @moxxy/sdk@0.37.1
  - @moxxy/config@0.37.1

## 0.37.0

### Patch Changes

- Updated dependencies [78938f8]
  - @moxxy/sdk@0.37.0
  - @moxxy/config@0.37.0

## 0.36.1

### Patch Changes

- Updated dependencies [9d343c0]
  - @moxxy/config@0.36.1
  - @moxxy/sdk@0.36.1

## 0.36.0

### Patch Changes

- Updated dependencies [bc7844e]
  - @moxxy/sdk@0.36.0
  - @moxxy/config@0.36.0

## 0.35.4

### Patch Changes

- 051f405: Trim the Claude Code subscription catalog to the four current models

  The picker still offered `claude-sonnet-4-6`, `claude-opus-4-7` and `claude-opus-4-6`,
  and pinned the default at `claude-sonnet-4-6`. The catalog is now `claude-fable-5`,
  `claude-opus-5`, `claude-sonnet-5` and `claude-haiku-4-5`, with `claude-sonnet-5` as
  the default (direct successor of the previous one). Haiku moves from the dated
  `claude-haiku-4-5-20251001` id to the alias, and `claude-sonnet-5` gets its real
  128k output ceiling instead of 64k.

  - @moxxy/sdk@0.35.4
  - @moxxy/config@0.35.4

## 0.35.3

### Patch Changes

- @moxxy/sdk@0.35.3
- @moxxy/config@0.35.3

## 0.35.2

### Patch Changes

- @moxxy/sdk@0.35.2
- @moxxy/config@0.35.2

## 0.35.1

### Patch Changes

- @moxxy/sdk@0.35.1
- @moxxy/config@0.35.1

## 0.35.0

### Patch Changes

- 57f0810: Refresh the Claude catalogs: `claude-opus-5` replaces the retired `claude-opus-4-8`, and `claude-sonnet-5` is added.

  Opus 4.8 is retired, so offering it meant a picker entry that cannot serve a request. `claude-opus-5` takes its place in both the Anthropic API catalog and the Claude Code subscription catalog, and becomes the Anthropic plugin's recommended `defaultModel`. `claude-sonnet-5` is added alongside `claude-sonnet-4-6` rather than replacing it, because 4.6 is not retired and is still the default. `claude-fable-5` was already listed in both and is unchanged.

  The new row copies the opus line's shape (1M context, 128k output, tools, images, documents, adaptive thinking, hosted web search) rather than being verified against the Models API, because the catalog is still hardcoded (archived backlog P3 #8).

  Removing 4.8 surfaced that the Claude Code catalog is enforced rather than advisory: a test passing a model outside it never reached the CLI at all. Tests that enumerate real catalog models were updated with it. One deliberately keeps `claude-opus-4-8` as its example of an unlisted id, which is now more accurate than before.

- Updated dependencies [57f0810]
  - @moxxy/sdk@0.35.0
  - @moxxy/config@0.35.0

## 0.34.0

### Patch Changes

- e52e2ed: Add signed policy bundles and `moxxy policy`.

  Permission rules could already be pushed from the system config, which works on one machine. Across a fleet every rule change became a file change on every host, and a host that missed one looked exactly like a host that got it. A bundle is a signed document published once and subscribed to by `policy.bundles`, carrying a revision that lands in the audit trail, so `moxxy receipt` proves which revision any past run executed under.

  A bundle carries permission rules and nothing else. Not `registryUrl`, not a key, not a proxy, not `security.enabled`, and one carrying any of them is rejected rather than quietly stripped. It arrives over the network, so the worst case for whoever controls that host stays "they can deny things and break the fleet" instead of "they can loosen us".

  Loading fails closed: a configured bundle that cannot be verified stops the session rather than running without the rules the machine is supposed to enforce. The last verified copy is cached and carries a session through an outage, re-verified against the pinned key on every read. A bad signature is never treated as unavailable, or anyone answering for the URL could pin a fleet to an old revision by serving garbage.

  `moxxy policy` shows the rules in force with each rule's origin; `--check` exits 1 when a host is serving off a stale cache. The Ed25519 verifier moved to `@moxxy/sdk` as `verifyEd25519`, since policy has to bind on a machine with no plugins installed and a control you can disable by uninstalling something is not a control.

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
  - @moxxy/config@0.34.0

## 0.33.0

### Patch Changes

- Updated dependencies [b241085]
  - @moxxy/sdk@0.33.0
  - @moxxy/config@0.33.0

## 0.32.0

### Patch Changes

- Updated dependencies [3b0c14a]
  - @moxxy/sdk@0.32.0
  - @moxxy/config@0.32.0

## 0.31.0

### Patch Changes

- Updated dependencies [8bb26b1]
- Updated dependencies [43926ab]
  - @moxxy/sdk@0.31.0
  - @moxxy/config@0.31.0

## 0.30.0

### Patch Changes

- Updated dependencies [c124a15]
  - @moxxy/sdk@0.30.0
  - @moxxy/config@0.30.0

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

### Patch Changes

- Updated dependencies [d99087f]
- Updated dependencies [f360bf6]
  - @moxxy/sdk@0.29.0
  - @moxxy/config@0.29.0

## 0.28.1

### Patch Changes

- Updated dependencies [6c0af71]
  - @moxxy/sdk@0.28.1
  - @moxxy/config@0.28.1

## 0.28.0

### Patch Changes

- d47214f: feat(voice): @moxxy/plugin-stt-local — offline Whisper STT (multilingual) with on-demand verified model downloads

  Adds a fully local, on-device speech-to-text Transcriber — the input sibling of
  `@moxxy/plugin-tts-local`:

  - `@moxxy/plugin-stt-local` — the `local-whisper` transcriber running sherpa-onnx
    multilingual Whisper (English + Polish are the priority) in a forked sidecar
    (so the native addon's shared libs resolve via `DYLD_/LD_LIBRARY_PATH` set at
    process start). Models (`tiny` / `base` / `small`; default `base`, `small`
    recommended for Polish) download once on first use from sherpa-onnx's pinned
    `asr-models` release, sha256-verified against its `checksum.txt`. No API key,
    no network at transcription time.
  - Inbound audio is decoded to the Float32 mono @ 16 kHz sherpa wants: raw PCM16
    (the mic contract) and 16-bit PCM WAV are converted + resampled IN-PROCESS
    (no ffmpeg); compressed containers (ogg/opus voice notes, mp3, m4a, webm) go
    through ffmpeg when present, and raise a clear install-hint error when it
    isn't — raw PCM / WAV keep working regardless.
  - Registered side-effect free (no auto-adopt); the host/user activates it via
    `session.transcribers.setActive('local-whisper', { model, language })`.
    Channel voice notes (Telegram) consume the active transcriber transparently.

  plugins-admin gains an `stt-local` catalog entry for install-on-first-use.

- 534e3aa: New `@moxxy/plugin-tts-elevenlabs` — a second Synthesizer backend alongside OpenAI TTS. Text-to-speech via ElevenLabs' `POST /v1/text-to-speech/{voiceId}` (one JSON POST with an `xi-api-key` header returning audio bytes, no vendor SDK dependency). Registers a single `elevenlabs` synthesizer that the `SynthesizerRegistry` can adopt as the active read-aloud voice; the agent switches via `set_voice`. Config surface: `voiceId` (default Rachel `21m00Tcm4TlvDq8ikWAM`), `model` (default `eleven_multilingual_v2`), `format` (default `mp3_44100_128` → `audio/mpeg`; also `mp3_44100_64` / `mp3_22050_32`, all mp3 → `audio/mpeg`). `SynthesizeOptions.voice` overrides the configured voice id; `rate` is intentionally ignored (ElevenLabs has no stable model-agnostic speaking-rate parameter); `signal` cancels the request; input over a conservative 2500-char cap is truncated at a sentence boundary with an ellipsis. Headerless PCM/µ-law formats and opus are deliberately omitted (raw PCM has no container; the opus token is not confidently known for this endpoint) rather than surfaced under a bogus MIME type. The API key rides the vault (`ELEVENLABS_API_KEY`) with a `process.env` fallback; a missing key and HTTP/network failures surface as classified `MoxxyError`s. Setup declares one required secret field, so skipping setup correctly leaves the package disabled. Added to the plugins-admin install catalog as `tts-elevenlabs`.
- bba28c0: feat(voice): @moxxy/plugin-tts-local — offline Piper TTS (EN+PL) with on-demand verified model downloads

  Adds a fully local, on-device text-to-speech Synthesizer plus the shared
  download-and-verify helper it relies on:

  - `@moxxy/model-fetch` — HTTPS download with a host allow-list, streamed
    mandatory-sha256 verification, `.partial`→atomic-rename publish, a size cap,
    throttled progress, and hardened `.tar.bz2` extraction (path-traversal /
    symlink rejection). `ensureModel` ties download + extract behind an
    idempotent marker.
  - `@moxxy/plugin-tts-local` — the `local-piper` synthesizer running sherpa-onnx
    Piper voices (English + Polish) in a forked sidecar (so the native addon's
    shared libs resolve via `DYLD_/LD_LIBRARY_PATH` set at process start). Voice
    models download once on first use from sherpa-onnx's pinned releases,
    sha256-verified against its `checksum.txt`. No API key, no network at
    synthesis time. Consumed transparently by desktop read-aloud, the TUI, and
    channel voice replies via the runner-side SynthesizerRegistry.

  plugins-admin gains a `tts-local` catalog entry for install-on-first-use.

- Updated dependencies [3e4b2b4]
- Updated dependencies [e4e2941]
  - @moxxy/sdk@0.28.0
  - @moxxy/config@0.28.0

## 0.27.0

### Minor Changes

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
- 98f545c: Package-level capability aggregation: `moxxy security audit --package <name>` shows one package's tools plus their COMBINED capability surface (widest-wins union via the new `aggregateCapabilitySpecs` in the SDK), `--by-package` prints a declared/total rollup per plugin, and `install_plugin` now reports the just-installed package's capability surface (declared/total + undeclared tool names) next to the registration diff. Tool→plugin attribution comes from the plugin host's loaded records (`PluginHost.ownerOfTool`), which also makes the previously-dormant `security.perPlugin` isolator overrides actually route.
- 6f0e6fb: Signed plugin-registry v1, client side: Ed25519-verified `index.json` fetch with a re-verified 1h cache at `~/.moxxy/registry-cache.json` and hardcoded-catalog fallback on any failure (never throws into the install path). Catalog installs that resolve through a signed entry install the signature-covered exact version (pin precedence: user `--version` > signed index > cliVersion lockstep > latest), and `install_plugin` warns when the registered capability surface is wider than the signed manifest. Dormant until a maintainer key is baked into `REGISTRY_PUBLIC_KEY` (empty = disabled, exactly like the desktop update key).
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

### Patch Changes

- 87aac6d: Declare honest `isolation` capability specs on the remaining admin and long-tail plugin tools (36 tools across 13 packages), completing the backfill that lets `security.requireDeclaration` be enabled.
- 6460cc6: The slim wave's last unbundle: `@moxxy/plugin-memory` moves out of the CLI
  binary as ONE merged plugin (long-term store + memory tools + the tfidf
  embedder + memory_consolidate and its nudge hooks — the two-plugins-in-one-
  package blocker is gone). The store's embedder now resolves lazily from the
  new core-published `embedders` service instead of a bootstrap closure.
  Installs on demand / rides the desktop seed; without it, `moxxy doctor`
  reports a warn ("memory plugin not installed") instead of failing and
  recall degrades exactly as before. The `@moxxy/memory-consolidate` ledger
  key is gone (clean-slate) — enable/disable the one package instead.
- 3b27404: `moxxy onboard` — one guided command from a fresh install to a paired, always-on agent: provider wizard (skipped when configured) → messenger pick from the install catalog → version-pinned install + `moxxy.setup` fields → the channel's own pairing in a new pair-then-return mode (`EXIT_AFTER_PAIR_FLAG` in the SDK, honored by all five pair flows) → a `moxxy serve --all` background unit. Also: channel install hints are now derived from catalog `provides` (telegram/slack/web/http entries gained theirs), Telegram + Slack declare `moxxy.setup` token steps, the `service` catalog's serve unit actually starts channels (`--all`, matching its description), and service units survive Electron-as-node installs (`ELECTRON_RUN_AS_NODE=1` exported into the unit).
- 2cef8e1: feat(reflector): swappable `reflector` registry category + `@moxxy/reflector-default` learning loop.

  A new single-active registry category — the learning-loop block that watches a finished turn and _proposes_ memory/skill improvements without ever writing silently. Mirrors the `eventStore` category across all 7 layers (config `plugins.reflector.default`, SDK `ReflectorDef`/`ReflectContext`/`ReflectionProposal` contract + plugin slot, core `ReflectorRegistry`, host registry-kind wiring, session field + `services('reflectors')`, CLI apply/category-swap, catalog), but NULLABLE: core seeds no floor, so reflection is opt-in (like transcriber/synthesizer).

  `@moxxy/reflector-default` (discovery-loaded) ships the default `ReflectorDef` `'default'` AND the driver in one plugin. The driver's `onTurnEnd` runs a cheap gate (≥5 tool results OR ≥1 error OR ≥8 mode iterations) under a one-reflection-per-session budget, then fires the reflection FIRE-AND-FORGET so it never blocks or throws into the turn. The reflector does one cheap side-channel LLM pass over a turn digest and returns 0-2 proposals; those are delivered as a ONE-TIME nudge on the next `onBeforeProviderCall`, phrased so the model MAY call `memory_save` / `synthesize_skill` — which still hit their own permission prompts. No silent writes. Graceful no-provider / provider-error skips; `memory_save` and `synthesize_skill` are declared as optional requirements. User-model injection of proposals is deferred to a follow-up PR.

- 2e37663: New `@moxxy/plugin-tts-openai` — the first Synthesizer backend. Text-to-speech via OpenAI's `POST /v1/audio/speech` (one JSON POST returning audio bytes, no `openai` SDK dependency). Registers a single `openai-tts` synthesizer that the `SynthesizerRegistry` auto-adopts as the active read-aloud voice on install; the agent switches via `set_voice`. Config surface: `model` (default `gpt-4o-mini-tts`), `voice` (default `alloy`), `format` (default `mp3` → `audio/mpeg`; also `opus`/`wav`/`aac`). `SynthesizeOptions.voice` overrides the configured voice, `rate` maps to OpenAI `speed` clamped to 0.25–4.0, `signal` cancels the request, and input over OpenAI's 4096-char limit is truncated at a sentence boundary with an ellipsis. The API key rides the vault (`OPENAI_API_KEY`, shared with the OpenAI provider) with a `process.env` fallback; a missing key and HTTP/network failures surface as classified `MoxxyError`s. Added to the plugins-admin install catalog as `tts-openai`.
- Updated dependencies [87aac6d]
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
- Updated dependencies [502acf0]
- Updated dependencies [be28d55]
  - @moxxy/config@0.27.0
  - @moxxy/sdk@0.27.0

## 0.26.0

### Minor Changes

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
- 386e526: Slim wave, batch 2: `@moxxy/plugin-view`, `@moxxy/plugin-self-update` and
  `@moxxy/plugin-voice-admin` (plugin renamed from `@moxxy/voice-admin` to
  match its package) move out of the CLI binary and install on demand.
  `@moxxy/plugin-provider-admin` + `@moxxy/plugin-mcp` (entry alias
  `@moxxy/plugin-mcp-admin` dropped — the plugin now registers under its
  package name) flip publishable as prep but stay bundled until the desktop
  seed pack lands: the desktop Settings panels reach them through the
  `providerAdmin`/`mcpAdmin` session services on the spawned runner.
  self-update's staged-update finalizer stays inlined in the binary (bin.ts
  imports it statically); only the registered plugin instance moves out.

### Patch Changes

- Updated dependencies [8c70f3c]
- Updated dependencies [8c70f3c]
- Updated dependencies [ce56ef6]
  - @moxxy/sdk@0.26.0
  - @moxxy/config@0.26.0

## 0.2.6

### Patch Changes

- @moxxy/sdk@0.25.0
- @moxxy/config@0.25.0

## 0.2.5

### Patch Changes

- @moxxy/sdk@0.24.1
- @moxxy/config@0.24.1

## 0.2.4

### Patch Changes

- Updated dependencies [f71c8bd]
  - @moxxy/sdk@0.24.0
  - @moxxy/config@0.24.0

## 0.2.3

### Patch Changes

- Updated dependencies [aec6e0e]
  - @moxxy/sdk@0.23.0
  - @moxxy/config@0.23.0

## 0.2.2

### Patch Changes

- Updated dependencies [48542df]
- Updated dependencies [f980349]
- Updated dependencies [1dc1697]
- Updated dependencies [069cd0e]
  - @moxxy/sdk@0.22.0
  - @moxxy/config@0.22.0

## 0.2.1

### Patch Changes

- @moxxy/sdk@0.21.1
- @moxxy/config@0.21.1

## 0.2.0

### Minor Changes

- 05df794: `/plugins` now distinguishes **built-in** (bundled) from **installed** (on-demand from `~/.moxxy/plugins`) packages instead of showing everything as "on": the plugin host reports `installed` (manifest present = discovered) and the Packages tab badges core / installed / built-in. The Installable catalog is also populated with the six unbundled API-key providers (anthropic, openai, google, xai, zai, local) so they can be installed from the picker (and the init optional-plugins step).

### Patch Changes

- Updated dependencies [074f845]
- Updated dependencies [3a4b604]
  - @moxxy/sdk@0.21.0
  - @moxxy/config@0.21.0

## 0.1.0

### Minor Changes

- 2ccd62e: Unified `plugins:` manifest + critical floor (Pillar 1).

  Replace the three overlapping config stores (the flat `provider`/`mode`/`compactor`/`workflowExecutor` keys, the package-keyed `plugins:` map, and `~/.moxxy/preferences.json`) with a single category-grouped `plugins:` tree in `~/.moxxy/config.yaml`:

  - **`plugins.packages.<pkg>`** — the install/enable ledger (one entry per npm package).
  - **`plugins.<category>.{default, items}`** — the swap axis, one slot per registry kind, keyed by contribution name (e.g. `plugins.provider.default: anthropic`).

  A **critical floor** makes the platform unbreakable: core default modules can be _swapped_ to another registered implementation but never _disabled_ — a missing/typo'd default reverts to a protected built-in floor, kernel packages refuse to be disabled (`PLUGIN_PROTECTED`), and a boot assertion guarantees every non-nullable slot is filled.

  New swap surfaces: the `set_default`/`list_defaults` model tools, `moxxy plugins set-default`/`defaults`, the TUI `/plugins` **Defaults** tab, and a `PluginsAdminView.categories()`/`setCategoryDefault()` view contract.

  `preferences.json` is retired: the persisted provider/mode/model/disabled-set now live in the same tree, written through `@moxxy/config` (`setCategoryDefault`/`setProviderModel`/`setProviderEnabled`). **Breaking (pre-1.0, no back-compat):** existing `~/.moxxy/config.yaml` files using the old keys must be rewritten; `moxxy init`'s output and `config_init`'s template emit the new shape.

### Patch Changes

- Updated dependencies [2ccd62e]
- Updated dependencies [9bff8a1]
- Updated dependencies [bddaa83]
- Updated dependencies [5c1c334]
- Updated dependencies [2ccd62e]
  - @moxxy/sdk@0.20.0
  - @moxxy/config@0.2.0

## 0.0.30

### Patch Changes

- Updated dependencies [08f927a]
  - @moxxy/sdk@0.19.0
  - @moxxy/config@0.1.15

## 0.0.29

### Patch Changes

- Updated dependencies [e4fe785]
  - @moxxy/sdk@0.18.0
  - @moxxy/config@0.1.14

## 0.0.28

### Patch Changes

- Updated dependencies [0d6df6e]
  - @moxxy/sdk@0.17.0
  - @moxxy/config@0.1.13

## 0.0.27

### Patch Changes

- Updated dependencies [648c966]
  - @moxxy/sdk@0.16.1
  - @moxxy/config@0.1.12

## 0.0.26

### Patch Changes

- Updated dependencies [b19d401]
  - @moxxy/sdk@0.16.0
  - @moxxy/config@0.1.11

## 0.0.25

### Patch Changes

- Updated dependencies [92fecb8]
  - @moxxy/sdk@0.15.2
  - @moxxy/config@0.1.10

## 0.0.24

### Patch Changes

- Updated dependencies [e762d40]
  - @moxxy/sdk@0.15.1
  - @moxxy/config@0.1.9

## 0.0.23

### Patch Changes

- Updated dependencies [cbf115b]
  - @moxxy/sdk@0.15.0
  - @moxxy/config@0.1.8

## 0.0.22

### Patch Changes

- Updated dependencies [50a5b38]
- Updated dependencies [50a5b38]
- Updated dependencies [50a5b38]
  - @moxxy/sdk@0.14.5
  - @moxxy/config@0.1.7

## 0.0.21

### Patch Changes

- Updated dependencies [897a1fc]
  - @moxxy/sdk@0.14.4
  - @moxxy/config@0.1.6

## 0.0.20

### Patch Changes

- Updated dependencies [5f20dab]
  - @moxxy/sdk@0.14.3
  - @moxxy/config@0.1.5

## 0.0.19

### Patch Changes

- Updated dependencies [091ef41]
  - @moxxy/sdk@0.14.2
  - @moxxy/config@0.1.4

## 0.0.18

### Patch Changes

- Updated dependencies [640d036]
  - @moxxy/sdk@0.14.1
  - @moxxy/config@0.1.3

## 0.0.17

### Patch Changes

- Updated dependencies [e1fb6a6]
- Updated dependencies [e1fb6a6]
  - @moxxy/sdk@0.14.0
  - @moxxy/config@0.1.2

## 0.0.16

### Patch Changes

- Updated dependencies [89ad994]
  - @moxxy/sdk@0.13.0
  - @moxxy/config@0.1.1

## 0.0.15

### Patch Changes

- Updated dependencies [33e9640]
- Updated dependencies [143264a]
- Updated dependencies [7366a09]
- Updated dependencies [951f374]
  - @moxxy/sdk@0.12.0
  - @moxxy/config@0.1.0

## 0.0.14

### Patch Changes

- Updated dependencies [aacdf1d]
  - @moxxy/sdk@0.11.0
  - @moxxy/config@0.0.14

## 0.0.13

### Patch Changes

- Updated dependencies [2796066]
  - @moxxy/sdk@0.10.0
  - @moxxy/config@0.0.13

## 0.0.12

### Patch Changes

- Updated dependencies [1e4ed09]
- Updated dependencies [4a8ec5d]
- Updated dependencies [6afc4c0]
  - @moxxy/sdk@0.9.0
  - @moxxy/config@0.0.12

## 0.0.11

### Patch Changes

- Updated dependencies [cf2f651]
- Updated dependencies [cf2f651]
- Updated dependencies [cf2f651]
- Updated dependencies [cf2f651]
  - @moxxy/sdk@0.8.1
  - @moxxy/config@0.0.11

## 0.0.10

### Patch Changes

- Updated dependencies [0326fb0]
- Updated dependencies [2e4bc37]
- Updated dependencies [f3c798f]
- Updated dependencies [0326fb0]
  - @moxxy/sdk@0.8.0
  - @moxxy/config@0.0.10

## 0.0.9

### Patch Changes

- Updated dependencies [85f9b91]
  - @moxxy/sdk@0.7.0
  - @moxxy/config@0.0.9

## 0.0.8

### Patch Changes

- Updated dependencies [eac83e5]
  - @moxxy/sdk@0.6.0
  - @moxxy/config@0.0.8

## 0.0.7

### Patch Changes

- Updated dependencies [b928391]
  - @moxxy/sdk@0.5.1
  - @moxxy/config@0.0.7

## 0.0.6

### Patch Changes

- Updated dependencies [ad26425]
- Updated dependencies [e64aa0e]
  - @moxxy/sdk@0.5.0
  - @moxxy/config@0.0.6

## 0.0.5

### Patch Changes

- Updated dependencies [b014c3a]
  - @moxxy/sdk@0.4.0
  - @moxxy/config@0.0.5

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
