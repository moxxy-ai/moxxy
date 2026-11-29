---
'@moxxy/desktop': patch
'@moxxy/client-core': patch
---

Fix chat scrolling since the activity row change:

- Scrolling up loads the whole history again. A page of older history landing inside one long turn only grew its folded row, so the chat stopped asking for more; it now keeps loading while you are at the top.
- While an agent works, what it writes stays in view in order instead of jumping into the folded activity row; the steps between its words still fold.
- The chat follows the newest text until you scroll up, however much arrives at once, and stays put while you read. The jump-to-latest arrow, sending a message or scrolling back to the end follows again, and a reopened chat starts at the end of its last message.
