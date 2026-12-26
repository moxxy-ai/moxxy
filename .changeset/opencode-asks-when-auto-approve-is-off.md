---
'@moxxy/plugin-provider-acp': patch
'@moxxy/cli': patch
'@moxxy/desktop': patch
---

With auto-approve off, an OpenCode set up to run without asking, as it is by default, asks you before it runs a command, changes a file or opens a web page. That holds in OpenCode 1 and OpenCode 2, in plan mode, and for the helpers OpenCode starts, also when they work on after the turn. If you set OpenCode up yourself to ask before commands or before file changes, your rules stay as they are and OpenCode asks only about what you chose. What you denied in OpenCode stays denied, and when OpenCode cannot say its rules, it asks about everything.

A new chat shows auto-approve as OpenCode really runs. While it is on only because OpenCode is set up that way, you still decide what OpenCode itself asks about, such as reading a `.env` file. An "allow for this session" stays in the conversation. When you refuse OpenCode something, it reads your reason and answers. A question from a helper of OpenCode 2 names the tool and the file it is about.
