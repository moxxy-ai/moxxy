# What leaves the machine

Every outbound request moxxy makes, what triggers it, and what it carries. Written for the review that asks "where does our data go", and answered at the level of "which host, on what trigger", not "we take privacy seriously".

## There is no telemetry

moxxy sends no usage analytics, no crash reports, and no product metrics. There is no opt-out because there is nothing to opt out of. Every request below is either something you asked for or the version check named in the first table, and each is listed with the host it reaches.

## Unattended: happens without you asking

| Host | Trigger | Carries | Turn it off |
|---|---|---|---|
| `registry.npmjs.org` | Starting the TUI | The installed CLI version, to compare against the published one. No identifiers, no usage data. Fire-and-forget; the result only warms a cache for the next start. | Skipped automatically for workspace/dev installs. Otherwise block the host, or run a surface other than the TUI. |
| `registry.npmjs.org` | A long-lived host (the TUI, `moxxy serve`, the desktop's runner) with an agent connection installed: once at start, then every hour | The names of the agent CLIs' npm packages (`@anthropic-ai/claude-code`, `@openai/codex`, `@opencode/cli`), to compare their newest version with the one installed. No identifiers, no usage data. | Remove the agent connection plugins you do not use, or block the host; the installed version is still read locally. |

That is the complete list. Nothing else contacts anything until you give the agent work to do.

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
The desktop sidebar is built from the metadata files alone, except for a chat
whose metadata never recorded its first message: that one is named from its log.
Each process reads such a log once, and again only when its time or size
changes, however often the list is asked for.

JSONL readers decode one line at a time, including UTF-8 characters split across
reads. One buffer, no larger than the file needs, serves all the reads of a file,
which keeps the start quick with hundreds of chats, above all on Windows, where
reserving memory takes longest. Statistics are folded as events arrive; restoring a conversation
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

Everything above is subject to the network settings:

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
