---
title: Project instructions (AGENTS.md)
description: How Moxxy gives the model the AGENTS.md and CLAUDE.md files of the folder a chat works in.
---

When Moxxy runs a turn itself (API-key providers such as OpenAI, Anthropic, Google, a local model),
it adds the project's instruction files to the system prompt of every request, in every mode and on
every surface. Claude Code, Codex and OpenCode read these files themselves, so Moxxy does not send
them again on those connections.

## Which files

1. Your own file for every project: `~/.moxxy/AGENTS.override.md`, else `~/.moxxy/AGENTS.md`.
2. One file per folder, from the repository root (the folder with `.git`) down to the chat's
   working folder. In each folder the first non-empty one of `AGENTS.override.md`, `AGENTS.md`,
   `CLAUDE.md` is used. Outside a repository only the working folder is read.

A project's file can be a link to another file of that project, for example `CLAUDE.md` leading to
`AGENTS.md`. A link that leads out of the project is passed over and the next name in the list is tried.
Your own file in `~/.moxxy` can be a link to anywhere, so one file can serve all your projects.

Files are joined in that order, so a file nearer the working folder comes later and wins. This is the
order Codex uses.

## Size and changes

The files together are capped at 32 KiB, Codex's default. A file that does not fit is cut, and the
prompt says where it was cut; nearer files after it are left out.

Moxxy checks the files before each request and reads one again only when its size or modification
time changed. While nothing changes, the system prompt stays byte-identical and the prompt cache holds.
