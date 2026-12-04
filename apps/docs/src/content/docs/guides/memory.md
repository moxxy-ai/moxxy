---
title: Memory
description: Long-term journal memory, short-term selectors, and manual curation.
---

`@moxxy/plugin-memory` is moxxy's cross-session, long-term memory layer.
It stores one Markdown file per durable fact, preference, decision, or
lesson under `~/.moxxy/memory/` plus a `MEMORY.md` index. Conversation
history stays in the session log; it is not copied into long-term memory.

## Three layers, three jobs

| Layer | Stores | Retrieval |
|---|---|---|
| Event log | Every exact event in the current logical session | `recall({ turnId, seq, callId })` |
| Session episodes | One dense record per completed turn, with older records folded into chapters | `session_recall({ query })`, then exact `recall` |
| Long-term memory | Curated knowledge useful in future sessions | `memory_recall({ query })` |

This keeps very long sessions reliable without treating every message
as permanent knowledge. The provider receives a bounded working set:
recent turns, compact episode records, and only the exact older material
it recalls. The immutable log remains the source of truth.

## How memories get saved

The plugin contributes five tools (`packages/plugin-memory/src/index.ts`):

| Tool | Purpose |
|---|---|
| `memory_save` | Persist a memory (name + type + description + body). Requires approval. |
| `memory_recall` | Search by free-text query (TF-IDF or vector). |
| `memory_list` | Names + descriptions (no body). |
| `memory_forget` | Delete by name. |
| `memory_update` | Update in place (preserves `createdAt`). |

The agent calls `memory_save` when you give it instructions to remember
something. Recall happens implicitly on relevant prompts via the
discovery skill.

## Recall modes

`memory_recall` takes a `mode`:

| Mode | Behavior |
|---|---|
| `auto` | TF-IDF baseline; upgrades to vector if an embedder is configured. |
| `vector` | Force vector similarity (requires an `EmbeddingProvider`). |
| `keyword` | Plain substring + token-overlap match. |

Embedders ship as separate plugins:

- `@moxxy/plugin-embeddings-openai` — `text-embedding-3-small/large`.
- `@moxxy/plugin-embeddings-transformers` — local CPU via `@huggingface/transformers`.

Both wrap automatically in `@moxxy/sdk`'s `CachedEmbeddingProvider`
(disk cache at `~/.moxxy/memory/.embeddings/`).

## Manual curation

```sh
moxxy memory list                     # name · type · description
moxxy memory audit                    # full audit: size, dates, tags by type
moxxy memory show <name>              # print the body
moxxy memory revert <name>            # delete one entry
moxxy memory prune-stale --days 90    # delete entries not touched in N days
moxxy memory path
```

## Consolidation

`planConsolidation()` (exported from `@moxxy/plugin-memory`) detects
overlapping memories and proposes a merge. The optional consolidate
plugin runs this periodically. See `packages/plugin-memory/src/consolidate.ts`.

## Short-term memory

The default `segments` compactor treats each substantial completed turn
as a sub-session: user request, the choices the user settled, actions,
outcome, facts, and open work. Each record also keeps the user's own
words verbatim (up to 300 characters a message), so a choice such as
"one-way only" survives even when the summary leaves it out.
It keeps the recent tail verbatim, bounds the record index, and folds
old records into chapters before the context window fills.

These records are written every few turns by design, so the chat does
not announce them: the event carries `routine: true`, the context meter
still drops, and only a compaction the context forced (or one you run
with `/compact`) shows a "Context compacted" line, in the desktop and
the terminal UI alike.

One request can also outgrow the window on its own, when a tool returns a
large result halfway through. Before every model call Moxxy sizes the whole
request (instructions, tool definitions and history): the provider's count of
the previous request stands for everything it covered, and only what was added
since (a tool result, the model's reply) is estimated, with the tokens per
character earlier additions cost. Once the request passes 90% of the window
left after room for the reply, the compactor first records older turns; when
none are left, it summarizes the finished steps of the running request in a
separate call without tools, as a hand-off note (what was done and must not be
repeated, the results later steps need, the next step). It does not try again
until the context has grown by another twentieth of the window, and steps too
short to shorten are not sent for a summary at all. The request itself stays word for word, a tool call still waiting for
its result is never summarized, and nothing is written to the history unless
the note came back, so no tool runs twice and the person does not have to
say "continue". When a server still rejects a request for its size, the
sizes it reports win over Moxxy's own count, and the request is sent again
only once it is really smaller. A record written after the turn ends keeps
the content of those notes.

Nothing is deleted. `session_recall` searches those records offline;
`recall({ turnId })` retrieves the exact original turn when detail is
needed. `recentExchanges(log, n)` and `summarizeSession(log)` remain
available as lower-level folds for plugins.

Attached files follow the same rule. One model request carries at most
20 MB of images and PDFs: the newest go in full, and an older one is shown
as a note naming it. `recall({ attachment: "umowa.pdf" })` (a file name, or
the key the note gives) shows the original to the model again, even when its
turn was summarized away, because the bytes stay in the log. A text file
comes back as its text; a name that matches nothing lists what was attached.

Do not auto-save every exchange with `memory_save`. Raw conversational
turns contain temporary instructions, superseded decisions, tool noise,
and sometimes secrets. Promote only durable knowledge to long-term
memory, with provenance and an explicit update path when it changes.

## Types

`MemoryType` is one of `note`, `preference`, `fact`, `decision`, `lesson`.
The type drives which folder the file lands in and is used as a filter
in `memory_list` / `memory_recall`.

## Storage layout

```
~/.moxxy/memory/
  MEMORY.md               human-readable index (one line per memory)
  note/<slug>.md
  preference/<slug>.md
  fact/<slug>.md
  decision/<slug>.md
  lesson/<slug>.md
  .embeddings/            cached vectors (created on first vector recall)
```

Each entry is plain Markdown with YAML frontmatter — git-friendly,
hand-editable, and survives schema changes via `parseMdFile`.
