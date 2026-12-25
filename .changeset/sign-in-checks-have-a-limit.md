---
'@moxxy/core': patch
'@moxxy/runner': patch
'@moxxy/cli': patch
'@moxxy/desktop': patch
---

A provider that does not say whether it is signed in does not hold up the rest of Moxxy. Each provider shows up as soon as it has answered, and nobody waits longer than 30 seconds for the checks. That goes for a terminal or channel bot that connects, a key you save and a provider you switch to in Settings. A provider that has not answered is not treated as signed out: your choices stay as they are, and it shows up by itself once it answers. If you switch to it before that, Moxxy asks you to try again in a moment. When a chat cannot switch models, it says why.
