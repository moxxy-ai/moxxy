---
"@moxxy/desktop": minor
---

Add cross-chat routing: a `#` token in the composer that names another session
in the same workspace sends the message to that session, with the attributed
result returned to the sender's chat. Names with spaces work (`#agent B`),
matched longest-first. The target's runner is brought up automatically if it
isn't running yet. Also add a naming modal for creating a new session (sidebar
+ ⌘N hotkey) and a `#` mention picker in the composer.