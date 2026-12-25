---
'@moxxy/runner': patch
'@moxxy/client-core': patch
'@moxxy/cli': patch
'@moxxy/desktop': patch
---

The model picker shows which providers Moxxy is still checking. Each agent has its place in the list from the start, with a small loader until it says whether it is signed in, and "no answer" if that takes longer than 30 seconds. When a switch to another provider has to wait, the header of the chat says whom Moxxy is checking. If you pick another model meanwhile, your last pick counts.
