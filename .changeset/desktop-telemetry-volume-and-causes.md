---
'@moxxy/sdk': patch
'@moxxy/runner': patch
'@moxxy/desktop': patch
'@moxxy/desktop-host': patch
'@moxxy/desktop-ipc-contract': patch
'@moxxy/telemetry-relay': patch
---

Send one tool event per tool, operation and outcome in a task, with a count, so a busy task cannot flood the analytics queue. A full queue gives up optional events before essential ones. Record whether a launch installed the runtime or the CLI by itself, and count a connected provider once. Count Computer Use steps that a permission blocked as denied. Error reports name the system code (such as `EISDIR`) and a tool's machine code. A runner stopped by the system or while Moxxy quits is no longer reported as a crash.
