---
'@moxxy/desktop': patch
'@moxxy/runner': patch
---

A chat keeps its mode when its process restarts, for example after you change the voice or a provider, so a message that waited in Plan mode still only plans. A goal does not start again by itself. When a chat cannot switch to the mode a message asks for, such as `/plan ...`, the message comes back to the field instead of running in another mode.
