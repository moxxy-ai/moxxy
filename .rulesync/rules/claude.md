---
root: true
targets: [claudecode]
---

# CLAUDE.md

Read `AGENTS.md` first: it is the guide for every agent working in this repo, and all of it applies to Claude Code too.

## Before merging into `development`

Run `pnpm test:agents:live` on the final commit before opening a PR into `development`, whenever its head changes, and before every release. It holds real conversations through Claude Code, Codex, OpenCode and Google Antigravity on this machine's sign-ins, which CI cannot do. Report the commit, the CLI versions and every result; an agent that could not be checked is **not checked**, never passing. Every PR into `development` carries the unticked box "I ran `pnpm test:agents:live` on this PR's latest commit" from `.github/pull_request_template.md`, also when you write the body yourself; tick it only after the check passed on that commit. Details: `AGENTS.md`, "Agent connections: live check before merging".
