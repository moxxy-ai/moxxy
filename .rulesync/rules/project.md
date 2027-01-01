---
root: true
targets: [codexcli]
---

# AGENTS.md — Guide for AI agents working in this repo

You are working in the **moxxy** monorepo: a local AI agent for developers that
is simple to start, safe to use, and ready to operate under organizational
policy. Its runtime is a TypeScript framework for modular agentic loops, but
that architecture is progressively disclosed rather than exposed in the
default product experience. Read `PRODUCT.md` before changing user-facing
flows, vocabulary, or navigation.
Read `docs/desktop-design.md` before changing how the desktop looks, moves or
is laid out, and update it in the same change: it is the record of the
desktop's style, and the code alone does not say which choices were deliberate.

If you're a Claude Code agent or any other autonomous agent: read this file first, then jump to the workflow under `.rulesync/subagents/` that matches your task.

Edit project rules in `.rulesync/rules/`, skills in `.rulesync/skills/` and agent workflows in `.rulesync/subagents/`. Run `pnpm rules:sync` after editing and commit the generated files. Claude Code hook definitions live in `.rulesync/hooks.jsonc` and call scripts in `.rulesync/scripts/`.

---

## Architecture, in 90 seconds

```
@moxxy/sdk     <— typed public surface (event types, define* helpers, hook signatures, provider/loop utils)
@moxxy/core    <— runtime (event log, plugin host, registries, permissions, session, skill loader)

@moxxy/tools-builtin              Read/Edit/Write/Bash/Grep/Glob + recall + Sleep
@moxxy/mode-default               "default" mode — Claude Code-style ReAct loop (registered by the CLI; first registered mode auto-activates)
@moxxy/mode-plan                  "plan" mode — read-only analysis + structured, revisable execution plan
@moxxy/mode-goal                  "goal" mode — autonomous auto-approve loop; works across turns until goal_complete
@moxxy/mode-deep-research         "research" mode — multi-query fan-out + synthesis
@moxxy/compactor-segments         DEFAULT compactor: sub-session records (one per finished turn) folded into chapters; adds `session_recall`
@moxxy/compactor-summarize        summarize-old-turns compactor; the protected floor, selectable via `plugins.compactor.default`
@moxxy/cache-strategy-stable-prefix  default prompt-cache strategy (stable-prefix breakpoints; `none` = opt-out)
@moxxy/skills-builtin             MD skills shipped with the framework

@moxxy/plugin-provider-anthropic  first-party provider
@moxxy/plugin-provider-openai     OpenAI API-key provider (Responses API) + official GPT-Live session negotiation
@moxxy/plugin-vault               encrypted secret store (AES-256-GCM + keytar fallback)
@moxxy/plugin-memory              long-term memory journal + TF-IDF / vector recall
@moxxy/plugin-cli                 Ink TUI components + interactive PermissionResolver
@moxxy/plugin-telegram            Telegram channel (TOFU pairing)
@moxxy/plugin-channel-http        HTTP channel (auth + allow-list resolver)
@moxxy/plugin-channel-web         web surface channel — serves a browser app rendering agent-authored view-spec UIs over a WebSocket
@moxxy/plugin-view                present_view tool — agent-authored JSX-like view-spec parsed into a validated AST channels can render
@moxxy/plugin-mcp                 MCP server bridge
@moxxy/plugin-embeddings-openai   OpenAI embeddings
@moxxy/plugin-embeddings-transformers   on-device embeddings via xenova
@moxxy/plugin-browser             web_fetch tool + Playwright sidecar (heavy)
@moxxy/plugin-scheduler           cron/heartbeat: time-driven prompts + auto-scheduled skills
@moxxy/plugin-workflows           swappable DAG engine: chain skills/prompts/tools into saved, schedulable pipelines
@moxxy/plugin-security            opt-in capability isolation: Isolator interface + `none` / `inproc` impls
@moxxy/isolator-worker            worker_threads-based Isolator (memory + time + JS-state isolation)
@moxxy/isolator-subprocess        subprocess Isolator (kernel-enforced process boundary)
@moxxy/isolator-wasm              WebAssembly Isolator (zero ambient authority; experimental)
@moxxy/plugin-provider-claude-code  "Claude Agent" connection: Claude Code does each turn through the Claude Agent SDK (installed into ~/.moxxy on first use) on the Claude Pro/Max sign-in
@moxxy/plugin-provider-codex-agent  "ChatGPT — Codex agent" connection: Codex does each turn through `codex app-server` (the person's installed Codex CLI) on the ChatGPT sign-in
@moxxy/plugin-provider-acp        agent connections over the Agent Client Protocol; first entry "OpenCode agent" (`opencode`): OpenCode does each turn through `opencode acp` with the person's own OpenCode setup and models
@moxxy/agent-connection-kit       shared parts of agent connections (vendor agent does the turn via `agentStep`): Moxxy tools MCP server, line JSON-RPC client, live agent session pool, mode mapping, CLI version/update checks, turn inbox, one-off transcript
@moxxy/plugin-provider-admin      register OpenAI-compatible providers at runtime
@moxxy/plugin-oauth               generic OAuth 2.0 + PKCE / device-code
@moxxy/plugin-stt-whisper         OpenAI API-key transcription (gpt-transcribe; whisper-1 retained for existing configs)
@moxxy/plugin-computer-control    macOS native input (screenshot/click/type)
@moxxy/plugin-subagents           dispatch typed sub-agents from a turn
@moxxy/plugin-commands            built-in slash commands (/info, /clear, /compact, …)
@moxxy/plugin-self-update         agent edits its own plugins/skills (Tier 1) + core (Tier 2)
@moxxy/plugin-plugins-admin       install / remove / enable / disable plugins at runtime (model tools + `moxxy plugins` CLI + `/plugins` picker)
@moxxy/plugin-usage-stats         per-session token + cost accounting
@moxxy/plugin-webhooks            external-event triggers (verified HTTP listener + tunnels)
@moxxy/runner                     bare session runner; channels attach over a unix socket (JSON-RPC)

@moxxy/config      defineConfig + loader (cosmiconfig-style discovery + zod validation)
@moxxy/testing     FakeProvider + record/replay harness
@moxxy/chat-model  UI-neutral chat model: event→block fold (tool/skill/subagent grouping) + format helpers + markdown AST + a chunked append log; shared by the Ink TUI and the desktop
@moxxy/cli         the `moxxy` binary

apps/desktop                 Electron desktop app — attaches to @moxxy/runner, renders a TUI-equivalent chat surface. Self-updates its JS layers (renderer+main+preload+IPC) via a signed app bundle behind an immutable bootstrap loader (electron/main/bootstrap.ts) — no reinstall; native-shell bumps go through electron-updater (Tier 2). See docs/desktop-self-update.md.
@moxxy/desktop-ipc-contract  typed IPC boundary (channel names + payloads + Zod validation) shared by the desktop's main / preload / renderer
@moxxy/desktop-host          the desktop's Electron main process: runner pool + supervisor, session driver, IPC handlers, append-only NDJSON chat log, security gates, and the self-update gate/stager (the node-only @moxxy/desktop-host/app-update subpath baked into the bootstrap)
@moxxy/desktop-ui            framework-light, dependency-free React UI primitives (single-file SVG Icon set, Modal/ConfirmModal portal, Skeleton placeholders); shared by the renderer and a future web channel
@moxxy/client-core           DOM-free headless client layer (chat/connection/ask stores + use* React hooks + transport seam + platform-capability registry); used by the desktop renderer
@moxxy/client-platform-web   web implementations of the client-core platform capabilities (mic capture, Web Speech TTS, localStorage KV, window event bus)
@moxxy/design-tokens         framework-neutral design tokens (colors/fonts/radii/shadows) + :root CSS-variable generator; consumed by the desktop renderer
```

**State model.** Every interaction appends to an immutable event log; derived state is a pure fold. Any session can be replayed from its log.

**Plugin model.** Plugins are TS code distributed as `@moxxy/*` npm packages, auto-discovered via `package.json#moxxy.plugin.entry`. The CLI also auto-loads any package under `~/.moxxy/plugins/*/` that carries that manifest. Plugins contribute `tools`, `providers`, `loopStrategies`, `compactors`, `cacheStrategies`, `channels`, and `hooks` via `definePlugin({...})`.

**Caching model.** A `CacheStrategy` decides *where* prompt-cache breakpoints go and returns provider-neutral `CacheHint`s (`{ target: 'tools' | 'system' | { messageIndex } }`); the provider expresses them (Anthropic → `cache_control`). One is active per session — registered via plugins exactly like compactors/modes; first registered auto-activates. `@moxxy/cache-strategy-stable-prefix` is the default (static prefix + rolling tail); `none` opts out. `plan()` MUST be deterministic given identical inputs — a non-deterministic breakpoint shifts the cached prefix between calls and silently defeats the cache (paying 1.25x writes for 0 reads).

**Context model.** Three layers keep one long-running session inside the window, all expressed as EVENTS the projection folds, never as mutations of history. (1) **Elision** stubs bulky old tool results (`recall(callId)` expands them). (2) **Compaction** replaces a seq range with a summary; the default `segments` compactor records each finished turn as one dense sub-session record and folds old records into chapters once the index passes its cap, so context is bounded by policy rather than by session length. `session_recall` searches those records, `recall({ turnId })` restores one verbatim. (3) **Memory** (`@moxxy/plugin-memory`) persists across sessions. A compaction range fully contained in a LATER range is superseded (see `activeCompactionRanges`), which is what lets a compactor re-compact its own summaries.

**Channels.** A `Channel` is a bidirectional surface that drives a Session — TUI, Telegram, HTTP, etc. Channels expose `subcommands` for one-shot maintenance ops (`moxxy channels telegram pair|unpair|status`); the CLI's `bin.ts` knows nothing about specific channels.

**Skill model.** Skills are Markdown files with YAML frontmatter (Claude Code-compatible). They are *prompt-only* — never executable code. Resolution order:

2. `./.agents/skills/<name>/SKILL.md`, then `./.claude/skills/<name>/SKILL.md` (project, shared with other agents)
3. `~/.moxxy/skills/**/*.md` (user; **default target for auto-synthesized skills**)
4. `~/.agents/skills/<name>/SKILL.md`, then `~/.claude/skills/<name>/SKILL.md` (user, shared with other agents; only with config `skills.includeHomeFolders: true`, see `homeSharedSkillDirs`)
5. `<plugin>/skills/**/*.md` (bundled with a plugin via `skillsDir`)
6. `@moxxy/skills-builtin`

Agent connections are offered only the shared skills they do not read themselves (Claude Code reads `.claude/skills`, Codex `.agents/skills`, OpenCode both; see `skillFolders` / `*_SKILL_FOLDERS`).

**Project instructions.** Native-harness turns get the chat folder's `AGENTS.md` / `CLAUDE.md` (repo root down to cwd, plus `~/.moxxy/AGENTS.md`) in the system prompt via the `@moxxy/project-instructions` builtin (`packages/core/src/project-instructions/`). Vendor agents read these files themselves.

When a user prompt matches no existing skill, the loop invokes `synthesize_skill` (built-in tool), persists to user scope, hot-swaps the registry via `SkillRegistryImpl.replaceAll`, and routes the next request through the new skill.

**Secrets.** API keys are resolved in this order: explicit `provider.config.apiKey` in `moxxy.config.ts` → `@moxxy/plugin-vault` (encrypted file under `~/.moxxy/vault.json`, unlocked via keytar or `MOXXY_VAULT_PASSPHRASE`) → `<PROVIDER>_API_KEY` env var → interactive prompt (TTY only; prompted values are persisted to the vault).

**Permission flow.** Every tool call passes through (1) `dispatchToolCall` hooks (plugins can `deny` or `rewrite`), (2) `PermissionEngine` policy file at `~/.moxxy/permissions.json` (with `inputMatches` regex support), (3) the conversation's auto-approve (`Session.setAutoApprove`, recorded in the log so every client of the session shares it; skipped under a scoped resolver), then (4) the active `PermissionResolver` (deny-by-default headless, interactive TUI/Telegram/HTTP allow-list, or `createDeferredPermissionResolver` from core for new channels). Decisions of `allow_session` are remembered per resolver instance.

---

## The hard invariants (dep-cruiser enforced)

1. **`@moxxy/sdk` has zero internal deps.** It's the typed public surface.
2. **`@moxxy/core` never imports a plugin.** Static imports from core into `@moxxy/plugin-*`, `@moxxy/mode-*`, `@moxxy/compactor-*`, `@moxxy/cache-strategy-*`, or `@moxxy/skills-builtin` are forbidden. Plugins are dynamically loaded — pulling them in statically inverts the dependency arrow.
3. **Plugins CAN import from `@moxxy/core`** (and several do — channels need `Session`, `runTurn`, `createDeferredPermissionResolver`). The hard rule is the reverse direction.
4. **No circular deps.** Re-route through `@moxxy/sdk`.

Run `pnpm check:deps` to verify after structural changes.

---

## Workflows you can execute

| Task | Open this file |
|---|---|
| Create a new Markdown skill | `.rulesync/subagents/skill-author.md` |
| Create a new `@moxxy/plugin-*` package | `.rulesync/subagents/plugin-author.md` |
| Add one tool to a plugin | `.rulesync/subagents/tool-author.md` |
| Implement an `LLMProvider` for a new model API | `.rulesync/subagents/provider-author.md` |
| Build a text-to-speech `Synthesizer` plugin (ElevenLabs / OpenAI TTS / local) | `.rulesync/subagents/synthesizer-author.md` |
| Build a new loop strategy | `.rulesync/subagents/loop-strategy-author.md` |
| Build a new `Compactor` | `.rulesync/subagents/compactor-author.md` |
| Build a new `CacheStrategy` (prompt-cache breakpoints) | `.rulesync/subagents/cache-strategy-author.md` |
| Build a new `Channel` | `.rulesync/subagents/channel-author.md` |
| Add a security isolator (worker / subprocess / wasm / docker / …) | `.rulesync/subagents/isolator-author.md` |
| Modify `@moxxy/core` itself | `.rulesync/subagents/core-extender.md` |
| Reproduce and isolate a bug | `.rulesync/subagents/bug-hunter.md` |
| Identify gaps and propose improvements | `.rulesync/subagents/self-improver.md` |

**Skill library.** Beyond these deep workflows, `.rulesync/skills/` holds ~28 thin,
task-scoped SKILL.md checklists (dev loop, every extension point, verify/debug
recipes, process rules) — scan the index at `.rulesync/skills/README.md` and read
only the one that matches your task. Claude Code hooks in `.claude/settings.json`
(see `.rulesync/scripts/README.md`) backstop the typecheck gate and the changeset
requirement automatically.

---

## Tech guardrails — do this, not that

### Do

- **Rebuild the whole repo after every code change, before reporting work done.** Run `pnpm build` (root → `turbo run build`) — it's turbo-cached so unchanged packages are instant; only what you touched recompiles. The CLI binary is bundled by tsup and won't reflect source edits until rebuilt, so "tests pass" is not "the app works." Don't claim a change is done or hand off without a green full build.
- **Use the SDK's shared helpers.** `collectProviderStream`, `projectMessagesFromLog`, `isRetryableError`, `zodToJsonSchema`, `CachedEmbeddingProvider` — all exported from `@moxxy/sdk`. New loops/providers/embedders should compose these instead of reimplementing.
- **Assume nobody ran it on Windows.** You cannot run it there before pushing; the `Windows test` job is the first time the suite meets Windows, and the installer is exercised only for some paths. A change touching processes, sockets, file paths, permissions, the shell or packaging follows the `windows-parity` skill (`docs/windows-parity.md` has the faults this has already caused).
- **Guard, don't chain.** State an assumption once with `invariant(cond, 'why')` / `assertDefined(x, 'what')` (both from `@moxxy/sdk`) or an early return, then dereference plainly. No non-null assertions (`x!`) — ever; no optional chains of depth ≥2 (`a?.b?.c`). A single `?.` on a genuinely-optional read is fine. A guard fails loudly at the assumption site; a `?.` chain silently yields `undefined` far from the cause, and `!` hides the assumption entirely.
- **One state, every surface.** When a feature works in the desktop AND somewhere else (a channel bot, the TUI, another attached client), decide up front where its state lives and make every surface read and change that one state — never a flag per surface. Put conversation state in the session (recorded in the event log / reported in `SessionInfo`, pushed to clients via `info.changed`), then test that a change made on one surface shows on the others. Per-surface copies drift: auto-approve once lived both on the Discord bot and on the desktop driver, so `/auto-approve` in Discord never showed in the desktop chat with the bot.
- **Name every new desktop option where the palette can find it.** The ⌘K palette searches a hand-kept index, not the screen: a control added to a settings section is named in that section's `finds` in `apps/desktop/src/settings/sections.ts` (label + the other words people type for it), a new settings section is a new entry in `SETTINGS_SECTIONS`, and a new view or a section of another view goes in `apps/desktop/src/shell/navigation/places.ts`. Then add the words to the query table in `shell/navigation/search-places.test.ts`. Nothing fails when you skip this — the option simply cannot be found by name, which is how Providers once looked lost: they sat in a view nobody thought to open.
- **Wait on events, not timers.** When code or the agent waits for work to finish, wake it from the work's own completion signal (an emitter, a subscription, a child's `exit`) with `waitFor` / `wakeAfter` from `@moxxy/sdk`: it subscribes before the first check so a finish is never missed, and treats a deadline as "still running", never as "done". A fixed poll interval adds up to one interval of latency to every wait — a coordinator once noticed a finished agent only on its next 500 ms tick. For the agent itself, long commands run as background jobs (`Bash` `background: true` → `Wait` / `StopJob`); `Sleep` is only for a real pause.
- **Filter event-log subscribers by `turnId`** when serving multiple turns on one Session (e.g., HTTP channel). The shared `session.log` fans out to every listener; without the filter, concurrent turns cross-contaminate (see `run-turn.ts`).
- **Persist atomically.** Vault, permissions, memory, skills — anything writing a whole file does `writeFile(tmp); rename(tmp, final)`. POSIX rename is atomic; crash mid-write leaves the previous file intact.
- **Serialize file-state mutators per instance.** Stores that read-modify-write the whole file (vault, permissions) need a promise-chain mutex; otherwise two concurrent mutations clobber each other.
- **Track high-water marks in compactors.** Re-scanning from index 0 every call layers nested summaries; check prior `CompactionEvent.replacedRange[1]` and resume after.
- **Wire every lifecycle hook.** `onEvent` needs `EventLog.subscribe → dispatcher.dispatchEvent`. `onShutdown` needs `Session.close()`. Declaring a hook without dispatching it is a silent dead-letter (we shipped that bug once — don't repeat).
- **Use `Session.setPermissionResolver(r)`** to swap resolvers. Never `(session as unknown as {resolver}).resolver = ...`.
- **Use `defineX(spec): XDef` factories.** They `Object.freeze` the spec and (for `definePlugin`) stamp `__moxxy: 'plugin'` and a default `version`.
- **Add a changeset to EVERY PR — CI enforces it.** Run `pnpm changeset` (or hand-write `.changeset/<name>.md`) and pick the bump for `@moxxy/cli` / `@moxxy/sdk` / `@moxxy/desktop`. No changeset → no version bump → nothing ships. The `Changeset present` CI job fails any PR without one. For a change that releases nothing (docs / CI / tests), say so on purpose with `pnpm changeset --empty`. See [Releasing](#releasing-changesets).
- **Write the changelog and the PR for the public.** The changelog, the PR title and the PR description are public. Keep them short: what the user gains and how it works now. When behaviour changes, update `docs/` in the same PR; the details go there.

### Don't

- **Don't add a dependency without justification.** The framework is intended to be light. Built-ins use only Node stdlib + `zod` + `ulid` + `jiti`. Plugin authors can add their own — but core/SDK stays minimal.
- **Don't import bare `'zod'`.** The catalog is zod 4, but Moxxy's schemas are zod 3 ones: import from `'zod/v3'` or use `z` from `@moxxy/sdk`. `zodToJsonSchema` reads zod 3 internals, so a zod 4 schema reaches the model with no fields. Lint enforces it (`no-restricted-imports` in `eslint.config.js`).
- **Don't import from `@moxxy/core` inside `@moxxy/sdk` or any plugin that contributes to the loop runtime** (loops, compactors, providers without UI). Channels are the exception.
- **Don't mutate the event log.** Append-only. Compaction adds a `compaction` event with `replacedRange`; selectors honor it. Selectors must stay pure folds.
- **Don't introduce features that need importing a plugin from core.** Use lifecycle hooks, or pass services via closure (see `buildSynthesizeSkillPlugin(session)` for the pattern).
- **Don't bypass the permission engine.** Tool handlers trust that their input has already been gated by `dispatchToolCall` + `PermissionEngine` + the active `PermissionResolver`. Don't add ad-hoc "is this safe" checks inside handlers.
- **Don't write multi-paragraph docstrings or disposable planning files.** Durable product contracts and user documentation are welcome; code comments belong only where the WHY is non-obvious.
- **Don't `--no-verify` git commits or bypass dep-cruiser.** Fix the underlying issue.

---

## Branching model

Two long-lived branches:

- **`development`** — the integration branch and the repo **default**. Every feature/fix PR targets it and must be green here (build + typecheck + lint + test + `Changeset present` + deps). This is where continuous development happens **and where versioning + releasing run from**.
- **`main`** — the **production** branch, **publish-only and machine-advanced**. You never push it, never open a PR into it, and never feature-branch off it. The **Release** workflow advances it to exactly `development`'s content as one clean `Release: v…` commit per release; `git log --first-parent main` is the release history.

So: **branch off `development`, PR back into `development`. Never target `main`.**

**Cutting a release** — one workflow, `.github/workflows/release.yml`, runs on `development` (daily `cron` 06:00 UTC + on-demand `workflow_dispatch`). In a **single run** it:
1. **Versions** — if changesets are pending on `development`, consolidates them into **one** `changeset version` bump committed to `development` (land as many changeset-carrying PRs during the day as you like; they batch into the daily bump).
2. **Publishes** the bumped packages to npm via `scripts/safe-publish.mjs` (idempotent — skips versions already on the registry).
3. **Advances `main`** — copies development's tree onto `main` as one `Release: v…` commit via `git commit-tree` (tree = development, parent = current `origin/main`), then fast-forwards `main`.
4. **Cuts the desktop** release when `@moxxy/desktop`'s version changed.

> **Why this can never conflict (the old failure, fixed):** advancing `main` is a tree **copy**, not a merge — `commit-tree` makes a commit whose tree is development's and whose parent is `origin/main`, so there is no merge-base, no 3-way, no hunks to reconcile. Conflict-freedom is a property of git's object model, not of any workflow firing. The previous design squash-merged a `development → main` PR and leaned on a `sync-back.yml` (`on: push: main`) to repair the ancestry a squash breaks — but GitHub never fires workflows for `GITHUB_TOKEN` pushes, so the sync-back never ran, `main` drifted out of ancestry, and every `dev → main` PR re-conflicted. There is **no `development → main` PR, no squash-merge, and no sync-back** anymore.

## Agent connections: live check before merging

Claude Code, Codex, OpenCode and Google Antigravity update independently. CI can check their protocols. Real conversations require a local sign-in.

- **CI** runs `.github/workflows/agent-cli-compat.yml` daily and on PRs that touch a connection. It checks the latest and minimum supported CLIs, including the Google downloads and their checksums. It also checks Codex protocol kinds, OpenCode 1's protected HTTP API and background support, that Moxxy's plugin loads in OpenCode 2 and reports, and that an agent asked for a session that does not exist says so in words Moxxy reads. Run `pnpm test:agents:compat` locally without calling a model.
- **CI** also runs `.github/workflows/agent-cli-install-update.yml` daily and on PRs that touch how `agent-connection-kit` finds, judges or updates an agent (`agent-cli.ts`, `cli-owner.ts`, `cli-version.ts`, `whole-program-update.ts`, `windows-file.ts`, `agent-versions-blocked.*`) or the check itself. On fresh macOS, Linux and Windows machines each vendor's own installer puts the release before the newest in a throwaway home; Antigravity's installer only brings the newest, so Antigravity starts from Moxxy's minimum supported version instead. Moxxy's check must find each install as one it updates itself, its update must bring the newest, and the check afterwards must offer nothing more. On macOS Claude Code also runs with its update laid out inside a `claude.app` bundle; if Claude leaves none, the run is red because the check no longer covers that layout. Red means Moxxy, or that check, has to change; a vendor download that failed is only a warning. It is not a required check. Run `pnpm test:agents:install-update` locally (`--agent claude`, `--from minimum`); it never touches your own agent copies.
- **Local conversations** run through all four connections with `pnpm test:agents:live`. Choose one with `--agent claude|codex|opencode|agy`. The checks cover a reply, a file change, a Moxxy tool, a follow-up, Stop, resuming after restart, going on when the agent's own session is gone and supported background work. Google also tests write refusal and two Moxxy subagents. Google ACP itself exposes no list or individual stop for native background jobs; Moxxy takes both from Antigravity's own files and processes, and the check covers its commands. Tests use account quota and write to `.live-reports/`.

**Run `pnpm test:agents:live` on the final local commit before opening a PR into `development`.** Repeat the full check whenever the PR head changes, including after a rebase. Confirm before merging that the report matches the current head. Run it before every release as well. Put the report's commit, the CLI versions and every result in the PR or the hand-off. An agent that could not be checked (not installed, not signed in) is reported as **not checked** — never as passing — and a `FAIL` blocks the merge until it is fixed or the owner accepts it in writing.

### Holding back a broken agent version

When a new Claude Code, Codex, OpenCode or Antigravity release breaks with Moxxy (the daily `agent-cli-compat.yml` turns red, or a user reports it), add it to `packages/agent-connection-kit/src/agent-versions-blocked.json` under the agent's command, with a reason of a few words:

```json
"claude": [{ "version": "2.2.0", "reason": "Does not answer in Moxxy" }]
```

Merge it into `development` in its own small PR. Every install reads the file from `development` at most once an hour, so it takes effect without a release; the copy shipped with a build is only the fallback when the file cannot be read. While a version is on the list, Moxxy does not offer it as an update (no Update button and no card, and `moxxy agents update` refuses with the reason), and an install that already has it gets one closable card saying it may not work well until a fixed version is out. The vendors' updaters always bring the newest version, so the list can hold an update back but never pick an older one. Remove the entry once a fixed version is out, or once Moxxy is fixed for it.

Every PR into `development` carries the box "I ran `pnpm test:agents:live` on this PR's latest commit" from `.github/pull_request_template.md`. An agent opening a PR with its own `--body` copies that line in, unticked; whoever ran the check ticks it. Until then the `Agent live check confirmed` check (`.github/workflows/agent-live-confirmed.yml`) is red. It is a reminder, not a lock: branch protection does not require it, so Merge stays possible and the release workflow, which pushes without a PR, never meets it. Dependabot PRs skip it.

## Releasing (changesets)

Versioning and publishing are driven by **changesets** — there is no manual `npm version` / `npm publish`. **Every feature PR (→ `development`) must include a changeset — CI (the `Changeset present` job) fails it without one.** A change that releases nothing (docs / CI / tests) still needs one: add an empty changeset with `pnpm changeset --empty`. (There is no separate release PR — the daily Release workflow versions and ships whatever changesets merged to `development` that day.)

- **Published packages:** only `@moxxy/cli` and `@moxxy/sdk` (everything else is `private` and bundled into the CLI binary by tsup). The private **`@moxxy/desktop`** also rides changesets — naming it cuts a desktop installer release (it is never published to npm), and because the desktop depends on `@moxxy/cli` / `@moxxy/sdk`, a CLI/SDK bump cascades a patch bump to it automatically.
- **Add one:** `pnpm changeset` → pick the package(s) + bump (patch / minor / major) + write a one-line summary. This drops a file in `.changeset/`. Commit it with your PR.
- **What happens, in order** (all in `.github/workflows/release.yml`, on `development`, daily/on-demand):
  1. **Version:** `changeset version` bumps `package.json` versions, writes changelogs, deletes the consumed changesets — committed to `development`.
  2. **Publish:** `scripts/safe-publish.mjs` publishes the bumped packages to npm (idempotent — re-runs skip versions already on the registry).
  3. **Advance `main`:** development's tree is copied onto `main` as one `Release: v…` commit (`git commit-tree`, parent = `origin/main`) and fast-forwarded — a tree copy that cannot conflict, no PR, no merge.
  4. **Desktop:** if `@moxxy/desktop`'s version changed, the installers build and a **draft** `desktop-v<version>` release is cut (tag pushed only after every build leg succeeds).
- **Publish uses `pnpm publish`, not `npm publish`** — pnpm rewrites the `workspace:*` and `catalog:` protocols to real version ranges. `npm publish` ships them verbatim and the tarball becomes uninstallable (`EUNSUPPORTEDPROTOCOL "workspace:"`). Don't change `safe-publish.mjs` back to `npm publish`.

## Quick commands

```sh
pnpm install              # install workspace deps
pnpm -r build             # build every package
pnpm -r typecheck         # typecheck every package
pnpm -r test              # run every test suite
pnpm --filter <pkg> test  # run a single package's tests
pnpm check:deps           # enforce architectural invariants
pnpm test:agents:compat   # agent CLIs still speak what the connections expect (no sign-in)
pnpm test:agents:live     # real turns through Claude Code / Codex / OpenCode / Google Antigravity — before merging

# Try the CLI:
node packages/cli/dist/bin.js --help
ANTHROPIC_API_KEY=sk-... node packages/cli/dist/bin.js -p "list files" --allow-tools Read,Glob
moxxy doctor --check-keys  # diagnose config / vault / providers / channels
moxxy channels             # list registered channels + subcommands
moxxy plugins new myplug   # scaffold a user-scope plugin
```
