---
'@moxxy/sdk': patch
'@moxxy/cli': minor
'@moxxy/desktop': patch
'@moxxy/core': patch
'@moxxy/channel-kit': patch
'@moxxy/plugin-channel-discord': patch
'@moxxy/plugin-cli': minor
'@moxxy/plugin-telegram': patch
---

In the terminal you can edit a queued message, and messages run on the model you set.

- `↑` opens a queued message in the input box, with its images. Enter saves it in its place, Esc leaves it as it was. `Ctrl+B` drops the message the queue strip shows.
- Esc, Ctrl+C and the editing keys work the same in every terminal.
- The terminal uses the model you set for the provider of the conversation. `/model` also switches the provider in a terminal or a bot that joined a running Moxxy, and you see why when a switch fails.
- A model set for a schedule or a webhook is used for its own run only.
