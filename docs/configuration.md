# Configuration reference

Moxxy can load a `moxxy.config.ts` file from the project root. The CLI setup flows create and update configuration for common cases.

## Example

```ts
import { defineConfig } from '@moxxy/config';

export default defineConfig({
  plugins: {
    provider: {
      default: 'anthropic',
      items: {
        anthropic: {
          model: 'claude-sonnet-5-5',
          config: { apiKey: '${vault:ANTHROPIC_API_KEY}' },
        },
      },
    },
    mode: {
      default: 'default',
    },
    packages: {
      '@moxxy/plugin-browser': { enabled: false },
    },
  },
});
```

`${vault:NAME}` placeholders are resolved when a session starts, through the **active secret provider** with the local vault as fallback, which is the same path `ctx.getSecret(name)` takes inside a tool. A placeholder therefore means the same thing in config as it does anywhere else. The vault unlocks through the OS keychain by default and supports a passphrase fallback. Headless environments can provide that passphrase with `MOXXY_VAULT_PASSPHRASE`.

### The model a new conversation starts with

```yaml
plugins:
  provider:
    default: codex-agent          # the provider a new conversation starts on
    items:
      codex-agent:
        model: gpt-6-luna          # the model it runs when a turn names none
context:
  reasoning: { effort: medium }
  fast: true
```

A turn runs on the model it names; without one, on the model the conversation last ran on; in a new conversation (also one `/new` starts, and one restarted before its first turn), on `items.<provider>.model`; when that is not set, on the provider's light starter model (`starterModel`: Haiku 5.5 for Claude, GPT-6 Luna for Codex, so an unset default does not spend a plan on the biggest model); and only when the provider names none, or no longer lists it, on the first model it lists. This is one setting for every surface: the desktop, `moxxy` in the terminal, the runner and the channels all read it when a conversation starts. The desktop writes it in **Settings → Providers → Default model** (model, effort and fast in one row). Conversations already open keep what they run on.

Local models (`local` provider, `LOCAL_MODEL_BASE_URL` or `items.local.config.baseURL`): Moxxy plans compaction around the context the server really gives the model. Ollama reports it through `/api/ps` and `/api/show`, LM Studio 0.4+ through `/api/v1/models` (the context a loaded model was loaded with). A model that is not loaded yet counts as 4096 tokens until the server loads it; a server with neither API counts as 8192.

### Reasoning effort and fast mode

```yaml
context:
  reasoning: { effort: high }   # low | medium | high | xhigh; `true` for the provider's default; leave out for off
  fast: true                    # the provider's faster, pricier tier
```

`fast` asks OpenAI (the API and the ChatGPT-plan Codex backend) for `service_tier: "priority"`, its fast mode: answers come about 1.5× faster and use 2–2.5× more of the plan or credits. It reaches only models that offer it (`supportsFast` in the provider's catalog). Both settings belong to the conversation: the desktop sets them under the model list in **Model & usage**, every client of the conversation sees the change. A change made there stays with that workspace: its next runner gets it back, and other workspaces start with the values above.

### The reminder about a step that did not get done

```yaml
context:
  unfinishedStepCheck: false   # leave out for on
```

When a turn ends right on a step that did not get done — a run of browser or Computer Use steps that stopped short of its last step — the agent is reminded once, before the turn closes, to take another way or to say plainly what stops it. The reminder is asked at most once in a turn and only then: not after a later step that worked, not after the agent handed the page over to you, not after a permission you refused, an error, or Stop. A step that was delivered but whose effect was not seen is checked first, never sent again blind. With `false` the turn ends as before and nothing is asked. `moxxy` in the terminal, the desktop and the channels read the same setting.

### Skill folders

```yaml
skills:
  extraDirs:
    - ~/work/team-skills       # more folders with your skills
  includeHomeFolders: true     # also ~/.claude/skills and ~/.agents/skills; leave out for off
```

Moxxy reads `~/.moxxy/skills` and, in the working folder, `.moxxy/skills`, `.claude/skills` and `.agents/skills`. `extraDirs` adds folders to these. In your own `~/.moxxy/config.yaml` it can name any folder on the computer. In a project's settings file it names folders of that project, and Moxxy says so when it leaves another one out. `~` is your home folder, a relative path starts at the working folder, and the lists of both files count together.

When two skills have the same name, the later one in this order is used: built-in, plugin, `extraDirs`, `~/.claude/skills`, `~/.agents/skills`, `~/.moxxy/skills`, then the project's `.claude/skills`, `.agents/skills` and `.moxxy/skills`. What a skill file looks like is in [Skills](features.md#skills).

Do not commit plaintext credentials. See [SECURITY.md](../SECURITY.md) for the security model and hardening guidance.

## Environment variables

Provider keys such as `ANTHROPIC_API_KEY` and `OPENAI_API_KEY` are detected automatically. Moxxy-specific variables are listed below.

### Runtime and storage

| Variable | Effect |
|---|---|
| `MOXXY_HOME` | Overrides the `~/.moxxy` directory used for the vault, permission rules (`permissions.json`), skills, workflows, memory, plugins, self-update transactions, the policy-bundle cache, sessions, and services. Collaborative-mode sockets and run folders stay under `~/.moxxy/collab` so every process of a run finds them. |
| `MOXXY_DEBUG=1` | Enables verbose CLI errors and process diagnostics. |
| `MOXXY_VAULT_PASSPHRASE` | Supplies a headless vault passphrase instead of using the OS keychain. |
| `MOXXY_NO_KEYCHAIN` | Set to `1` to keep the vault off the OS keychain: the key is read from and written to `~/.moxxy/vault.key` only. The test suite sets it. |
| `MOXXY_SESSION_ID` | Resumes a specific persisted session when running `moxxy serve`. |
| `MOXXY_SESSION_IMAGES=inline` | Keeps each new picture of a conversation inline in its transcript, as before, instead of in a file of its own under `~/.moxxy/sessions/<id>.media/`. Transcripts written either way read the same. |
| `MOXXY_WORKING_SCREENSHOTS=keep` | Keeps every screenshot Computer Use and Moxxy Browser take while working, as before, and sends them all to the model. By default, when a turn finishes, the newest is kept and the others are deleted; the model is told in their place that the screenshot was not kept. A stopped or failed turn keeps them until a later turn finishes. |
| `MOXXY_RUNNER_SOCKET` | Overrides the runner's Unix socket path. A socket path longer than the system binds (103 bytes on macOS, 107 on Linux) — this one, or one under a deep `MOXXY_HOME` — moves to a short name in the per-user runtime or temp folder; when neither is private to the user, the runner refuses to start and says to shorten `MOXXY_HOME`. |
| `MOXXY_RUNNER_STRICT_ABORT=1` | Denies cross-client turn aborts instead of allowing and audit-logging them. |
| `MOXXY_NO_CORE_UPDATE=1` | Disables registration of Tier 2 core self-update tools. |
| `MOXXY_FIXTURES` | Selects `record`, `replay`, or `passthrough` provider fixture mode for tests. |

## Scopes and precedence

Configuration is merged from four layers, highest authority first:

| Scope | Location | Notes |
|---|---|---|
| system | `/etc/moxxy/config.yaml`, `%PROGRAMDATA%\moxxy\config.yaml`, or `$MOXXY_SYSTEM_CONFIG` | Operator-managed. YAML only, and the only layer that can lock keys. |
| user | `~/.moxxy/config.yaml` | |
| project | `moxxy.config.yaml` (or `.ts`) found by walking up from the working directory | |
| explicit | `--config <path>` | |

The system layer is YAML only on purpose: an executable file there would run as whoever starts moxxy, so a misconfigured `/etc/moxxy` would become a privilege-escalation path.

### Installing a baseline

`moxxy profile enterprise` prints a system-scope config with the security controls already locked. It only prints: the file it belongs in is root-owned and carries site-specific entries (proxy URL, audit sink) that have no safe default, so an operator reviews it before placing it.

```sh
moxxy profile list
moxxy profile enterprise                              # review
moxxy profile enterprise | sudo tee /etc/moxxy/config.yaml
moxxy doctor                                          # confirm what took effect
```

### Keeping a fleet on the same plugin set

`plugins.packages` is the install ledger. Commit it with a project, or push it from the system scope, and `moxxy sync` converges a machine on it.

```sh
moxxy sync            # install what the manifest declares and is missing
moxxy sync --check    # report drift, exit 1, change nothing
```

`--check` exits non-zero only for *missing* packages, so it works as a provisioning gate in CI. Sync never removes anything: a package a user installed themselves is reported as extra, and removing it is their call.

### Locking settings a user must not change

A system config can pin dot-paths. Every listed path is stripped from the user, project, and explicit layers before merging, and the attempt is reported on stderr.

```yaml
# /etc/moxxy/config.yaml
security:
  enabled: true
network:
  proxy: http://proxy.corp.example:3128
locked:
  - security.enabled
  - network.proxy
```

Locking a parent (`network`) pins the whole subtree, not just the leaves already present.

### Executable project configs

`moxxy.config.ts` (and `.js`/`.mjs`/`.cjs`) is code, executed with your full privileges before the permission engine, the vault, or any isolator exists. Because the search walks up from the working directory, entering a cloned repository used to run its config silently.

Moxxy now asks before running one, and remembers the approval against the file's **content**, so editing it asks again:

```sh
moxxy config trust                 # approve ./moxxy.config.ts
moxxy config trust path/to/cfg.ts  # approve a specific file
moxxy config trust --list          # what has been approved
moxxy config untrust <file>        # withdraw approval
```

A non-interactive run has nobody to ask, so it skips the file rather than executing unreviewed code. Pre-approve with `moxxy config trust` when provisioning a daemon or a container image. To forbid executable configs entirely on a managed host:

```yaml
# /etc/moxxy/config.yaml
config:
  allowExecutable: false
```

YAML configs are data and are never gated.

### Permission rules an operator can push

`permissions.allow` / `permissions.deny` in config are applied as an **immutable layer above** `~/.moxxy/permissions.json`. They are checked first, never written back, and cannot be removed by editing that file, by answering "allow always", or by deleting it. Put them in the system scope with `permissions` in `locked:` and they become policy a user cannot get rid of.

```yaml
permissions:
  deny:
    # Anchored and path-aware: covers /etc and everything under it.
    - name: Read
      inputPathPrefix: { path: /etc }
      reason: managed policy
    - name: Read
      inputGlob: { path: "**/.ssh/**" }
  allow:
    - name: Read
      inputPathPrefix: { path: /srv/app }
```

Four matchers, and the choice matters:

| Matcher | Semantics |
|---|---|
| `inputPathPrefix` | anchored, path-segment aware. `/srv/app` covers `/srv/app/x` but not `/srv/apple`, and `..` is normalised away first. |
| `inputGlob` | anchored whole-value. `*` stays within a path segment, `**` crosses, `?` is one character. |
| `inputMatches` | **unanchored** regex, the long-standing policy-file contract. |
| `inputEquals` | exact value per field (`null` for a field the call leaves out). What "Always allow" saves for a tool that narrows its grant, e.g. `{ name: computer_request_access, inputEquals: { apps: [Safari], full_access: true } }`. |

Prefer the first two when writing an organisation's policy. `{ Read: { path: '/etc' } }` as `inputMatches` reads like "under /etc" but means "contains /etc anywhere", which over-blocks as a deny and over-grants as an allow.

Decision order: managed deny, then file deny, then managed allow, then file allow.

### Secret vault

Keys are encrypted at rest. Where the master key lives is resolved in order: `MOXXY_VAULT_PASSPHRASE`, the OS keychain, a cached key at `~/.moxxy/vault.key` (mode `0600`), and finally a **randomly generated** key that is persisted for next time.

You are never asked to invent a passphrase. That used to be the last resort, which made first run a hard stop on any host without an OS keychain: a container, a headless Linux box, CI. A generated key gives the same protection against what this vault is actually for, which is a key leaking through config committed to git, a transcript, or a log. It does not protect against someone who can already read a `0600` file in your home directory. An OS keychain, or a passphrase, does raise that bar.

```yaml
vault:
  # Demand a human-chosen passphrase instead of generating a key.
  requirePassphrase: true
```

`moxxy doctor` reports which source is in use.

### Audit trail

Distinct from the event log. The event log is the conversation: complete, replayable, local. The audit trail is the receipt: bounded, redacted, hash-chained, and safe to forward off the machine.

```yaml
audit:
  enabled: true          # off by default; a trail nobody asked for is a liability
  sink: local            # the hash-chained floor; plugins can register others
  includePromptText: false  # default: record only a prompt's length + SHA-256
  retentionDays: 400
```

Records land in `~/.moxxy/audit/<YYYY-MM-DD>.jsonl`, owner-only. Each commits to the previous record's hash, so removing or editing one breaks every hash after it.

```sh
moxxy security audit-log               # verify every day's chain
moxxy security audit-log 2026-07-27    # verify one day
```

Exit code 1 on a broken chain, so a scheduled check can gate on it.

Chaining makes the trail tamper-**evident**, not tamper-proof: whoever can write the file can recompute the whole chain. It catches silent, selective deletion, which is the realistic threat. Genuine tamper-proofing needs the chain head somewhere the machine cannot rewrite, which is what a remote sink provides.

Prompt text is not recorded by default. The SHA-256 always is, so a specific prompt can still be proven to be the audited one without the trail itself disclosing it. Tool inputs are recorded redacted, alongside a hash of the unredacted input.

### Network egress

Node's global `fetch` ignores proxy variables on its own, and every provider call goes through it. Moxxy installs a proxy dispatcher at startup so these take effect.

| Variable | Effect |
|---|---|
| `https_proxy` / `HTTPS_PROXY` | Proxy for `https:` origins, which is every provider API. Lowercase wins if both are set. |
| `http_proxy` / `HTTP_PROXY` | Proxy for `http:` origins. Deliberately not used as a fallback for `https:`. |
| `no_proxy` / `NO_PROXY` | Comma or whitespace separated bypass rules. `*` bypasses everything; `.corp.example` covers the domain and its subdomains; `host:8081` restricts the rule to that port. |
| `NODE_EXTRA_CA_CERTS` | Path to an extra CA bundle. Required when the proxy terminates TLS, otherwise requests fail with `UNABLE_TO_VERIFY_LEAF_SIGNATURE`. Node reads it at startup, so it must be set in the environment, not in config. |

Run `moxxy doctor` to see which proxy is in force and whether an extra CA is configured. Proxy credentials are masked in all output.

Config can override the environment, which is what a managed workstation wants:

```yaml
network:
  # 'env' (default) reads the variables above; 'off' forces direct;
  # a URL pins that proxy even if the user clears their shell profile.
  proxy: http://proxy.corp.example:3128
  # Merged with no_proxy from the environment, never replacing it.
  noProxy: .corp.example,localhost
```

### Channels

| Variable | Effect |
|---|---|
| `MOXXY_TELEGRAM_TOKEN` | Overrides the vault-stored Telegram bot token (channel and `telegram_send_message`). |
| `MOXXY_DISCORD_TOKEN` | Overrides the vault-stored Discord bot token (channel and `discord_send_message`). |
| `MOXXY_HTTP_TOKEN` | Sets the bearer token for the HTTP channel. |
| `MOXXY_WEB_TOKEN` | Sets the authentication token for the web surface. |
| `MOXXY_NO_WEB_SURFACE=1` | Prevents `moxxy serve` from starting the web surface. |
| `MOXXY_VOICE_AUDIO_DEVICE` | Selects the audio capture device for TUI voice input. |
| `MOXXY_MCP_STDERR=inherit` | Surfaces MCP server stderr. It is ignored by default. |

### Desktop

| Variable | Effect |
|---|---|
| `MOXXY_CLI_ENTRY` | Sets the CLI entry that the desktop app uses to spawn runners. |
| `MOXXY_CHATS_DIR` | Overrides the desktop NDJSON chat-log directory. The default is `~/.moxxy/chats`. |
| `MOXXY_UPDATE_URL` | Overrides the desktop self-update manifest URL. |
| `MOXXY_UPDATE_SIGNING_KEY` | Supplies the private desktop bundle signing key in CI only. |
| `MOXXY_APP_BUNDLE_ROOT` | Internal desktop bootstrap value. Do not set it manually. |
| `MOXXY_APP_BUNDLE_VERSION` | Internal desktop bootstrap value. Do not set it manually. |

## Related guides

- [Getting started](getting-started.md)
- [Features and channels](features.md)
- [Developer guide](developer-guide.md)
- [Deploying in an organisation](deployment.md)
- [Threat model](threat-model.md)
- [What leaves the machine](data-flow.md)
- [Security and hardening](../SECURITY.md)
