---
'@moxxy/sdk': minor
'@moxxy/cli': patch
---

Claude Agent, Codex and OpenCode know the whole conversation after a stopped or failed turn, after a switch from another connection and when they carry out an approved plan. A message you stopped before the agent got to it is not lost: the agent learns of it with your next one. `/new` starts them afresh in every client, also in the middle of a turn, and Stop ends a turn at once while an agent is still starting.

For plugin authors: the `onReset` hook runs before a conversation is cleared, `renderMissedTurns` takes `{ taken, budgetChars }`, and `PLAN_MODE_PLUGIN_ID` and `isPlanHandedOverEvent` find a plan that was handed over.
