---
'@moxxy/runner': patch
'@moxxy/desktop-host': patch
'@moxxy/cli': patch
'@moxxy/desktop': patch
---

When an agent goes on by itself after its turn, for example because a helper it left working wants to run a command, the desktop app asks you. The question goes to where your last message came from, or to another place where the chat is open once you closed that one, and it goes away when you stop the turn.
