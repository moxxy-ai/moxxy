# What leaves the machine

Every outbound request moxxy makes, what triggers it, and what it carries. Written for the review that asks "where does our data go", and answered at the level of "which host, on what trigger", not "we take privacy seriously".

## Desktop analytics and error reports

All three choices in **Settings → Analytics** start off. Setup asks before provider configuration. An upgrade from the earlier notice resets sharing until the person chooses again. Closing the notice keeps sharing off. Find these controls with ⌘K or Ctrl+K by typing “privacy”.

| Destination | Trigger | Data |
|---|---|---|
| HTTPS relay `/v1/events` → OpenPanel | **Basic analytics** | A fresh random ID per consent period, random event ID, UTC timestamp, schema version, app version, platform and architecture. Counts the start of measurement, launches, days with interaction, sessions, active time, setup milestones, outcomes of foreground tasks and first success. |
| Same endpoint | **Feature usage** with Basic analytics | Approved views and actions, attachment categories and counts, built-in tool categories and operations, provider, model family, approved model, configured reasoning effort, execution path, connection and authentication category, outcomes and elapsed times. Names outside the model catalog become `custom`. |
| HTTPS relay `/v1/errors` → GlitchTip | **Error diagnostics** or an explicit confirmation after preview | Independent report ID, time, error type, optional code, process, version, environment, OS, CPU architecture, up to 40 app frames and optional build and source map IDs. Context can include the view, workspace count, presence of an active workspace or attachments, connection and streaming state and the last action. Failure details can include the process phase and exit code or signal, the connection failure category, or the tool operation and validation categories. |
| Same error endpoint | **Report a bug** → **Review report** → **Send** | The reviewed report plus the selected area, symptom and optional note of up to 500 characters. Common credentials, links, addresses and paths are masked locally. Review the text because filtering cannot detect every private detail. |

Model reports describe the first foreground provider request. Execution uses Moxxy or an external agent. The connection distinguishes direct API, local models, the Claude Agent SDK, Codex app-server and ACP. For an external agent the login is agent-managed. For a direct connection a provider may report its credential category, such as Anthropic API key or OAuth. An older runner can lack this detail. Never infer the account or subscription. Effort is the conversation setting, which a model may ignore. Missing information stays unknown.

The window signals trusted interaction only when visible and focused. It sends no key values or pointer positions. Each UTC day needs an interaction. A session starts after 30 minutes idle. Active time stops on blur, hide or at most a minute after interaction. The desktop samples interaction at most every five seconds. Automated work and history playback cannot start a session. Opening a channel or changing its configuration in Desktop can count as a feature. Standalone bots and CLI runs do not report product analytics.

Automatic reports exclude the analytics ID, exception text, messages, file paths outside the app, tool arguments and results, user documents, screenshots, audio and memory dumps. The in-memory diagnostic history holds up to 50 approved actions from the last five minutes. With diagnostics off, a manual report can include current state. **Try to reproduce the problem** temporarily enables history and a sanitized failure sample for five minutes. A recorded error keeps the time, state and actions leading up to the failure when the person returns to the form. It sends nothing automatically. Stopping, expiry or sending clears the one-time recording. Enabling automatic diagnostics starts with a fresh history.

For built-in tools, a validation report can identify input or output, the rule, an approved field label such as `command`, and expected and received types. Argument values, arbitrary field names, validation messages and console output stay out of these details. Older runners may report only a general failure. A process exit can lack a JavaScript stack. Its phase describes the last observation by the host. A signal alone cannot identify who sent it.

The two build URLs are `VITE_TELEMETRY_URL` and `VITE_ERROR_REPORTS_URL`. Each missing URL disables its transmission. The relay validates the payload and uses the connecting address in memory for rate limiting. It forwards neither that address nor the desktop’s HTTP headers. The hosting network and reverse proxy see incoming requests.

The desktop queues up to 500 events for seven days and sends batches of up to 50 events and 32 KiB. Disabling features removes pending optional events. Disabling basic analytics also disables features, cancels analytics delivery and deletes the queue and installation ID. Opting back in starts a new period. Diagnostics can remain on independently. Turning diagnostics off cancels automatic sends and clears stored diagnostics. Changing settings cannot retract data already delivered.

A separate local file, `~/.moxxy/desktop/crash-report.json`, holds the latest sanitized failure of the window, main process or desktop-managed runner. Automatic delivery at the next launch requires diagnostics at capture and delivery. Otherwise the person can review or dismiss it. An early failure may leave no report.

See the [operator guide](../apps/telemetry-relay/README.md) for retention targets, reporting definitions and verification. GitHub counts downloads separately. One person can download multiple files and generate multiple installation IDs. Report counts describe submitted reports and cannot establish a crash rate across all installations.

## Unattended: happens without you asking

| Host | Trigger | Carries | Turn it off |
|---|---|---|---|
| `registry.npmjs.org` | Starting the TUI | The installed CLI version, to compare against the published one. No identifiers, no usage data. Fire-and-forget; the result only warms a cache for the next start. | Skipped automatically for workspace/dev installs. Otherwise block the host, or run a surface other than the TUI. |
| `registry.npmjs.org` | A long-lived host (the TUI, `moxxy serve`, the desktop's runner) with an agent connection installed: once at start, then every hour | The names of the agent CLIs' npm packages (`@anthropic-ai/claude-code`, `@openai/codex`, `@opencode/cli`), to compare their newest version with the one installed. No identifiers, no usage data. | Remove the agent connection plugins you do not use, or block the host; the installed version is still read locally. |

The optional desktop requests above can also run at startup.

## On a turn: the model provider

| Host | Trigger | Carries |
|---|---|---|
| Your provider's API (`api.anthropic.com`, `api.openai.com`, an OpenAI-compatible endpoint you configured, …) | Running a turn | The conversation as the loop projects it: your prompts, the system prompt, tool definitions, and tool results. |

This is the largest and most important flow, and it is the one nobody can remove: it is what an LLM agent *is*.

What it carries in practice:

- **Tool results are content.** A `Read` result is the file. A `Bash` result is the command's output. If the agent reads a secret, that secret is in the request.
- **`${vault:KEY}` placeholders are not.** They resolve at the boundary where they are used, so the plaintext never enters the model's context, the transcript, or the event log.
- **Compaction and elision change what is sent, not where.** They reduce the projected history; they do not add a destination.

Choosing a provider is a data-processing decision. A self-hosted or OpenAI-compatible internal endpoint keeps this flow inside your network; see `plugins.provider` in [configuration](configuration.md).

### On an agent connection

On an [agent connection](agent-connections.md) the turn runs in the vendor's own CLI (Claude Code, Codex, OpenCode), and that CLI sends the request, to its vendor's hosts, on your sign-in with that vendor. What it carries is decided by the agent: its own system prompt and tools, the files and command output it reads, and the Moxxy tool results it gets back (a browser snapshot, a screenshot). Moxxy does not see that request and cannot narrow it. The agent also keeps its own copy of the conversation (`~/.claude/projects`, `~/.codex`, OpenCode's data folder), and Claude's plan mode writes plan files to `~/.claude/plans`; Moxxy neither writes nor removes those.

Moxxy's side of it stays on the machine: the agent reaches Moxxy's tools over an MCP server on `127.0.0.1` that needs a token and refuses browser requests. The first use of the Claude connection installs the Claude Agent SDK from `registry.npmjs.org`.

## On explicit action

| Host | Trigger | Carries |
|---|---|---|
| `raw.githubusercontent.com/moxxy-ai/registry` (or your `plugins.registryUrl`) | `moxxy plugins install` / `search`, and the TUI plugin picker | The request only. Response is signature-verified before use. |
| `registry.npmjs.org` | `moxxy plugins install` / `search` | The package spec being installed or the search query. |
| `api.github.com` | Installing from a GitHub spec | The repository reference. |
| Your OAuth provider | `moxxy login <provider>` | A standard OAuth 2.0 / PKCE or device-code exchange. |
| `proxy.moxxy.ai`, or your own relay | Only when a tunnel provider is active (the web surface, webhooks) | Encrypted channel traffic. Not used unless you start a channel that needs a tunnel. |
| Whatever a tool reaches | The agent calling `web_fetch`, `browser_*`, an MCP server, or a channel you started | Whatever that tool sends. Gated by the permission engine, and by the egress allow-list if configured. |

## What stays on the machine

| Data | Location | Mode |
|---|---|---|
| Conversation transcripts | `~/.moxxy/sessions/<id>.jsonl` | `0600`, dir `0700` |
| Pictures of a conversation (screenshots, attached pictures) | `~/.moxxy/sessions/<id>.media/<sha256>.<ext>` holds original bytes. Older transcripts keep their images inline. A completed regular turn or successful goal keeps the newest open working screenshot and removes the other working files. Goals waiting for input keep their screenshots. | `0600`, dir `0700` |
| Session metadata | `~/.moxxy/sessions/<id>.json` | `0600` |
| Secrets | `~/.moxxy/vault.json` (AES-256-GCM) | `0600` |
| Vault master key | OS keychain, or `~/.moxxy/vault.key` | `0600` |
| Permission policy | `~/.moxxy/permissions.json` | `0600` |
| Audit trail | `~/.moxxy/audit/<date>.jsonl` | `0600`, dir `0700` |
| Long-term memory, skills, plugins | under `~/.moxxy/` | `~/.moxxy` is `0700` |

None of these are transmitted anywhere by moxxy. An audit **sink** other than the local floor is the deliberate exception: configuring one is how you send records off the machine on purpose.

### Reading large conversation histories

Opening or resuming a named conversation restores its model and provider by
reading that conversation's log. It scans the small metadata files to preserve
legacy filename and duplicate-resolution behavior, without reading other logs.
The desktop sidebar continues to use the metadata-only listing.

JSONL readers decode one line at a time, including UTF-8 characters split across
read buffers. Statistics are folded as events arrive; restoring a conversation
and paging its history still retain the parsed events in memory. This removes
the whole-file JavaScript string limit (about 512 MiB), but a single event must
still fit in a string and a restored conversation must fit in process memory.

Existing recovery rules for malformed, foreign-session and unstamped events
remain in place. Before rewriting a repaired log, a hash of the decoded text is
compared with a second read to detect intervening changes. Repaired events are
written in chunks to a temporary file and atomically renamed over the original,
using the same backup and permission rules. This retains the existing
best-effort conflict check; it does not introduce a cross-process writer lock.
No file format migration or persistent cache is introduced.

The regression corpus compares old and incremental readers' events, metadata,
pages, warnings and repaired bytes. The opt-in scale check is:
`MOXXY_SCALE_TESTS=1 pnpm --filter @moxxy/core exec vitest run src/sessions/persistence.streaming.test.ts`.
It exercises reading and repairing a log larger than 512 MiB.

## Controlling egress

The runner reads the network settings below. Desktop analytics and error reports use the desktop main process’s own HTTP client. Check the relay addresses separately when enforcing network policy.

```yaml
network:
  # Pin a proxy the user cannot route around by clearing their shell profile.
  proxy: http://proxy.corp.example:3128
  noProxy: .corp.example,localhost
```

Set `NODE_EXTRA_CA_CERTS` in the environment when the proxy terminates TLS. Node reads it at startup, so it cannot be configured here. `moxxy doctor` reports the effective proxy with credentials masked.

To keep plugin installation inside your network, pin `plugins.registryUrl` at an internal mirror and set `plugins.installPolicy: registry-only`. To forbid runtime installation entirely, use `denied` and provision through the config manifest with `moxxy sync`.

## Auditing this yourself

Do not take this document's word for it. `moxxy doctor` reports the effective network posture, and with `security.enabled: true` every tool declares the hosts it intends to reach, which `moxxy security audit` lists. For the definitive answer on a specific machine, watch the process: these are ordinary HTTPS requests and appear in any proxy log.
